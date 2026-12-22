import { Request, Router } from 'express';
import {
  CreateRoomRequest,
  JoinRoomRequest,
  QuestionInput,
  ReorderQuestionsRequest,
} from '../../../shared/types';
import { getDb } from '../db/database';
import {
  exportQuestionsToCsv,
  exportQuestionsToJson,
  importQuestionsFromCsv,
  importQuestionsFromJson,
  loadQuestionSetIntoRoom,
  saveRoomAsQuestionSet,
} from '../services/questionSetService';
import {
  createRoom,
  createRoomQuestion,
  deleteRoomQuestion,
  exportRoomAnswersCsv,
  exportRoomIndividualScoresCsv,
  exportRoomScoresCsv,
  getRoomById,
  joinOrResumeParticipant,
  listRoomQuestions,
  reorderRoomQuestions,
  updateRoomQuestion,
  verifyHostToken,
} from '../services/roomService';
import { broadcastRoomState, QuizSocketServer } from '../socket';
import { buildRoomNetworkUrls } from '../utils/network';

function extractHostToken(req: Request): string | undefined {
  const headerToken = req.header('x-host-token');
  if (headerToken) return headerToken;
  if (typeof req.query.hostToken === 'string') return req.query.hostToken;
  if (typeof req.body?.hostToken === 'string') return req.body.hostToken;
  return undefined;
}

export function createRoomsRouter(getIo: () => QuizSocketServer | null): Router {
  const router = Router();

  const syncRoom = async (roomId: string) => {
    const io = getIo();
    if (io) {
      await broadcastRoomState(io, roomId);
    }
  };

  /**
   * POST /api/rooms
   */
  router.post('/', (req, res) => {
    try {
      const body = req.body as Partial<CreateRoomRequest>;
      const { room, hostToken } = createRoom({
        title: body.title ?? 'リアルタイムクイズ大会',
        mode: body.mode === 'TEAM' ? 'TEAM' : 'INDIVIDUAL',
        customRoomCode: body.customRoomCode,
        questionSetId: body.questionSetId ?? null,
        settings: body.settings,
      });

      res.status(201).json({
        room,
        hostToken,
        networkUrls: buildRoomNetworkUrls(room.id),
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'ルームの作成に失敗しました。';
      res.status(400).json({ error: message });
    }
  });

  /**
   * GET /api/rooms/:roomId
   */
  router.get('/:roomId', (req, res) => {
    const room = getRoomById(req.params.roomId);
    if (!room) {
      res.status(404).json({ error: '指定されたルームが見つかりません。' });
      return;
    }

    const db = getDb();
    const participantCount = (
      db.prepare('SELECT COUNT(*) as cnt FROM participants WHERE room_id = ?').get(room.id) as unknown as {
        cnt: number;
      }
    ).cnt;
    const teamCount = (
      db.prepare('SELECT COUNT(*) as cnt FROM teams WHERE room_id = ?').get(room.id) as unknown as {
        cnt: number;
      }
    ).cnt;

    const urls = buildRoomNetworkUrls(room.id);

    res.json({
      room,
      participantCount,
      teamCount,
      networkUrls: {
        baseUrl: urls.baseUrl,
        playUrl: urls.playUrl,
        monitorUrl: urls.monitorUrl,
      },
    });
  });

  /**
   * POST /api/rooms/:roomId/join
   */
  router.post('/:roomId/join', async (req, res) => {
    try {
      const body = req.body as Partial<JoinRoomRequest>;
      const result = joinOrResumeParticipant({
        roomId: req.params.roomId,
        displayName: body.displayName ?? '',
        sessionToken: body.sessionToken,
        teamId: body.teamId ?? null,
      });

      await syncRoom(result.room.id);
      res.status(200).json(result);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'ルームへの参加に失敗しました。';
      res.status(400).json({ error: message });
    }
  });

  /**
   * POST /api/rooms/:roomId/verify-host
   */
  router.post('/:roomId/verify-host', (req, res) => {
    const valid = verifyHostToken(req.params.roomId, extractHostToken(req));
    res.json({ valid });
  });

  // ==========================================================================
  // 問題管理 CRUD & 並び替え（ホスト権限必須）
  // ==========================================================================

  router.get('/:roomId/questions', (req, res) => {
    if (!verifyHostToken(req.params.roomId, extractHostToken(req))) {
      res.status(403).json({ error: 'ホスト権限がありません。' });
      return;
    }
    const questions = listRoomQuestions(req.params.roomId);
    res.json({ questions });
  });

  router.post('/:roomId/questions', async (req, res) => {
    try {
      if (!verifyHostToken(req.params.roomId, extractHostToken(req))) {
        res.status(403).json({ error: 'ホスト権限がありません。' });
        return;
      }
      const question = createRoomQuestion(req.params.roomId, req.body as QuestionInput);
      await syncRoom(req.params.roomId);
      res.status(201).json({ question });
    } catch (error) {
      const message = error instanceof Error ? error.message : '問題の作成に失敗しました。';
      res.status(400).json({ error: message });
    }
  });

  router.put('/:roomId/questions/reorder', async (req, res) => {
    try {
      if (!verifyHostToken(req.params.roomId, extractHostToken(req))) {
        res.status(403).json({ error: 'ホスト権限がありません。' });
        return;
      }
      const body = req.body as Partial<ReorderQuestionsRequest>;
      const questions = reorderRoomQuestions(req.params.roomId, body.questionIds ?? []);
      await syncRoom(req.params.roomId);
      res.json({ questions });
    } catch (error) {
      const message = error instanceof Error ? error.message : '問題の並び替えに失敗しました。';
      res.status(400).json({ error: message });
    }
  });

  router.put('/:roomId/questions/:questionId', async (req, res) => {
    try {
      if (!verifyHostToken(req.params.roomId, extractHostToken(req))) {
        res.status(403).json({ error: 'ホスト権限がありません。' });
        return;
      }
      const question = updateRoomQuestion(
        req.params.roomId,
        req.params.questionId,
        req.body as QuestionInput
      );
      await syncRoom(req.params.roomId);
      res.json({ question });
    } catch (error) {
      const message = error instanceof Error ? error.message : '問題の更新に失敗しました。';
      res.status(400).json({ error: message });
    }
  });

  router.delete('/:roomId/questions/:questionId', async (req, res) => {
    try {
      if (!verifyHostToken(req.params.roomId, extractHostToken(req))) {
        res.status(403).json({ error: 'ホスト権限がありません。' });
        return;
      }
      deleteRoomQuestion(req.params.roomId, req.params.questionId);
      await syncRoom(req.params.roomId);
      res.json({ ok: true });
    } catch (error) {
      const message = error instanceof Error ? error.message : '問題の削除に失敗しました。';
      res.status(400).json({ error: message });
    }
  });

  // ==========================================================================
  // 問題セット保存・読込・JSON/CSV インポート・エクスポート（Phase 3）
  // ==========================================================================

  router.post('/:roomId/save-as-question-set', (req, res) => {
    try {
      if (!verifyHostToken(req.params.roomId, extractHostToken(req))) {
        res.status(403).json({ error: 'ホスト権限がありません。' });
        return;
      }
      const title = typeof req.body?.title === 'string' ? req.body.title : '';
      const description = typeof req.body?.description === 'string' ? req.body.description : '';
      const questionSet = saveRoomAsQuestionSet(req.params.roomId, title, description);
      res.status(201).json({ questionSet });
    } catch (error) {
      const message = error instanceof Error ? error.message : '問題セットの保存に失敗しました。';
      res.status(400).json({ error: message });
    }
  });

  router.post('/:roomId/load-question-set', async (req, res) => {
    try {
      if (!verifyHostToken(req.params.roomId, extractHostToken(req))) {
        res.status(403).json({ error: 'ホスト権限がありません。' });
        return;
      }
      const questionSetId = typeof req.body?.questionSetId === 'string' ? req.body.questionSetId : '';
      const mode = req.body?.mode === 'append' ? 'append' : 'replace';
      const questions = loadQuestionSetIntoRoom(req.params.roomId, questionSetId, mode);
      await syncRoom(req.params.roomId);
      res.json({ questions });
    } catch (error) {
      const message = error instanceof Error ? error.message : '問題セットの読み込みに失敗しました。';
      res.status(400).json({ error: message });
    }
  });

  router.get('/:roomId/export/questions.json', (req, res) => {
    try {
      if (!verifyHostToken(req.params.roomId, extractHostToken(req))) {
        res.status(403).json({ error: 'ホスト権限がありません。' });
        return;
      }
      const room = getRoomById(req.params.roomId);
      if (!room) {
        res.status(404).json({ error: 'ルームが見つかりません。' });
        return;
      }
      const questions = listRoomQuestions(room.id);
      const exported = exportQuestionsToJson(room.title, `ルーム ${room.id} からエクスポート`, questions);
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="questions_${room.id}.json"`
      );
      res.send(JSON.stringify(exported, null, 2));
    } catch (error) {
      const message = error instanceof Error ? error.message : 'JSONエクスポートに失敗しました。';
      res.status(400).json({ error: message });
    }
  });

  router.get('/:roomId/export/questions.csv', (req, res) => {
    try {
      if (!verifyHostToken(req.params.roomId, extractHostToken(req))) {
        res.status(403).json({ error: 'ホスト権限がありません。' });
        return;
      }
      const room = getRoomById(req.params.roomId);
      if (!room) {
        res.status(404).json({ error: 'ルームが見つかりません。' });
        return;
      }
      const csv = exportQuestionsToCsv(listRoomQuestions(room.id));
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="questions_${room.id}.csv"`
      );
      res.send(csv);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'CSVエクスポートに失敗しました。';
      res.status(400).json({ error: message });
    }
  });

  router.post('/:roomId/import/questions', async (req, res) => {
    try {
      if (!verifyHostToken(req.params.roomId, extractHostToken(req))) {
        res.status(403).json({ error: 'ホスト権限がありません。' });
        return;
      }
      const room = getRoomById(req.params.roomId);
      if (!room || !room.questionSetId) {
        res.status(404).json({ error: 'ルームが見つかりません。' });
        return;
      }

      const format = req.body?.format === 'csv' ? 'csv' : 'json';
      const mode = req.body?.mode === 'replace' ? 'replace' : 'append';
      const beforeCount = mode === 'replace' ? 0 : listRoomQuestions(room.id).length;

      let questions;
      if (format === 'csv') {
        const csvText = typeof req.body?.csvText === 'string' ? req.body.csvText : '';
        questions = importQuestionsFromCsv(room.questionSetId, csvText, mode, room.id);
      } else {
        questions = importQuestionsFromJson(room.questionSetId, req.body?.jsonPayload, mode, room.id);
      }

      await syncRoom(room.id);
      res.json({
        importedCount: Math.max(0, questions.length - beforeCount),
        questions,
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : '問題のインポートに失敗しました。';
      res.status(400).json({ error: message });
    }
  });

  // ==========================================================================
  // 大会結果 CSV エクスポート（最終スコア一覧 / 全回答ログ）
  // ==========================================================================

  router.get('/:roomId/export/scores.csv', (req, res) => {
    try {
      if (!verifyHostToken(req.params.roomId, extractHostToken(req))) {
        res.status(403).json({ error: 'ホスト権限がありません。' });
        return;
      }
      const roomId = req.params.roomId.toUpperCase();
      const csv = exportRoomScoresCsv(roomId);
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="scores_${roomId}.csv"`);
      res.send(csv);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'スコアCSVの出力に失敗しました。';
      res.status(400).json({ error: message });
    }
  });

  router.get('/:roomId/export/individual-scores.csv', (req, res) => {
    try {
      if (!verifyHostToken(req.params.roomId, extractHostToken(req))) {
        res.status(403).json({ error: 'ホスト権限がありません。' });
        return;
      }
      const roomId = req.params.roomId.toUpperCase();
      const csv = exportRoomIndividualScoresCsv(roomId);
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="individual_scores_${roomId}.csv"`
      );
      res.send(csv);
    } catch (error) {
      const message = error instanceof Error ? error.message : '個人スコアCSVの出力に失敗しました。';
      res.status(400).json({ error: message });
    }
  });

  router.get('/:roomId/export/answers.csv', (req, res) => {
    try {
      if (!verifyHostToken(req.params.roomId, extractHostToken(req))) {
        res.status(403).json({ error: 'ホスト権限がありません。' });
        return;
      }
      const roomId = req.params.roomId.toUpperCase();
      const csv = exportRoomAnswersCsv(roomId);
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="answers_${roomId}.csv"`);
      res.send(csv);
    } catch (error) {
      const message = error instanceof Error ? error.message : '回答ログCSVの出力に失敗しました。';
      res.status(400).json({ error: message });
    }
  });

  return router;
}
