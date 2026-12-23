import { Server as HttpServer } from 'node:http';
import { Server, Socket } from 'socket.io';
import {
  ClientRole,
  ClientToServerEvents,
  Participant,
  Room,
  ServerToClientEvents,
} from '../../../shared/types';
import {
  assignParticipantToTeam,
  buildRoomSnapshot,
  buildRoomSnapshotsBatch,
  createTeam,
  deleteTeam,
  getParticipantBySessionToken,
  getRoomById,
  kickParticipant,
  listActiveTimedRooms,
  revealAllAnswers,
  selectRoomQuestion,
  setFocusedEntry,
  setParticipantConnection,
  setTeamLeader,
  shouldAutoCloseAfterAnswer,
  submitAnswer,
  toggleAnswerCorrect,
  toggleRevealAnswer,
  transitionRoomPhase,
  updateRoomMode,
  updateRoomSettings,
  updateTeam,
  verifyHostToken,
} from '../services/roomService';
import { rememberPublicBaseUrlFromHeaders } from '../utils/network';

interface SocketData {
  roomId?: string;
  role?: ClientRole;
  participantId?: string;
  sessionToken?: string;
  hostToken?: string;
}

export type QuizSocketServer = Server<
  ClientToServerEvents,
  ServerToClientEvents,
  Record<string, never>,
  SocketData
>;
type QuizSocket = Socket<
  ClientToServerEvents,
  ServerToClientEvents,
  Record<string, never>,
  SocketData
>;

const roomTimers = new Map<string, NodeJS.Timeout>();
const broadcastTimers = new Map<string, NodeJS.Timeout>();

function getChannelName(roomId: string, role: ClientRole): string {
  return `room:${roomId.toUpperCase()}:${role.toLowerCase()}`;
}

function clearRoomTimer(roomId: string): void {
  const key = roomId.toUpperCase();
  const existing = roomTimers.get(key);
  if (existing) {
    clearTimeout(existing);
    roomTimers.delete(key);
  }
}

function emitPhaseChanged(
  io: QuizSocketServer,
  roomId: string,
  previousPhase: Room['phase'],
  phase: Room['phase']
): void {
  const normalized = roomId.toUpperCase();
  io.to(getChannelName(normalized, 'HOST'))
    .to(getChannelName(normalized, 'MONITOR'))
    .to(getChannelName(normalized, 'PLAYER'))
    .emit('room:phaseChanged', {
      roomId: normalized,
      previousPhase,
      phase,
      serverTime: Date.now(),
    });
}

function scheduleAutoCloseTimer(io: QuizSocketServer, room: Room): void {
  clearRoomTimer(room.id);

  if (room.phase !== 'QUESTION_ACTIVE' || !room.questionEndsAt) {
    return;
  }

  const expectedQuestionId = room.currentQuestionId;
  const expectedEndsAt = room.questionEndsAt;
  const delayMs = Math.max(0, expectedEndsAt - Date.now());

  const timer = setTimeout(async () => {
    roomTimers.delete(room.id);
    const latest = getRoomById(room.id);
    if (
      !latest ||
      latest.phase !== 'QUESTION_ACTIVE' ||
      latest.currentQuestionId !== expectedQuestionId ||
      latest.questionEndsAt !== expectedEndsAt
    ) {
      return;
    }

    try {
      const { previousPhase, room: closedRoom } = transitionRoomPhase(room.id, 'ANSWER_CLOSED');
      emitPhaseChanged(io, closedRoom.id, previousPhase, closedRoom.phase);
      await broadcastRoomState(io, closedRoom.id);
    } catch {
      // 競合してすでに別状態へ遷移済みの場合は無視
    }
  }, delayMs);

  roomTimers.set(room.id, timer);
}

/**
 * ルームに所属する全ソケットへ、ロール別にサニタイズした最新スナップショットを配信する。
 * 1回のブロードキャストにつきDBクエリを1回に集約（20〜30名同時接続対応）。
 */
export async function broadcastRoomState(io: QuizSocketServer, roomId: string): Promise<void> {
  const normalizedRoomId = roomId.toUpperCase();
  const pending = broadcastTimers.get(normalizedRoomId);
  if (pending) {
    clearTimeout(pending);
    broadcastTimers.delete(normalizedRoomId);
  }

  const batch = buildRoomSnapshotsBatch(normalizedRoomId);
  if (!batch) return;

  const hostChannel = getChannelName(normalizedRoomId, 'HOST');
  const hostSockets = await io.in(hostChannel).fetchSockets();
  io.to(hostChannel).emit('room:state', {
    ...batch.hostSnapshot,
    connectedHostCount: hostSockets.length,
  });
  io.to(getChannelName(normalizedRoomId, 'MONITOR')).emit('room:state', batch.monitorSnapshot);

  const playerSockets = await io.in(getChannelName(normalizedRoomId, 'PLAYER')).fetchSockets();
  for (const playerSocket of playerSockets) {
    const token = playerSocket.data.sessionToken;
    const participant = token ? (batch.participantsBySessionToken.get(token) ?? null) : null;
    playerSocket.emit('room:state', batch.buildPlayerSnapshot(participant));
  }
}

/**
 * 同時回答送信などのバースト時に短時間（60ms）でブロードキャストをバッチ統合する。
 */
export function scheduleBroadcastRoomState(io: QuizSocketServer, roomId: string, delayMs = 60): void {
  const normalizedRoomId = roomId.toUpperCase();
  if (broadcastTimers.has(normalizedRoomId)) {
    return;
  }
  const timer = setTimeout(() => {
    broadcastTimers.delete(normalizedRoomId);
    void broadcastRoomState(io, normalizedRoomId);
  }, delayMs);
  broadcastTimers.set(normalizedRoomId, timer);
}

export function createSocketServer(httpServer: HttpServer): QuizSocketServer {
  const io: QuizSocketServer = new Server(httpServer, {
    cors: {
      origin: '*',
      methods: ['GET', 'POST'],
    },
  });

  // サーバー起動時に、稼働中タイマーがあれば復元スケジュール
  for (const activeRoom of listActiveTimedRooms()) {
    scheduleAutoCloseTimer(io, activeRoom);
  }

  const requireHost = (socket: QuizSocket, roomId: string): boolean => {
    return socket.data.role === 'HOST' && verifyHostToken(roomId, socket.data.hostToken);
  };

  io.on('connection', (socket: QuizSocket) => {
    rememberPublicBaseUrlFromHeaders(socket.handshake.headers);

    socket.on('room:join', async (payload, callback) => {
      try {
        const roomId = payload.roomId.toUpperCase();
        const room = getRoomById(roomId);
        if (!room) {
          callback?.({ ok: false, error: '指定されたルームが見つかりません。' });
          return;
        }

        let participant: Participant | null = null;

        if (payload.role === 'HOST') {
          if (!verifyHostToken(roomId, payload.hostToken)) {
            callback?.({ ok: false, error: 'ホスト権限の確認に失敗しました。' });
            return;
          }
          socket.data.hostToken = payload.hostToken;
        } else if (payload.role === 'PLAYER') {
          if (payload.sessionToken) {
            participant = getParticipantBySessionToken(roomId, payload.sessionToken);
            if (participant) {
              setParticipantConnection(participant.id, true);
              participant = { ...participant, isConnected: true };
              socket.data.participantId = participant.id;
              socket.data.sessionToken = payload.sessionToken;
            }
          }
        }

        if (socket.data.roomId && socket.data.role) {
          await socket.leave(getChannelName(socket.data.roomId, socket.data.role));
        }

        socket.data.roomId = roomId;
        socket.data.role = payload.role;
        await socket.join(getChannelName(roomId, payload.role));

        const snapshot = buildRoomSnapshot(roomId, payload.role, participant);
        if (!snapshot) {
          callback?.({ ok: false, error: 'ルーム状態の取得に失敗しました。' });
          return;
        }

        if (payload.role === 'HOST') {
          const hostSockets = await io.in(getChannelName(roomId, 'HOST')).fetchSockets();
          snapshot.connectedHostCount = hostSockets.length;
        }

        callback?.({ ok: true, data: { snapshot } });
        await broadcastRoomState(io, roomId);
      } catch (error) {
        const message = error instanceof Error ? error.message : 'ルーム接続時にエラーが発生しました。';
        callback?.({ ok: false, error: message });
      }
    });

    socket.on('room:requestState', (payload, callback) => {
      const roomId = payload.roomId.toUpperCase();
      const role = socket.data.role ?? 'MONITOR';
      const participant =
        role === 'PLAYER' && socket.data.sessionToken
          ? getParticipantBySessionToken(roomId, socket.data.sessionToken)
          : null;

      const snapshot = buildRoomSnapshot(roomId, role, participant);
      if (!snapshot) {
        callback?.({ ok: false, error: 'ルームが見つかりません。' });
        return;
      }

      callback?.({ ok: true, data: { snapshot } });
    });

    socket.on('host:transitionPhase', async (payload, callback) => {
      try {
        const roomId = payload.roomId.toUpperCase();
        if (!requireHost(socket, roomId)) {
          callback?.({ ok: false, error: 'ホスト権限がありません。' });
          return;
        }

        const { previousPhase, room } = transitionRoomPhase(roomId, payload.targetPhase);
        scheduleAutoCloseTimer(io, room);
        emitPhaseChanged(io, room.id, previousPhase, room.phase);
        await broadcastRoomState(io, room.id);
        callback?.({ ok: true, data: { phase: room.phase } });
      } catch (error) {
        const message = error instanceof Error ? error.message : 'フェーズ遷移に失敗しました。';
        callback?.({ ok: false, error: message });
      }
    });

    socket.on('host:selectQuestion', async (payload, callback) => {
      try {
        const roomId = payload.roomId.toUpperCase();
        if (!requireHost(socket, roomId)) {
          callback?.({ ok: false, error: 'ホスト権限がありません。' });
          return;
        }

        const { room, previousPhase } = selectRoomQuestion(
          roomId,
          payload.questionId,
          Boolean(payload.startImmediately)
        );

        scheduleAutoCloseTimer(io, room);
        if (previousPhase !== room.phase) {
          emitPhaseChanged(io, room.id, previousPhase, room.phase);
        }

        await broadcastRoomState(io, room.id);
        callback?.({
          ok: true,
          data: { questionId: payload.questionId, phase: room.phase },
        });
      } catch (error) {
        const message = error instanceof Error ? error.message : '問題の選択に失敗しました。';
        callback?.({ ok: false, error: message });
      }
    });

    socket.on('host:toggleRevealAnswer', async (payload, callback) => {
      try {
        const roomId = payload.roomId.toUpperCase();
        if (!requireHost(socket, roomId)) {
          callback?.({ ok: false, error: 'ホスト権限がありません。' });
          return;
        }

        toggleRevealAnswer(roomId, payload.questionId, payload.entryId, payload.isRevealed);
        await broadcastRoomState(io, roomId);
        callback?.({
          ok: true,
          data: { entryId: payload.entryId, isRevealed: payload.isRevealed },
        });
      } catch (error) {
        const message = error instanceof Error ? error.message : '回答のめくり操作に失敗しました。';
        callback?.({ ok: false, error: message });
      }
    });

    socket.on('host:revealAllAnswers', async (payload, callback) => {
      try {
        const roomId = payload.roomId.toUpperCase();
        if (!requireHost(socket, roomId)) {
          callback?.({ ok: false, error: 'ホスト権限がありません。' });
          return;
        }

        const revealedCount = revealAllAnswers(roomId, payload.questionId);
        await broadcastRoomState(io, roomId);
        callback?.({ ok: true, data: { revealedCount } });
      } catch (error) {
        const message = error instanceof Error ? error.message : '一斉オープンに失敗しました。';
        callback?.({ ok: false, error: message });
      }
    });

    socket.on('host:toggleAnswerCorrect', async (payload, callback) => {
      try {
        const roomId = payload.roomId.toUpperCase();
        if (!requireHost(socket, roomId)) {
          callback?.({ ok: false, error: 'ホスト権限がありません。' });
          return;
        }

        const answer = toggleAnswerCorrect({
          roomId,
          questionId: payload.questionId,
          entryId: payload.entryId,
          isCorrect: payload.isCorrect,
        });

        await broadcastRoomState(io, roomId);
        callback?.({ ok: true, data: { answer } });
      } catch (error) {
        const message = error instanceof Error ? error.message : '正誤の更新に失敗しました。';
        callback?.({ ok: false, error: message });
      }
    });

    socket.on('host:setFocusedEntry', async (payload, callback) => {
      try {
        const roomId = payload.roomId.toUpperCase();
        if (!requireHost(socket, roomId)) {
          callback?.({ ok: false, error: 'ホスト権限がありません。' });
          return;
        }

        const focusedEntryId = setFocusedEntry(roomId, payload.entryId);
        await broadcastRoomState(io, roomId);
        callback?.({ ok: true, data: { focusedEntryId } });
      } catch (error) {
        const message = error instanceof Error ? error.message : '拡大表示の切り替えに失敗しました。';
        callback?.({ ok: false, error: message });
      }
    });

    socket.on('host:updateSettings', async (payload, callback) => {
      try {
        const roomId = payload.roomId.toUpperCase();
        if (!requireHost(socket, roomId)) {
          callback?.({ ok: false, error: 'ホスト権限がありません。' });
          return;
        }

        const settings = updateRoomSettings(roomId, payload.settings);
        await broadcastRoomState(io, roomId);
        callback?.({ ok: true, data: { settings } });
      } catch (error) {
        const message = error instanceof Error ? error.message : 'ルーム設定の更新に失敗しました。';
        callback?.({ ok: false, error: message });
      }
    });

    socket.on('host:updateMode', async (payload, callback) => {
      try {
        const roomId = payload.roomId.toUpperCase();
        if (!requireHost(socket, roomId)) {
          callback?.({ ok: false, error: 'ホスト権限がありません。' });
          return;
        }

        const updatedRoom = updateRoomMode(roomId, payload.mode);
        await broadcastRoomState(io, roomId);
        callback?.({ ok: true, data: { mode: updatedRoom.mode } });
      } catch (error) {
        const message = error instanceof Error ? error.message : '参加形式の切り替えに失敗しました。';
        callback?.({ ok: false, error: message });
      }
    });

    // ========================================================================
    // チーム管理 & リーダー交代 & 強制退出
    // ========================================================================

    socket.on('host:createTeam', async (payload, callback) => {
      try {
        const roomId = payload.roomId.toUpperCase();
        if (!requireHost(socket, roomId)) {
          callback?.({ ok: false, error: 'ホスト権限がありません。' });
          return;
        }

        const team = createTeam(roomId, payload.name, payload.color);
        await broadcastRoomState(io, roomId);
        callback?.({ ok: true, data: { team } });
      } catch (error) {
        const message = error instanceof Error ? error.message : 'チームの作成に失敗しました。';
        callback?.({ ok: false, error: message });
      }
    });

    socket.on('host:updateTeam', async (payload, callback) => {
      try {
        const roomId = payload.roomId.toUpperCase();
        if (!requireHost(socket, roomId)) {
          callback?.({ ok: false, error: 'ホスト権限がありません。' });
          return;
        }

        const team = updateTeam(roomId, payload.teamId, {
          name: payload.name,
          color: payload.color,
        });
        await broadcastRoomState(io, roomId);
        callback?.({ ok: true, data: { team } });
      } catch (error) {
        const message = error instanceof Error ? error.message : 'チームの更新に失敗しました。';
        callback?.({ ok: false, error: message });
      }
    });

    socket.on('host:deleteTeam', async (payload, callback) => {
      try {
        const roomId = payload.roomId.toUpperCase();
        if (!requireHost(socket, roomId)) {
          callback?.({ ok: false, error: 'ホスト権限がありません。' });
          return;
        }

        deleteTeam(roomId, payload.teamId);
        await broadcastRoomState(io, roomId);
        callback?.({ ok: true });
      } catch (error) {
        const message = error instanceof Error ? error.message : 'チームの削除に失敗しました。';
        callback?.({ ok: false, error: message });
      }
    });

    socket.on('host:assignParticipantTeam', async (payload, callback) => {
      try {
        const roomId = payload.roomId.toUpperCase();
        if (!requireHost(socket, roomId)) {
          callback?.({ ok: false, error: 'ホスト権限がありません。' });
          return;
        }

        assignParticipantToTeam(roomId, payload.participantId, payload.teamId);
        await broadcastRoomState(io, roomId);
        callback?.({ ok: true });
      } catch (error) {
        const message = error instanceof Error ? error.message : 'チーム移動に失敗しました。';
        callback?.({ ok: false, error: message });
      }
    });

    socket.on('host:setTeamLeader', async (payload, callback) => {
      try {
        const roomId = payload.roomId.toUpperCase();
        if (!requireHost(socket, roomId)) {
          callback?.({ ok: false, error: 'ホスト権限がありません。' });
          return;
        }

        const team = setTeamLeader(roomId, payload.teamId, payload.participantId);
        await broadcastRoomState(io, roomId);
        callback?.({ ok: true, data: { team } });
      } catch (error) {
        const message = error instanceof Error ? error.message : 'リーダー交代に失敗しました。';
        callback?.({ ok: false, error: message });
      }
    });

    socket.on('host:kickParticipant', async (payload, callback) => {
      try {
        const roomId = payload.roomId.toUpperCase();
        if (!requireHost(socket, roomId)) {
          callback?.({ ok: false, error: 'ホスト権限がありません。' });
          return;
        }

        kickParticipant(roomId, payload.participantId);

        // 対象参加者の接続中ソケットへ強制退出通知を送り、ルームから離脱させる
        const playerSockets = await io.in(getChannelName(roomId, 'PLAYER')).fetchSockets();
        for (const ps of playerSockets) {
          if (ps.data.participantId === payload.participantId) {
            ps.emit('room:kicked', {
              roomId,
              reason: '出題者によりルームから退出されました。',
            });
            ps.data.participantId = undefined;
            ps.data.sessionToken = undefined;
            ps.leave(getChannelName(roomId, 'PLAYER'));
          }
        }

        await broadcastRoomState(io, roomId);
        callback?.({ ok: true });
      } catch (error) {
        const message = error instanceof Error ? error.message : 'メンバーの退出処理に失敗しました。';
        callback?.({ ok: false, error: message });
      }
    });

    // ========================================================================
    // 参加者イベント（チーム選択・回答送信）
    // ========================================================================

    socket.on('player:selectTeam', async (payload, callback) => {
      try {
        const roomId = payload.roomId.toUpperCase();
        const room = getRoomById(roomId);
        if (!room) {
          callback?.({ ok: false, error: 'ルームが見つかりません。' });
          return;
        }
        if (room.phase !== 'LOBBY') {
          callback?.({ ok: false, error: 'チーム選択はロビー待機中のみ行えます。' });
          return;
        }
        const participant = getParticipantBySessionToken(roomId, socket.data.sessionToken);
        if (!participant) {
          callback?.({ ok: false, error: '参加者セッションが確認できません。' });
          return;
        }

        assignParticipantToTeam(roomId, participant.id, payload.teamId);
        await broadcastRoomState(io, roomId);
        callback?.({ ok: true });
      } catch (error) {
        const message = error instanceof Error ? error.message : 'チーム選択に失敗しました。';
        callback?.({ ok: false, error: message });
      }
    });

    socket.on('player:submitAnswer', async (payload, callback) => {
      try {
        const roomId = payload.roomId.toUpperCase();
        const participant = getParticipantBySessionToken(roomId, socket.data.sessionToken);
        if (!participant) {
          callback?.({ ok: false, error: '参加者セッションが確認できません。再参加してください。' });
          return;
        }

        const answer = submitAnswer({
          roomId,
          questionId: payload.questionId,
          participant,
          answerText: payload.answerText,
          selectedChoiceId: payload.selectedChoiceId ?? null,
        });

        // 全員（全チーム）回答で自動締切オプションがONなら即座に ANSWER_CLOSED へ移行
        if (shouldAutoCloseAfterAnswer(roomId, payload.questionId)) {
          clearRoomTimer(roomId);
          const { previousPhase, room: closedRoom } = transitionRoomPhase(roomId, 'ANSWER_CLOSED');
          emitPhaseChanged(io, closedRoom.id, previousPhase, closedRoom.phase);
          await broadcastRoomState(io, roomId);
        } else {
          // 回答送信バースト時は60msコアレッシングでサーバー負荷を抑制
          scheduleBroadcastRoomState(io, roomId, 60);
        }

        callback?.({ ok: true, data: { answer } });
      } catch (error) {
        const message = error instanceof Error ? error.message : '回答の送信に失敗しました。';
        callback?.({ ok: false, error: message });
      }
    });

    socket.on('disconnect', async () => {
      const { roomId, role, participantId } = socket.data;
      if (roomId && participantId) {
        const playerSockets = await io.in(getChannelName(roomId, 'PLAYER')).fetchSockets();
        const stillConnected = playerSockets.some(
          (s) => s.id !== socket.id && s.data.participantId === participantId
        );

        if (!stillConnected) {
          setParticipantConnection(participantId, false);
          await broadcastRoomState(io, roomId);
        }
      } else if (roomId && role === 'HOST') {
        await broadcastRoomState(io, roomId);
      }
    });
  });

  return io;
}
