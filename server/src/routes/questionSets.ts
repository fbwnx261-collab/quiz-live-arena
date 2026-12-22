import { Router } from 'express';
import {
  createQuestionSet,
  deleteQuestionSet,
  duplicateQuestionSet,
  exportQuestionsToCsv,
  exportQuestionsToJson,
  getQuestionSetDetail,
  getSampleQuestionsCsv,
  importQuestionsFromCsv,
  importQuestionsFromJson,
  listQuestionSets,
} from '../services/questionSetService';

export const questionSetsRouter = Router();

/**
 * GET /api/question-sets/sample.csv
 * サンプルCSVテンプレートをダウンロード
 */
questionSetsRouter.get('/sample.csv', (_req, res) => {
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="quiz_sample_template.csv"');
  res.send(getSampleQuestionsCsv());
});

/**
 * GET /api/question-sets
 */
questionSetsRouter.get('/', (_req, res) => {
  res.json({ questionSets: listQuestionSets() });
});

/**
 * POST /api/question-sets
 */
questionSetsRouter.post('/', (req, res) => {
  try {
    const title = typeof req.body?.title === 'string' ? req.body.title : '';
    const description = typeof req.body?.description === 'string' ? req.body.description : '';
    const questionSet = createQuestionSet(title, description);
    res.status(201).json({ questionSet });
  } catch (error) {
    const message = error instanceof Error ? error.message : '問題セットの作成に失敗しました。';
    res.status(400).json({ error: message });
  }
});

/**
 * GET /api/question-sets/:setId
 */
questionSetsRouter.get('/:setId', (req, res) => {
  const detail = getQuestionSetDetail(req.params.setId);
  if (!detail) {
    res.status(404).json({ error: '問題セットが見つかりません。' });
    return;
  }
  res.json(detail);
});

/**
 * POST /api/question-sets/:setId/duplicate
 */
questionSetsRouter.post('/:setId/duplicate', (req, res) => {
  try {
    const title = typeof req.body?.title === 'string' ? req.body.title : undefined;
    const questionSet = duplicateQuestionSet(req.params.setId, title);
    res.status(201).json({ questionSet });
  } catch (error) {
    const message = error instanceof Error ? error.message : '問題セットの複製に失敗しました。';
    res.status(400).json({ error: message });
  }
});

/**
 * DELETE /api/question-sets/:setId
 */
questionSetsRouter.delete('/:setId', (req, res) => {
  try {
    deleteQuestionSet(req.params.setId);
    res.json({ ok: true });
  } catch (error) {
    const message = error instanceof Error ? error.message : '問題セットの削除に失敗しました。';
    res.status(400).json({ error: message });
  }
});

/**
 * GET /api/question-sets/:setId/export/json
 */
questionSetsRouter.get('/:setId/export/json', (req, res) => {
  const detail = getQuestionSetDetail(req.params.setId);
  if (!detail) {
    res.status(404).json({ error: '問題セットが見つかりません。' });
    return;
  }
  const exported = exportQuestionsToJson(
    detail.questionSet.title,
    detail.questionSet.description,
    detail.questions
  );
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="question_set_${detail.questionSet.id}.json"`);
  res.send(JSON.stringify(exported, null, 2));
});

/**
 * GET /api/question-sets/:setId/export/csv
 */
questionSetsRouter.get('/:setId/export/csv', (req, res) => {
  const detail = getQuestionSetDetail(req.params.setId);
  if (!detail) {
    res.status(404).json({ error: '問題セットが見つかりません。' });
    return;
  }
  const csv = exportQuestionsToCsv(detail.questions);
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="question_set_${detail.questionSet.id}.csv"`);
  res.send(csv);
});

/**
 * POST /api/question-sets/:setId/import
 */
questionSetsRouter.post('/:setId/import', (req, res) => {
  try {
    const detail = getQuestionSetDetail(req.params.setId);
    if (!detail) {
      res.status(404).json({ error: '問題セットが見つかりません。' });
      return;
    }
    const format = req.body?.format === 'csv' ? 'csv' : 'json';
    const mode = req.body?.mode === 'replace' ? 'replace' : 'append';
    const questions =
      format === 'csv'
        ? importQuestionsFromCsv(detail.questionSet.id, String(req.body?.csvText ?? ''), mode)
        : importQuestionsFromJson(detail.questionSet.id, req.body?.jsonPayload, mode);
    res.json({ importedCount: questions.length, questions });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'インポートに失敗しました。';
    res.status(400).json({ error: message });
  }
});
