import {
  ExportedQuestionItem,
  ExportedQuestionSetFile,
  Question,
  QuestionChoice,
  QuestionInput,
  QuestionSet,
  QuestionType,
} from '../../../shared/types';
import { getDb } from '../db/database';
import { parseCsv, toCsvString } from '../utils/csv';
import { generateUuid } from '../utils/id';
import { readUploadAsDataUri, restoreImageFromDataUri } from '../utils/uploads';
import {
  createQuestionInSet,
  getRoomById,
  listQuestionsBySetId,
  listRoomQuestions,
  recalculateAndPersistRoomScores,
} from './roomService';

const CHOICE_LABELS = ['A', 'B', 'C', 'D', 'E', 'F'];

const QUESTION_CSV_HEADERS = [
  'type',
  'prompt',
  'correctAnswer',
  'acceptedAnswers',
  'choiceA',
  'choiceB',
  'choiceC',
  'choiceD',
  'choiceE',
  'choiceF',
  'timeLimitSec',
  'explanation',
  'imageUrl',
] as const;

interface QuestionSetSummaryRow {
  id: string;
  title: string;
  description: string;
  question_count: number;
  created_at: string;
  updated_at: string;
}

export function listQuestionSets(): QuestionSet[] {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT qs.id, qs.title, qs.description, qs.created_at, qs.updated_at,
              COUNT(q.id) as question_count
       FROM question_sets qs
       LEFT JOIN questions q ON q.question_set_id = qs.id
       GROUP BY qs.id
       ORDER BY qs.updated_at DESC`
    )
    .all() as unknown as QuestionSetSummaryRow[];

  return rows.map((row) => ({
    id: row.id,
    title: row.title,
    description: row.description,
    questionCount: row.question_count,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }));
}

export function getQuestionSetDetail(
  setId: string
): { questionSet: QuestionSet; questions: Question[] } | null {
  const db = getDb();
  const row = db
    .prepare(
      `SELECT qs.id, qs.title, qs.description, qs.created_at, qs.updated_at,
              COUNT(q.id) as question_count
       FROM question_sets qs
       LEFT JOIN questions q ON q.question_set_id = qs.id
       WHERE qs.id = ?
       GROUP BY qs.id`
    )
    .get(setId) as unknown as QuestionSetSummaryRow | undefined;

  if (!row) return null;

  const questions = listQuestionsBySetId(setId);
  return {
    questionSet: {
      id: row.id,
      title: row.title,
      description: row.description,
      questionCount: row.question_count,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    },
    questions,
  };
}

export function createQuestionSet(title: string, description = ''): QuestionSet {
  const cleanTitle = title.trim();
  if (!cleanTitle) {
    throw new Error('問題セットのタイトルを入力してください。');
  }

  const db = getDb();
  const id = generateUuid();
  const now = new Date().toISOString();

  db.prepare(
    'INSERT INTO question_sets (id, title, description, created_at, updated_at) VALUES (?, ?, ?, ?, ?)'
  ).run(id, cleanTitle, description.trim(), now, now);

  return {
    id,
    title: cleanTitle,
    description: description.trim(),
    questionCount: 0,
    createdAt: now,
    updatedAt: now,
  };
}

export function copyQuestionsBetweenSets(
  sourceSetId: string,
  targetSetId: string,
  mode: 'replace' | 'append'
): Question[] {
  const db = getDb();
  const sourceQuestions = listQuestionsBySetId(sourceSetId);

  if (mode === 'replace') {
    db.prepare('DELETE FROM questions WHERE question_set_id = ?').run(targetSetId);
  }

  for (const q of sourceQuestions) {
    createQuestionInSet(targetSetId, {
      type: q.type,
      prompt: q.prompt,
      imageUrl: q.imageUrl,
      choices: q.choices,
      correctAnswer: q.correctAnswer,
      acceptedAnswers: q.acceptedAnswers,
      explanation: q.explanation,
      points: q.points,
      timeLimitSec: q.timeLimitSec,
    });
  }

  db.prepare('UPDATE question_sets SET updated_at = ? WHERE id = ?').run(
    new Date().toISOString(),
    targetSetId
  );

  return listQuestionsBySetId(targetSetId);
}

export function duplicateQuestionSet(sourceSetId: string, customTitle?: string): QuestionSet {
  const detail = getQuestionSetDetail(sourceSetId);
  if (!detail) {
    throw new Error('複製元の問題セットが見つかりません。');
  }

  const newTitle = customTitle?.trim() || `${detail.questionSet.title}（コピー）`;
  const created = createQuestionSet(newTitle, detail.questionSet.description);
  copyQuestionsBetweenSets(sourceSetId, created.id, 'replace');

  return {
    ...created,
    questionCount: detail.questions.length,
  };
}

export function deleteQuestionSet(setId: string): void {
  const db = getDb();
  const existing = db
    .prepare('SELECT id FROM question_sets WHERE id = ?')
    .get(setId) as unknown as { id: string } | undefined;
  if (!existing) {
    throw new Error('指定された問題セットが見つかりません。');
  }
  db.prepare('DELETE FROM question_sets WHERE id = ?').run(setId);
}

export function saveRoomAsQuestionSet(
  roomId: string,
  title: string,
  description = ''
): QuestionSet {
  const room = getRoomById(roomId);
  if (!room || !room.questionSetId) {
    throw new Error('ルームが見つかりません。');
  }

  const questions = listRoomQuestions(room.id);
  if (questions.length === 0) {
    throw new Error('保存する問題が1問もありません。');
  }

  const created = createQuestionSet(title.trim() || `${room.title}（保存版）`, description);
  copyQuestionsBetweenSets(room.questionSetId, created.id, 'replace');
  return {
    ...created,
    questionCount: questions.length,
  };
}

export function loadQuestionSetIntoRoom(
  roomId: string,
  sourceSetId: string,
  mode: 'replace' | 'append' = 'replace'
): Question[] {
  const db = getDb();
  const room = getRoomById(roomId);
  if (!room || !room.questionSetId) {
    throw new Error('ルームが見つかりません。');
  }
  if (sourceSetId === room.questionSetId) {
    return listRoomQuestions(room.id);
  }
  const sourceDetail = getQuestionSetDetail(sourceSetId);
  if (!sourceDetail) {
    throw new Error('読み込み元の問題セットが見つかりません。');
  }

  const now = new Date().toISOString();
  if (mode === 'replace') {
    db.prepare(
      `UPDATE rooms
       SET current_question_id = NULL, current_question_index = -1, focused_entry_id = NULL, updated_at = ?
       WHERE id = ?`
    ).run(now, room.id);
  }

  const loaded = copyQuestionsBetweenSets(sourceSetId, room.questionSetId, mode);

  if (loaded.length > 0 && (mode === 'replace' || !room.currentQuestionId)) {
    db.prepare(
      'UPDATE rooms SET current_question_id = ?, current_question_index = 0, updated_at = ? WHERE id = ?'
    ).run(loaded[0].id, now, room.id);
  }

  recalculateAndPersistRoomScores(room.id);
  return loaded;
}

// ============================================================================
// JSON エクスポート & インポート（アップロード画像の Base64 埋め込み・復元対応）
// ============================================================================

export function exportQuestionsToJson(
  title: string,
  description: string,
  questions: Question[]
): ExportedQuestionSetFile {
  const exportedQuestions: ExportedQuestionItem[] = questions.map((q) => {
    const imageDataUri = readUploadAsDataUri(q.imageUrl);
    return {
      type: q.type,
      prompt: q.prompt,
      choices: q.choices,
      correctAnswer: q.correctAnswer,
      acceptedAnswers: q.acceptedAnswers,
      explanation: q.explanation,
      points: q.points,
      timeLimitSec: q.timeLimitSec,
      imageUrl: imageDataUri ? null : q.imageUrl,
      imageDataUri: imageDataUri ?? null,
    };
  });

  return {
    format: 'quiz-live-question-set',
    version: 1,
    title,
    description,
    exportedAt: new Date().toISOString(),
    questions: exportedQuestions,
  };
}

export function importQuestionsFromJson(
  targetSetId: string,
  rawPayload: unknown,
  mode: 'replace' | 'append' = 'append',
  roomIdToSync?: string
): Question[] {
  const db = getDb();

  let items: unknown[];
  if (Array.isArray(rawPayload)) {
    items = rawPayload;
  } else if (
    rawPayload &&
    typeof rawPayload === 'object' &&
    Array.isArray((rawPayload as { questions?: unknown[] }).questions)
  ) {
    items = (rawPayload as { questions: unknown[] }).questions;
  } else {
    throw new Error('JSONファイルの形式が正しくありません（questions配列が必要です）。');
  }

  if (items.length === 0) {
    throw new Error('インポート対象の問題が0件です。');
  }

  // 全件を事前にバリデーション＆入力構築（エラー時は一切DBを変更しない）
  const parsedInputs: QuestionInput[] = items.map((raw, idx) => {
    if (!raw || typeof raw !== 'object') {
      throw new Error(`${idx + 1}問目のデータ形式が不正です。`);
    }
    const item = raw as Partial<ExportedQuestionItem>;
    const type: QuestionType =
      item.type === 'MULTIPLE_CHOICE'
        ? 'MULTIPLE_CHOICE'
        : item.type === 'NUMBER'
          ? 'NUMBER'
          : 'FREE_TEXT';

    let resolvedImageUrl: string | null = item.imageUrl ?? null;
    if (item.imageDataUri) {
      resolvedImageUrl = restoreImageFromDataUri(item.imageDataUri);
    }

    return {
      type,
      prompt: String(item.prompt ?? ''),
      choices: Array.isArray(item.choices) ? item.choices : [],
      correctAnswer: String(item.correctAnswer ?? ''),
      acceptedAnswers: Array.isArray(item.acceptedAnswers) ? item.acceptedAnswers.map(String) : [],
      explanation: String(item.explanation ?? ''),
      points: typeof item.points === 'number' ? item.points : 1,
      timeLimitSec: typeof item.timeLimitSec === 'number' ? item.timeLimitSec : 30,
      imageUrl: resolvedImageUrl,
    };
  });

  const now = new Date().toISOString();
  if (mode === 'replace') {
    if (roomIdToSync) {
      db.prepare(
        'UPDATE rooms SET current_question_id = NULL, current_question_index = -1, focused_entry_id = NULL, updated_at = ? WHERE id = ?'
      ).run(now, roomIdToSync);
    }
    db.prepare('DELETE FROM questions WHERE question_set_id = ?').run(targetSetId);
  }

  for (let i = 0; i < parsedInputs.length; i += 1) {
    try {
      createQuestionInSet(targetSetId, parsedInputs[i]);
    } catch (err) {
      const msg = err instanceof Error ? err.message : '不正なデータです。';
      throw new Error(`${i + 1}問目のインポートエラー: ${msg}`);
    }
  }

  const all = listQuestionsBySetId(targetSetId);
  if (roomIdToSync && all.length > 0) {
    const room = getRoomById(roomIdToSync);
    if (room && (mode === 'replace' || !room.currentQuestionId)) {
      db.prepare(
        'UPDATE rooms SET current_question_id = ?, current_question_index = 0, updated_at = ? WHERE id = ?'
      ).run(all[0].id, now, room.id);
    }
    recalculateAndPersistRoomScores(roomIdToSync);
  }

  return all;
}

// ============================================================================
// CSV エクスポート & インポート & サンプルテンプレート（UTF-8 BOM付き）
// ============================================================================

export function exportQuestionsToCsv(questions: Question[]): string {
  const rows = questions.map((q) => {
    let correctOut = q.correctAnswer;
    const choiceTexts = ['', '', '', '', '', ''];

    if (q.type === 'MULTIPLE_CHOICE') {
      q.choices.slice(0, 6).forEach((c, idx) => {
        choiceTexts[idx] = c.text;
        if (c.id === q.correctAnswer) {
          correctOut = CHOICE_LABELS[idx] ?? c.label;
        }
      });
    }

    return [
      q.type,
      q.prompt,
      correctOut,
      q.acceptedAnswers.join('|'),
      choiceTexts[0],
      choiceTexts[1],
      choiceTexts[2],
      choiceTexts[3],
      choiceTexts[4],
      choiceTexts[5],
      q.timeLimitSec,
      q.explanation,
      q.imageUrl ?? '',
    ];
  });

  return toCsvString(QUESTION_CSV_HEADERS, rows);
}

export function getSampleQuestionsCsv(): string {
  return toCsvString(QUESTION_CSV_HEADERS, [
    [
      'FREE_TEXT',
      '日本の首都はどこでしょう？',
      '東京',
      '東京都|とうきょう|Tokyo',
      '',
      '',
      '',
      '',
      '',
      '',
      30,
      '日本の首都は東京（東京都）です。',
      '',
    ],
    [
      'MULTIPLE_CHOICE',
      '太陽系で地球に最も近い恒星はどれでしょう？',
      'A',
      '',
      '太陽',
      '月',
      '火星',
      'シリウス',
      '',
      '',
      20,
      '月は衛星、火星は惑星です。',
      '',
    ],
  ]);
}

export function importQuestionsFromCsv(
  targetSetId: string,
  csvText: string,
  mode: 'replace' | 'append' = 'append',
  roomIdToSync?: string
): Question[] {
  const rows = parseCsv(csvText);
  if (rows.length < 2) {
    throw new Error('CSVにヘッダー行および1件以上の問題データが必要です。');
  }

  const headerRow = rows[0].map((h) => h.trim());
  const colIndex = (name: string) =>
    headerRow.findIndex((h) => h.toLowerCase() === name.toLowerCase());

  const idxType = colIndex('type');
  const idxPrompt = colIndex('prompt');
  const idxCorrect = colIndex('correctAnswer');
  const idxAccepted = colIndex('acceptedAnswers');
  const idxChoices = ['choiceA', 'choiceB', 'choiceC', 'choiceD', 'choiceE', 'choiceF'].map(
    colIndex
  );
  const idxTimeLimit = colIndex('timeLimitSec');
  const idxExplanation = colIndex('explanation');
  const idxImageUrl = colIndex('imageUrl');

  if (idxPrompt === -1 || idxCorrect === -1) {
    throw new Error('CSVヘッダーに必須列（prompt, correctAnswer）が見つかりません。');
  }

  const getCell = (row: string[], idx: number) => (idx >= 0 ? (row[idx] ?? '').trim() : '');

  const parsedInputs: QuestionInput[] = [];

  for (let r = 1; r < rows.length; r += 1) {
    const row = rows[r];
    const lineNo = r + 1;

    const rawType = getCell(row, idxType).toUpperCase();
    const type: QuestionType =
      rawType === 'MULTIPLE_CHOICE' || rawType === 'CHOICE' || rawType === '選択式'
        ? 'MULTIPLE_CHOICE'
        : 'FREE_TEXT';

    const prompt = getCell(row, idxPrompt);
    const rawCorrect = getCell(row, idxCorrect);
    if (!prompt) {
      throw new Error(`CSV ${lineNo}行目: 問題文（prompt）が空です。`);
    }
    if (!rawCorrect) {
      throw new Error(`CSV ${lineNo}行目: 正解（correctAnswer）が空です。`);
    }

    const timeLimitRaw = getCell(row, idxTimeLimit);
    const timeLimitSec =
      timeLimitRaw === '' ? 30 : Number.isFinite(Number(timeLimitRaw)) ? Number(timeLimitRaw) : 30;
    const explanation = getCell(row, idxExplanation);
    const imageUrl = getCell(row, idxImageUrl) || null;

    if (type === 'MULTIPLE_CHOICE') {
      const choices: QuestionChoice[] = [];
      idxChoices.forEach((cIdx, idx) => {
        const text = getCell(row, cIdx);
        if (text) {
          choices.push({
            id: `choice_${idx + 1}`,
            label: CHOICE_LABELS[idx],
            text,
          });
        }
      });

      if (choices.length < 2 || choices.length > 6) {
        throw new Error(`CSV ${lineNo}行目: 選択式の選択肢（choiceA〜choiceF）は2〜6個入力してください。`);
      }

      // A〜Fラベル / choice_1 / 選択肢テキスト のいずれでも正解を解決
      const upperCorrect = rawCorrect.toUpperCase();
      const matched =
        choices.find((c) => c.label.toUpperCase() === upperCorrect) ??
        choices.find((c) => c.id === rawCorrect) ??
        choices.find((c) => c.text === rawCorrect);

      if (!matched) {
        throw new Error(
          `CSV ${lineNo}行目: 正解「${rawCorrect}」が選択肢（A〜Fまたはテキスト）と一致しません。`
        );
      }

      parsedInputs.push({
        type: 'MULTIPLE_CHOICE',
        prompt,
        choices,
        correctAnswer: matched.id,
        timeLimitSec,
        explanation,
        imageUrl,
      });
    } else {
      const acceptedRaw = getCell(row, idxAccepted);
      const acceptedAnswers = acceptedRaw
        ? acceptedRaw
            .split(/[|｜、,]+/)
            .map((s) => s.trim())
            .filter(Boolean)
        : [];

      parsedInputs.push({
        type: 'FREE_TEXT',
        prompt,
        correctAnswer: rawCorrect,
        acceptedAnswers,
        timeLimitSec,
        explanation,
        imageUrl,
      });
    }
  }

  const db = getDb();
  const now = new Date().toISOString();

  if (mode === 'replace') {
    if (roomIdToSync) {
      db.prepare(
        'UPDATE rooms SET current_question_id = NULL, current_question_index = -1, focused_entry_id = NULL, updated_at = ? WHERE id = ?'
      ).run(now, roomIdToSync);
    }
    db.prepare('DELETE FROM questions WHERE question_set_id = ?').run(targetSetId);
  }

  for (const input of parsedInputs) {
    createQuestionInSet(targetSetId, input);
  }

  const all = listQuestionsBySetId(targetSetId);
  if (roomIdToSync && all.length > 0) {
    const room = getRoomById(roomIdToSync);
    if (room && (mode === 'replace' || !room.currentQuestionId)) {
      db.prepare(
        'UPDATE rooms SET current_question_id = ?, current_question_index = 0, updated_at = ? WHERE id = ?'
      ).run(all[0].id, now, room.id);
    }
    recalculateAndPersistRoomScores(roomIdToSync);
  }

  return all;
}
