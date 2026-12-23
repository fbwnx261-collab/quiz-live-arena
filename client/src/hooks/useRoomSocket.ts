import { useCallback, useEffect, useRef, useState } from 'react';
import type { ClientRole, RoomMode, RoomPhase, RoomSettings, RoomSnapshot } from '@shared/types';
import { createQuizSocket, QuizClientSocket } from '@/lib/socket';

export type ConnectionStatus = 'connecting' | 'connected' | 'disconnected';

interface UseRoomSocketOptions {
  roomId: string;
  role: ClientRole;
  hostToken?: string | null;
  sessionToken?: string | null;
  enabled?: boolean;
}

export function useRoomSocket({
  roomId,
  role,
  hostToken,
  sessionToken,
  enabled = true,
}: UseRoomSocketOptions) {
  const [snapshot, setSnapshot] = useState<RoomSnapshot | null>(null);
  const [status, setStatus] = useState<ConnectionStatus>('connecting');
  const [error, setError] = useState<string | null>(null);
  const [kickedReason, setKickedReason] = useState<string | null>(null);
  const socketRef = useRef<QuizClientSocket | null>(null);

  useEffect(() => {
    if (!enabled || !roomId) return;

    const socket = createQuizSocket();
    socketRef.current = socket;
    setStatus('connecting');
    setError(null);
    setKickedReason(null);

    const performJoin = () => {
      socket.emit(
        'room:join',
        {
          roomId,
          role,
          hostToken: hostToken ?? undefined,
          sessionToken: sessionToken ?? undefined,
        },
        (ack) => {
          if (ack.ok && ack.data) {
            setSnapshot(ack.data.snapshot);
            setError(null);
          } else {
            setError(ack.error || 'ルームへの接続に失敗しました。');
          }
        }
      );
    };

    socket.on('connect', () => {
      setStatus('connected');
      performJoin();
    });

    socket.on('disconnect', () => {
      setStatus('disconnected');
    });

    socket.on('connect_error', (err) => {
      setStatus('disconnected');
      setError(
        `サーバーへのリアルタイム接続に失敗しました（${err.message || '通信エラー'}）。ネットワーク環境やサーバー起動状態を確認して再試行しています...`
      );
    });

    socket.on('room:state', (nextSnapshot) => {
      setSnapshot(nextSnapshot);
      setError(null);
    });

    socket.on('room:kicked', (payload) => {
      setKickedReason(payload.reason || 'ルームから退出されました。');
    });

    socket.on('room:error', (payload) => {
      setError(payload.message);
    });

    socket.connect();

    return () => {
      socket.removeAllListeners();
      socket.disconnect();
      socketRef.current = null;
    };
  }, [enabled, roomId, role, hostToken, sessionToken]);

  const emitAction = useCallback(
    <T extends unknown[]>(
      emitFn: (socket: QuizClientSocket, resolve: (res: { ok: boolean; error?: string }) => void) => void
    ): Promise<{ ok: boolean; error?: string }> => {
      void (null as unknown as T);
      return new Promise((resolve) => {
        const socket = socketRef.current;
        if (!socket || !socket.connected) {
          resolve({ ok: false, error: 'サーバーに接続されていません。少し待ってから再度お試しください。' });
          return;
        }
        let settled = false;
        const finish = (res: { ok: boolean; error?: string }) => {
          if (settled) return;
          settled = true;
          window.clearTimeout(timer);
          resolve(res);
        };
        const timer = window.setTimeout(() => {
          finish({ ok: false, error: 'サーバーからの応答がタイムアウトしました。再度お試しください。' });
        }, 10000);
        emitFn(socket, finish);
      });
    },
    []
  );

  const transitionPhase = useCallback(
    (targetPhase: RoomPhase) =>
      emitAction((socket, resolve) => {
        socket.emit('host:transitionPhase', { roomId, targetPhase }, (ack) => {
          resolve({ ok: ack.ok, error: ack.error });
        });
      }),
    [emitAction, roomId]
  );

  const selectQuestion = useCallback(
    (questionId: string, startImmediately = false) =>
      emitAction((socket, resolve) => {
        socket.emit('host:selectQuestion', { roomId, questionId, startImmediately }, (ack) => {
          resolve({ ok: ack.ok, error: ack.error });
        });
      }),
    [emitAction, roomId]
  );

  const toggleRevealAnswer = useCallback(
    (params: { questionId: string; entryId: string; isRevealed: boolean }) =>
      emitAction((socket, resolve) => {
        socket.emit('host:toggleRevealAnswer', { roomId, ...params }, (ack) => {
          resolve({ ok: ack.ok, error: ack.error });
        });
      }),
    [emitAction, roomId]
  );

  const revealAllAnswers = useCallback(
    (questionId: string) =>
      emitAction((socket, resolve) => {
        socket.emit('host:revealAllAnswers', { roomId, questionId }, (ack) => {
          resolve({ ok: ack.ok, error: ack.error });
        });
      }),
    [emitAction, roomId]
  );

  const toggleAnswerCorrect = useCallback(
    (params: { questionId: string; entryId: string; isCorrect: boolean }) =>
      emitAction((socket, resolve) => {
        socket.emit('host:toggleAnswerCorrect', { roomId, ...params }, (ack) => {
          resolve({ ok: ack.ok, error: ack.error });
        });
      }),
    [emitAction, roomId]
  );

  const setFocusedEntry = useCallback(
    (entryId: string | null) =>
      emitAction((socket, resolve) => {
        socket.emit('host:setFocusedEntry', { roomId, entryId }, (ack) => {
          resolve({ ok: ack.ok, error: ack.error });
        });
      }),
    [emitAction, roomId]
  );

  const updateSettings = useCallback(
    (settings: Partial<RoomSettings>) =>
      emitAction((socket, resolve) => {
        socket.emit('host:updateSettings', { roomId, settings }, (ack) => {
          resolve({ ok: ack.ok, error: ack.error });
        });
      }),
    [emitAction, roomId]
  );

  const updateMode = useCallback(
    (mode: RoomMode) =>
      emitAction((socket, resolve) => {
        socket.emit('host:updateMode', { roomId, mode }, (ack) => {
          resolve({ ok: ack.ok, error: ack.error });
        });
      }),
    [emitAction, roomId]
  );

  const createTeam = useCallback(
    (name: string, color?: string) =>
      emitAction((socket, resolve) => {
        socket.emit('host:createTeam', { roomId, name, color }, (ack) => {
          resolve({ ok: ack.ok, error: ack.error });
        });
      }),
    [emitAction, roomId]
  );

  const updateTeam = useCallback(
    (teamId: string, updates: { name?: string; color?: string }) =>
      emitAction((socket, resolve) => {
        socket.emit('host:updateTeam', { roomId, teamId, ...updates }, (ack) => {
          resolve({ ok: ack.ok, error: ack.error });
        });
      }),
    [emitAction, roomId]
  );

  const deleteTeam = useCallback(
    (teamId: string) =>
      emitAction((socket, resolve) => {
        socket.emit('host:deleteTeam', { roomId, teamId }, (ack) => {
          resolve({ ok: ack.ok, error: ack.error });
        });
      }),
    [emitAction, roomId]
  );

  const assignParticipantTeam = useCallback(
    (participantId: string, teamId: string | null) =>
      emitAction((socket, resolve) => {
        socket.emit('host:assignParticipantTeam', { roomId, participantId, teamId }, (ack) => {
          resolve({ ok: ack.ok, error: ack.error });
        });
      }),
    [emitAction, roomId]
  );

  const setTeamLeader = useCallback(
    (teamId: string, participantId: string) =>
      emitAction((socket, resolve) => {
        socket.emit('host:setTeamLeader', { roomId, teamId, participantId }, (ack) => {
          resolve({ ok: ack.ok, error: ack.error });
        });
      }),
    [emitAction, roomId]
  );

  const kickParticipant = useCallback(
    (participantId: string) =>
      emitAction((socket, resolve) => {
        socket.emit('host:kickParticipant', { roomId, participantId }, (ack) => {
          resolve({ ok: ack.ok, error: ack.error });
        });
      }),
    [emitAction, roomId]
  );

  const selectTeam = useCallback(
    (teamId: string | null) =>
      emitAction((socket, resolve) => {
        socket.emit('player:selectTeam', { roomId, teamId }, (ack) => {
          resolve({ ok: ack.ok, error: ack.error });
        });
      }),
    [emitAction, roomId]
  );

  const submitAnswer = useCallback(
    (params: { questionId: string; answerText: string; selectedChoiceId?: string | null }) =>
      emitAction((socket, resolve) => {
        socket.emit(
          'player:submitAnswer',
          {
            roomId,
            questionId: params.questionId,
            answerText: params.answerText,
            selectedChoiceId: params.selectedChoiceId ?? null,
          },
          (ack) => {
            resolve({ ok: ack.ok, error: ack.error });
          }
        );
      }),
    [emitAction, roomId]
  );

  return {
    snapshot,
    status,
    error,
    kickedReason,
    transitionPhase,
    selectQuestion,
    toggleRevealAnswer,
    revealAllAnswers,
    toggleAnswerCorrect,
    setFocusedEntry,
    updateSettings,
    updateMode,
    createTeam,
    updateTeam,
    deleteTeam,
    assignParticipantTeam,
    setTeamLeader,
    kickParticipant,
    selectTeam,
    submitAnswer,
  };
}
