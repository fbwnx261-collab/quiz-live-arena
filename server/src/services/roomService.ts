import {
  Answer,
  AnswerSummaryForMonitor,
  ClientRole,
  CreateRoomRequest,
  DEFAULT_ROOM_SETTINGS,
  EntryType,
  Participant,
  PublicQuestion,
  Question,
  QuestionChoice,
  QuestionInput,
  QuestionType,
  Room,
  RoomMode,
  RoomPhase,
  RoomSettings,
  RoomSnapshot,
  ScoreboardEntry,
  Team,
  canTransitionPhase,
  normalizeAnswerText,
} from '../../../shared/types';
import { getDb } from '../db/database';
import { toCsvString } from '../utils/csv';
import { generateRoomCode, generateToken, generateUuid, pickAvatarColor } from '../utils/id';
import { buildRoomNetworkUrls } from '../utils/network';

// ============================================================================
// DB Row 型定義
// ============================================================================

interface RoomRow {
  id: string;
  title: string;
  mode: RoomMode;
  phase: RoomPhase;
  host_token: string;
  question_set_id: string | null;
  current_question_id: string | null;
  current_question_index: number;
  question_started_at: number | null;
  question_ends_at: number | null;
  reveal_mode: 'ALL' | 'INDIVIDUAL';
  focused_entry_id: string | null;
  settings_json: string;
  created_at: string;
  updated_at: string;
}

interface TeamRow {
  id: string;
  room_id: string;
  name: string;
  color: string;
  leader_participant_id: string | null;
  correct_count: number;
  total_score: number;
  score_adjustment: number;
  created_at: string;
}

interface ParticipantRow {
  id: string;
  room_id: string;
  team_id: string | null;
  display_name: string;
  avatar_color: string;
  session_token: string;
  is_connected: number;
  correct_count: number;
  total_score: number;
  score_adjustment: number;
  joined_at: string;
  last_seen_at: string;
}

interface QuestionRow {
  id: string;
  question_set_id: string;
  order_index: number;
  type: QuestionType;
  prompt: string;
  image_url: string | null;
  choices_json: string;
  correct_answer: string;
  accepted_answers_json: string;
  explanation: string;
  points: number;
  time_limit_sec: number;
  created_at: string;
  updated_at: string;
}

interface AnswerRow {
  id: string;
  room_id: string;
  question_id: string;
  entry_type: EntryType;
  entry_id: string;
  submitted_by_participant_id: string | null;
  answer_text: string;
  selected_choice_id: string | null;
  is_revealed: number;
  auto_is_correct: number | null;
  is_correct: number | null;
  is_finalized: number;
  awarded_points: number;
  response_time_ms: number | null;
  submitted_at: string;
  updated_at: string;
}

// ============================================================================
// マッパー & ユーティリティ
// ============================================================================

const CHOICE_LABELS = ['A', 'B', 'C', 'D', 'E', 'F'];

const TEAM_COLORS = [
  '#38bdf8', // sky
  '#f472b6', // pink
  '#34d399', // emerald
  '#fbbf24', // amber
  '#a78bfa', // violet
  '#fb923c', // orange
  '#2dd4bf', // teal
  '#f87171', // red
];

function parseJsonSafe<T>(raw: string, fallback: T): T {
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function mapRoom(row: RoomRow): Room {
  const parsedSettings = parseJsonSafe<Partial<RoomSettings>>(row.settings_json, {});
  return {
    id: row.id,
    title: row.title,
    mode: row.mode,
    phase: row.phase,
    questionSetId: row.question_set_id,
    currentQuestionId: row.current_question_id,
    currentQuestionIndex: row.current_question_index,
    questionStartedAt: row.question_started_at,
    questionEndsAt: row.question_ends_at,
    revealMode: row.reveal_mode,
    focusedEntryId: row.focused_entry_id,
    settings: { ...DEFAULT_ROOM_SETTINGS, ...parsedSettings },
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapTeam(row: TeamRow): Team {
  return {
    id: row.id,
    roomId: row.room_id,
    name: row.name,
    color: row.color,
    leaderParticipantId: row.leader_participant_id,
    correctCount: row.correct_count ?? 0,
    totalScore: row.total_score ?? 0,
    scoreAdjustment: row.score_adjustment,
    createdAt: row.created_at,
  };
}

function mapParticipant(row: ParticipantRow): Participant {
  return {
    id: row.id,
    roomId: row.room_id,
    teamId: row.team_id,
    displayName: row.display_name,
    avatarColor: row.avatar_color,
    isConnected: row.is_connected === 1,
    correctCount: row.correct_count ?? 0,
    totalScore: row.total_score ?? 0,
    scoreAdjustment: row.score_adjustment,
    joinedAt: row.joined_at,
    lastSeenAt: row.last_seen_at,
  };
}

function mapQuestion(row: QuestionRow): Question {
  return {
    id: row.id,
    questionSetId: row.question_set_id,
    orderIndex: row.order_index,
    type: row.type,
    prompt: row.prompt,
    imageUrl: row.image_url,
    choices: parseJsonSafe<QuestionChoice[]>(row.choices_json, []),
    correctAnswer: row.correct_answer,
    acceptedAnswers: parseJsonSafe<string[]>(row.accepted_answers_json, []),
    explanation: row.explanation,
    points: row.points,
    timeLimitSec: row.time_limit_sec,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function toPublicQuestion(question: Question, revealCorrect: boolean): PublicQuestion {
  const base: PublicQuestion = {
    id: question.id,
    questionSetId: question.questionSetId,
    orderIndex: question.orderIndex,
    type: question.type,
    prompt: question.prompt,
    imageUrl: question.imageUrl,
    choices: question.choices,
    points: question.points,
    timeLimitSec: question.timeLimitSec,
  };

  if (revealCorrect) {
    base.correctAnswer = question.correctAnswer;
    base.acceptedAnswers = question.acceptedAnswers;
    base.explanation = question.explanation;
  }

  return base;
}

function mapAnswer(row: AnswerRow): Answer {
  return {
    id: row.id,
    roomId: row.room_id,
    questionId: row.question_id,
    entryType: row.entry_type,
    entryId: row.entry_id,
    submittedByParticipantId: row.submitted_by_participant_id,
    answerText: row.answer_text,
    selectedChoiceId: row.selected_choice_id,
    isRevealed: row.is_revealed === 1,
    autoIsCorrect: row.auto_is_correct === null ? null : row.auto_is_correct === 1,
    isCorrect: row.is_correct === null ? null : row.is_correct === 1,
    isFinalized: row.is_finalized === 1,
    awardedPoints: row.awarded_points,
    responseTimeMs: row.response_time_ms,
    submittedAt: row.submitted_at,
    updatedAt: row.updated_at,
  };
}

// ============================================================================
// 自動正誤判定（記述式正規化 & 選択式照合）
// ============================================================================

export function evaluateAnswerAutomatically(
  question: Question,
  answerText: string,
  selectedChoiceId: string | null
): boolean {
  if (question.type === 'MULTIPLE_CHOICE') {
    if (!selectedChoiceId) return false;
    return selectedChoiceId === question.correctAnswer;
  }

  const normalizedSubmitted = normalizeAnswerText(answerText);
  if (!normalizedSubmitted) return false;

  const candidates = [question.correctAnswer, ...question.acceptedAnswers]
    .map((candidate) => normalizeAnswerText(candidate))
    .filter((candidate) => candidate.length > 0);

  return candidates.includes(normalizedSubmitted);
}

// ============================================================================
// ルーム・設定・モード操作
// ============================================================================

function ensureDefaultTeamsIfEmpty(roomId: string): void {
  const db = getDb();
  const countRow = db
    .prepare('SELECT COUNT(*) as cnt FROM teams WHERE room_id = ?')
    .get(roomId) as unknown as { cnt: number };

  if (countRow.cnt === 0) {
    const now = new Date().toISOString();
    const insert = db.prepare(
      'INSERT INTO teams (id, room_id, name, color, created_at) VALUES (?, ?, ?, ?, ?)'
    );
    insert.run(generateUuid(), roomId, 'Aチーム', TEAM_COLORS[0], now);
    insert.run(generateUuid(), roomId, 'Bチーム', TEAM_COLORS[1], now);
  }
}

export function createRoom(input: CreateRoomRequest): { room: Room; hostToken: string } {
  const db = getDb();
  const title = input.title.trim() || 'リアルタイムクイズ大会';
  const mode: RoomMode = input.mode === 'TEAM' ? 'TEAM' : 'INDIVIDUAL';
  const settings: RoomSettings = {
    ...DEFAULT_ROOM_SETTINGS,
    ...(input.settings ?? {}),
  };

  let roomId: string;
  const existsStmt = db.prepare('SELECT 1 FROM rooms WHERE id = ?');
  const rawCustomCode = (input.customRoomCode ?? '').trim().toUpperCase();

  if (rawCustomCode) {
    if (!/^[A-Z0-9-]{3,16}$/.test(rawCustomCode)) {
      throw new Error('ルームコードは3〜16文字の半角英数字・ハイフン（-）で入力してください。');
    }
    if (existsStmt.get(rawCustomCode)) {
      throw new Error(
        `ルームコード「${rawCustomCode}」はすでに使用されています。別のコードを指定してください。`
      );
    }
    roomId = rawCustomCode;
  } else {
    roomId = generateRoomCode(6);
    while (existsStmt.get(roomId)) {
      roomId = generateRoomCode(6);
    }
  }

  const now = new Date().toISOString();

  // ルーム専用の問題セットを作成し、事前保存セットが指定されていれば問題をコピーする（マスター保護）
  const roomQuestionSetId = generateUuid();
  db.prepare(
    'INSERT INTO question_sets (id, title, description, created_at, updated_at) VALUES (?, ?, ?, ?, ?)'
  ).run(roomQuestionSetId, `${title} の問題セット`, `ルーム ${roomId} 用の問題セット`, now, now);

  let initialQuestionId: string | null = null;
  let initialQuestionIndex = -1;

  if (input.questionSetId) {
    const sourceQuestions = listQuestionsBySetId(input.questionSetId);
    sourceQuestions.forEach((q, idx) => {
      const copied = createQuestionInSet(roomQuestionSetId, {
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
      if (idx === 0) {
        initialQuestionId = copied.id;
        initialQuestionIndex = 0;
      }
    });
  }

  const hostToken = generateToken(24);

  db.prepare(
    `INSERT INTO rooms (
      id, title, mode, phase, host_token, question_set_id,
      current_question_id, current_question_index, settings_json, created_at, updated_at
    ) VALUES (?, ?, ?, 'LOBBY', ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    roomId,
    title,
    mode,
    hostToken,
    roomQuestionSetId,
    initialQuestionId,
    initialQuestionIndex,
    JSON.stringify(settings),
    now,
    now
  );

  if (mode === 'TEAM') {
    ensureDefaultTeamsIfEmpty(roomId);
  }

  const row = db.prepare('SELECT * FROM rooms WHERE id = ?').get(roomId) as unknown as RoomRow;
  return { room: mapRoom(row), hostToken };
}

export function getRoomById(roomId: string): Room | null {
  const db = getDb();
  const row = db
    .prepare('SELECT * FROM rooms WHERE id = ?')
    .get(roomId.toUpperCase()) as unknown as RoomRow | undefined;
  return row ? mapRoom(row) : null;
}

export function listActiveTimedRooms(): Room[] {
  const db = getDb();
  const rows = db
    .prepare("SELECT * FROM rooms WHERE phase = 'QUESTION_ACTIVE' AND question_ends_at IS NOT NULL")
    .all() as unknown as RoomRow[];
  return rows.map(mapRoom);
}

export function verifyHostToken(roomId: string, hostToken: string | undefined): boolean {
  if (!hostToken) return false;
  const db = getDb();
  const row = db
    .prepare('SELECT host_token FROM rooms WHERE id = ?')
    .get(roomId.toUpperCase()) as unknown as { host_token: string } | undefined;
  return Boolean(row && row.host_token === hostToken);
}

export function updateRoomSettings(roomId: string, partial: Partial<RoomSettings>): RoomSettings {
  const db = getDb();
  const normalizedRoomId = roomId.toUpperCase();
  const room = getRoomById(normalizedRoomId);
  if (!room) {
    throw new Error('ルームが見つかりません。');
  }

  const nextSettings: RoomSettings = {
    ...room.settings,
    ...partial,
  };

  db.prepare('UPDATE rooms SET settings_json = ?, updated_at = ? WHERE id = ?').run(
    JSON.stringify(nextSettings),
    new Date().toISOString(),
    normalizedRoomId
  );

  return nextSettings;
}

export function updateRoomMode(roomId: string, mode: RoomMode): Room {
  const db = getDb();
  const normalizedRoomId = roomId.toUpperCase();
  const room = getRoomById(normalizedRoomId);
  if (!room) {
    throw new Error('ルームが見つかりません。');
  }
  if (room.phase !== 'LOBBY') {
    throw new Error('参加形式（個人戦／チーム戦）はロビー待機中のみ変更できます。');
  }

  const nextMode: RoomMode = mode === 'TEAM' ? 'TEAM' : 'INDIVIDUAL';
  db.prepare('UPDATE rooms SET mode = ?, updated_at = ? WHERE id = ?').run(
    nextMode,
    new Date().toISOString(),
    normalizedRoomId
  );

  if (nextMode === 'TEAM') {
    ensureDefaultTeamsIfEmpty(normalizedRoomId);
  }

  recalculateAndPersistRoomScores(normalizedRoomId);
  return getRoomById(normalizedRoomId)!;
}

// ============================================================================
// チーム管理 & リーダー交代（B-01〜B-05）
// ============================================================================

export function createTeam(roomId: string, name: string, color?: string): Team {
  const db = getDb();
  const normalizedRoomId = roomId.toUpperCase();
  const room = getRoomById(normalizedRoomId);
  if (!room) {
    throw new Error('ルームが見つかりません。');
  }

  const cleanName = name.trim();
  if (!cleanName) {
    throw new Error('チーム名を入力してください。');
  }
  if (cleanName.length > 24) {
    throw new Error('チーム名は24文字以内で入力してください。');
  }

  const countRow = db
    .prepare('SELECT COUNT(*) as cnt FROM teams WHERE room_id = ?')
    .get(normalizedRoomId) as unknown as { cnt: number };

  const id = generateUuid();
  const teamColor = color?.trim() || TEAM_COLORS[countRow.cnt % TEAM_COLORS.length];
  const now = new Date().toISOString();

  db.prepare(
    'INSERT INTO teams (id, room_id, name, color, created_at) VALUES (?, ?, ?, ?, ?)'
  ).run(id, normalizedRoomId, cleanName, teamColor, now);

  const row = db.prepare('SELECT * FROM teams WHERE id = ?').get(id) as unknown as TeamRow;
  return mapTeam(row);
}

export function updateTeam(
  roomId: string,
  teamId: string,
  updates: { name?: string; color?: string }
): Team {
  const db = getDb();
  const normalizedRoomId = roomId.toUpperCase();
  const existing = db
    .prepare('SELECT * FROM teams WHERE id = ? AND room_id = ?')
    .get(teamId, normalizedRoomId) as unknown as TeamRow | undefined;

  if (!existing) {
    throw new Error('指定されたチームが見つかりません。');
  }

  const nextName = updates.name !== undefined ? updates.name.trim() : existing.name;
  if (!nextName) {
    throw new Error('チーム名を入力してください。');
  }
  const nextColor = updates.color?.trim() || existing.color;

  db.prepare('UPDATE teams SET name = ?, color = ? WHERE id = ?').run(nextName, nextColor, teamId);

  const row = db.prepare('SELECT * FROM teams WHERE id = ?').get(teamId) as unknown as TeamRow;
  return mapTeam(row);
}

export function deleteTeam(roomId: string, teamId: string): void {
  const db = getDb();
  const normalizedRoomId = roomId.toUpperCase();
  const existing = db
    .prepare('SELECT id FROM teams WHERE id = ? AND room_id = ?')
    .get(teamId, normalizedRoomId) as unknown as { id: string } | undefined;

  if (!existing) {
    throw new Error('指定されたチームが見つかりません。');
  }

  db.prepare("DELETE FROM answers WHERE room_id = ? AND entry_type = 'TEAM' AND entry_id = ?").run(
    normalizedRoomId,
    teamId
  );
  db.prepare('UPDATE rooms SET focused_entry_id = NULL WHERE id = ? AND focused_entry_id = ?').run(
    normalizedRoomId,
    teamId
  );
  // participants.team_id は ON DELETE SET NULL で自動的に NULL になる
  db.prepare('DELETE FROM teams WHERE id = ?').run(teamId);
  recalculateAndPersistRoomScores(normalizedRoomId);
}

/**
 * チームリーダーの自動補完・引き継ぎヘルパー
 */
function reassignLeaderIfNeeded(roomId: string, teamId: string, leavingParticipantId?: string): void {
  const db = getDb();
  const team = db
    .prepare('SELECT * FROM teams WHERE id = ? AND room_id = ?')
    .get(teamId, roomId) as unknown as TeamRow | undefined;
  if (!team) return;

  if (!leavingParticipantId || team.leader_participant_id === leavingParticipantId) {
    const members = db
      .prepare('SELECT id FROM participants WHERE room_id = ? AND team_id = ? ORDER BY joined_at ASC')
      .all(roomId, teamId) as unknown as Array<{ id: string }>;

    const nextLeaderId = members[0]?.id ?? null;
    db.prepare('UPDATE teams SET leader_participant_id = ? WHERE id = ?').run(nextLeaderId, teamId);
  }
}

export function assignParticipantToTeam(
  roomId: string,
  participantId: string,
  targetTeamId: string | null
): void {
  const db = getDb();
  const normalizedRoomId = roomId.toUpperCase();

  const participant = db
    .prepare('SELECT * FROM participants WHERE id = ? AND room_id = ?')
    .get(participantId, normalizedRoomId) as unknown as ParticipantRow | undefined;
  if (!participant) {
    throw new Error('対象の参加者が見つかりません。');
  }

  let targetTeam: TeamRow | undefined;
  if (targetTeamId) {
    targetTeam = db
      .prepare('SELECT * FROM teams WHERE id = ? AND room_id = ?')
      .get(targetTeamId, normalizedRoomId) as unknown as TeamRow | undefined;
    if (!targetTeam) {
      throw new Error('指定されたチームが見つかりません。');
    }
  }

  const previousTeamId = participant.team_id;
  if (previousTeamId === targetTeamId) return;

  db.prepare('UPDATE participants SET team_id = ? WHERE id = ?').run(targetTeamId, participantId);

  // 元チームのリーダーだった場合は残りメンバーへ自動引き継ぎ
  if (previousTeamId) {
    reassignLeaderIfNeeded(normalizedRoomId, previousTeamId, participantId);
  }

  // 移動先チームにリーダーが未設定なら、最初に所属したメンバーを自動でリーダーにする
  if (targetTeam && !targetTeam.leader_participant_id) {
    db.prepare('UPDATE teams SET leader_participant_id = ? WHERE id = ?').run(
      participantId,
      targetTeam.id
    );
  }

  recalculateAndPersistRoomScores(normalizedRoomId);
}

export function setTeamLeader(roomId: string, teamId: string, participantId: string): Team {
  const db = getDb();
  const normalizedRoomId = roomId.toUpperCase();

  const team = db
    .prepare('SELECT * FROM teams WHERE id = ? AND room_id = ?')
    .get(teamId, normalizedRoomId) as unknown as TeamRow | undefined;
  if (!team) {
    throw new Error('指定されたチームが見つかりません。');
  }

  const member = db
    .prepare('SELECT id FROM participants WHERE id = ? AND room_id = ? AND team_id = ?')
    .get(participantId, normalizedRoomId, teamId) as unknown as { id: string } | undefined;
  if (!member) {
    throw new Error('指定された参加者はこのチームに所属していません。');
  }

  db.prepare('UPDATE teams SET leader_participant_id = ? WHERE id = ?').run(participantId, teamId);

  const updated = db.prepare('SELECT * FROM teams WHERE id = ?').get(teamId) as unknown as TeamRow;
  return mapTeam(updated);
}

// ============================================================================
// 参加者管理・自動復帰・強制退出（A-05, A-06）
// ============================================================================

export function joinOrResumeParticipant(params: {
  roomId: string;
  displayName: string;
  sessionToken?: string;
  teamId?: string | null;
}): { room: Room; participant: Participant; sessionToken: string } {
  const db = getDb();
  const normalizedRoomId = params.roomId.toUpperCase();
  const room = getRoomById(normalizedRoomId);
  if (!room) {
    throw new Error('指定されたルームが見つかりません。');
  }

  const now = new Date().toISOString();

  if (params.sessionToken) {
    const existing = db
      .prepare('SELECT * FROM participants WHERE room_id = ? AND session_token = ?')
      .get(normalizedRoomId, params.sessionToken) as unknown as ParticipantRow | undefined;

    if (existing) {
      const updatedName = params.displayName.trim() || existing.display_name;
      db.prepare(
        'UPDATE participants SET display_name = ?, last_seen_at = ?, is_connected = 1 WHERE id = ?'
      ).run(updatedName, now, existing.id);

      const refreshed = db
        .prepare('SELECT * FROM participants WHERE id = ?')
        .get(existing.id) as unknown as ParticipantRow;

      return {
        room,
        participant: mapParticipant(refreshed),
        sessionToken: refreshed.session_token,
      };
    }
  }

  const cleanName = params.displayName.trim();
  if (!cleanName) {
    throw new Error('ニックネームを入力してください。');
  }
  if (cleanName.length > 24) {
    throw new Error('ニックネームは24文字以内で入力してください。');
  }

  const countRow = db
    .prepare('SELECT COUNT(*) as cnt FROM participants WHERE room_id = ?')
    .get(normalizedRoomId) as unknown as { cnt: number };

  const id = generateUuid();
  const sessionToken = generateToken(24);
  const avatarColor = pickAvatarColor(countRow.cnt);

  db.prepare(
    `INSERT INTO participants (
      id, room_id, team_id, display_name, avatar_color, session_token, is_connected, joined_at, last_seen_at
    ) VALUES (?, ?, NULL, ?, ?, ?, 1, ?, ?)`
  ).run(id, normalizedRoomId, cleanName, avatarColor, sessionToken, now, now);

  if (params.teamId) {
    assignParticipantToTeam(normalizedRoomId, id, params.teamId);
  }

  const created = db
    .prepare('SELECT * FROM participants WHERE id = ?')
    .get(id) as unknown as ParticipantRow;
  return {
    room,
    participant: mapParticipant(created),
    sessionToken,
  };
}

export function getParticipantBySessionToken(
  roomId: string,
  sessionToken: string | undefined
): Participant | null {
  if (!sessionToken) return null;
  const db = getDb();
  const row = db
    .prepare('SELECT * FROM participants WHERE room_id = ? AND session_token = ?')
    .get(roomId.toUpperCase(), sessionToken) as unknown as ParticipantRow | undefined;
  return row ? mapParticipant(row) : null;
}

export function setParticipantConnection(participantId: string, isConnected: boolean): void {
  const db = getDb();
  db.prepare('UPDATE participants SET is_connected = ?, last_seen_at = ? WHERE id = ?').run(
    isConnected ? 1 : 0,
    new Date().toISOString(),
    participantId
  );
}

export function kickParticipant(roomId: string, participantId: string): { displayName: string } {
  const db = getDb();
  const normalizedRoomId = roomId.toUpperCase();
  const target = db
    .prepare('SELECT * FROM participants WHERE id = ? AND room_id = ?')
    .get(participantId, normalizedRoomId) as unknown as ParticipantRow | undefined;

  if (!target) {
    throw new Error('対象の参加者が見つかりません。');
  }

  const previousTeamId = target.team_id;

  // 個人戦用の回答・拡大指定をクリーンアップ
  db.prepare(
    "DELETE FROM answers WHERE room_id = ? AND entry_type = 'PARTICIPANT' AND entry_id = ?"
  ).run(normalizedRoomId, participantId);
  db.prepare('UPDATE rooms SET focused_entry_id = NULL WHERE id = ? AND focused_entry_id = ?').run(
    normalizedRoomId,
    participantId
  );

  // 参加者削除（チーム回答の submitted_by_participant_id は ON DELETE SET NULL で履歴維持）
  db.prepare('DELETE FROM participants WHERE id = ?').run(participantId);

  // リーダーだった場合は同チームの別メンバーに自動引き継ぎ（残り0名なら NULL）
  if (previousTeamId) {
    reassignLeaderIfNeeded(normalizedRoomId, previousTeamId, participantId);
  }

  recalculateAndPersistRoomScores(normalizedRoomId);
  return { displayName: target.display_name };
}

// ============================================================================
// 問題 CRUD・並び替え（記述式 FREE_TEXT / 選択式 MULTIPLE_CHOICE / 制限時間）
// ============================================================================

function ensureRoomQuestionSetId(room: Room): string {
  if (room.questionSetId) return room.questionSetId;
  const db = getDb();
  const now = new Date().toISOString();
  const setId = generateUuid();
  db.prepare(
    'INSERT INTO question_sets (id, title, description, created_at, updated_at) VALUES (?, ?, ?, ?, ?)'
  ).run(setId, `${room.title} の問題セット`, `ルーム ${room.id} 用の問題セット`, now, now);
  db.prepare('UPDATE rooms SET question_set_id = ?, updated_at = ? WHERE id = ?').run(
    setId,
    now,
    room.id
  );
  return setId;
}

function validateAndNormalizeQuestionInput(input: QuestionInput): {
  type: QuestionType;
  prompt: string;
  imageUrl: string | null;
  choices: QuestionChoice[];
  correctAnswer: string;
  acceptedAnswers: string[];
  explanation: string;
  points: number;
  timeLimitSec: number;
} {
  const type: QuestionType =
    input.type === 'MULTIPLE_CHOICE'
      ? 'MULTIPLE_CHOICE'
      : input.type === 'NUMBER'
        ? 'NUMBER'
        : 'FREE_TEXT';

  const prompt = (input.prompt ?? '').trim();
  if (!prompt) {
    throw new Error('問題文を入力してください。');
  }

  let choices: QuestionChoice[] = [];
  let correctAnswer = (input.correctAnswer ?? '').trim();
  let acceptedAnswers: string[] = [];

  if (type === 'MULTIPLE_CHOICE') {
    const rawChoices = Array.isArray(input.choices) ? input.choices : [];
    const cleaned = rawChoices
      .map((c, idx) => ({
        id: (c.id || `choice_${idx + 1}`).trim(),
        label: CHOICE_LABELS[idx] ?? String(idx + 1),
        text: (c.text ?? '').trim(),
      }))
      .filter((c) => c.text.length > 0);

    if (cleaned.length < 2 || cleaned.length > 6) {
      throw new Error('選択式の選択肢は2〜6個入力してください。');
    }

    choices = cleaned;

    if (!choices.some((c) => c.id === correctAnswer)) {
      throw new Error('正解となる選択肢を選択してください。');
    }
  } else {
    if (!correctAnswer) {
      throw new Error('正解テキストを入力してください。');
    }
    const rawAccepted = Array.isArray(input.acceptedAnswers) ? input.acceptedAnswers : [];
    const seen = new Set<string>([normalizeAnswerText(correctAnswer)]);
    acceptedAnswers = [];
    for (const item of rawAccepted) {
      const trimmed = item.trim();
      const norm = normalizeAnswerText(trimmed);
      if (trimmed && norm && !seen.has(norm)) {
        seen.add(norm);
        acceptedAnswers.push(trimmed);
      }
    }
  }

  const points = Number.isFinite(input.points) && (input.points ?? 0) > 0 ? Math.round(input.points!) : 1;

  // 0 = 無制限、それ以外は 5〜600 秒
  let timeLimitSec = 30;
  if (typeof input.timeLimitSec === 'number' && Number.isFinite(input.timeLimitSec)) {
    const rounded = Math.round(input.timeLimitSec);
    if (rounded <= 0) {
      timeLimitSec = 0;
    } else {
      timeLimitSec = Math.min(600, Math.max(5, rounded));
    }
  }

  return {
    type,
    prompt,
    imageUrl: input.imageUrl?.trim() || null,
    choices,
    correctAnswer,
    acceptedAnswers,
    explanation: (input.explanation ?? '').trim(),
    points,
    timeLimitSec,
  };
}

export function listQuestionsBySetId(questionSetId: string): Question[] {
  const db = getDb();
  const rows = db
    .prepare('SELECT * FROM questions WHERE question_set_id = ? ORDER BY order_index ASC, created_at ASC')
    .all(questionSetId) as unknown as QuestionRow[];
  return rows.map(mapQuestion);
}

export function listRoomQuestions(roomId: string): Question[] {
  const room = getRoomById(roomId);
  if (!room || !room.questionSetId) return [];
  return listQuestionsBySetId(room.questionSetId);
}

export function getQuestionById(questionId: string): Question | null {
  const db = getDb();
  const row = db
    .prepare('SELECT * FROM questions WHERE id = ?')
    .get(questionId) as unknown as QuestionRow | undefined;
  return row ? mapQuestion(row) : null;
}

export function createQuestionInSet(setId: string, input: QuestionInput): Question {
  const db = getDb();
  const normalized = validateAndNormalizeQuestionInput(input);
  const maxRow = db
    .prepare('SELECT COALESCE(MAX(order_index), -1) as max_idx FROM questions WHERE question_set_id = ?')
    .get(setId) as unknown as { max_idx: number };

  const id = generateUuid();
  const orderIndex = maxRow.max_idx + 1;
  const now = new Date().toISOString();

  db.prepare(
    `INSERT INTO questions (
      id, question_set_id, order_index, type, prompt, image_url,
      choices_json, correct_answer, accepted_answers_json, explanation,
      points, time_limit_sec, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    setId,
    orderIndex,
    normalized.type,
    normalized.prompt,
    normalized.imageUrl,
    JSON.stringify(normalized.choices),
    normalized.correctAnswer,
    JSON.stringify(normalized.acceptedAnswers),
    normalized.explanation,
    normalized.points,
    normalized.timeLimitSec,
    now,
    now
  );

  return getQuestionById(id)!;
}

export function createRoomQuestion(roomId: string, input: QuestionInput): Question {
  const db = getDb();
  const room = getRoomById(roomId);
  if (!room) {
    throw new Error('ルームが見つかりません。');
  }

  const setId = ensureRoomQuestionSetId(room);
  const created = createQuestionInSet(setId, input);
  const now = new Date().toISOString();

  if (!room.currentQuestionId) {
    db.prepare(
      'UPDATE rooms SET current_question_id = ?, current_question_index = ?, updated_at = ? WHERE id = ?'
    ).run(created.id, created.orderIndex, now, room.id);
  }

  return created;
}

export function updateRoomQuestion(
  roomId: string,
  questionId: string,
  input: QuestionInput
): Question {
  const db = getDb();
  const room = getRoomById(roomId);
  if (!room || !room.questionSetId) {
    throw new Error('ルームが見つかりません。');
  }

  const existing = db
    .prepare('SELECT * FROM questions WHERE id = ? AND question_set_id = ?')
    .get(questionId, room.questionSetId) as unknown as QuestionRow | undefined;
  if (!existing) {
    throw new Error('指定された問題が見つかりません。');
  }

  const normalized = validateAndNormalizeQuestionInput(input);
  const now = new Date().toISOString();

  db.prepare(
    `UPDATE questions
     SET type = ?, prompt = ?, image_url = ?, choices_json = ?,
         correct_answer = ?, accepted_answers_json = ?, explanation = ?,
         points = ?, time_limit_sec = ?, updated_at = ?
     WHERE id = ?`
  ).run(
    normalized.type,
    normalized.prompt,
    normalized.imageUrl,
    JSON.stringify(normalized.choices),
    normalized.correctAnswer,
    JSON.stringify(normalized.acceptedAnswers),
    normalized.explanation,
    normalized.points,
    normalized.timeLimitSec,
    now,
    questionId
  );

  const updatedQuestion = getQuestionById(questionId)!;

  const unfinalizedAnswers = db
    .prepare('SELECT * FROM answers WHERE room_id = ? AND question_id = ? AND is_finalized = 0')
    .all(room.id, questionId) as unknown as AnswerRow[];

  for (const ans of unfinalizedAnswers) {
    const isCorrect = evaluateAnswerAutomatically(
      updatedQuestion,
      ans.answer_text,
      ans.selected_choice_id
    );
    db.prepare(
      'UPDATE answers SET is_correct = ?, awarded_points = ?, updated_at = ? WHERE id = ?'
    ).run(isCorrect ? 1 : 0, isCorrect ? updatedQuestion.points : 0, now, ans.id);
  }

  return updatedQuestion;
}

export function deleteRoomQuestion(roomId: string, questionId: string): void {
  const db = getDb();
  const room = getRoomById(roomId);
  if (!room || !room.questionSetId) {
    throw new Error('ルームが見つかりません。');
  }

  const existing = db
    .prepare('SELECT id FROM questions WHERE id = ? AND question_set_id = ?')
    .get(questionId, room.questionSetId) as unknown as { id: string } | undefined;
  if (!existing) {
    throw new Error('指定された問題が見つかりません。');
  }

  const now = new Date().toISOString();

  if (room.currentQuestionId === questionId) {
    db.prepare(
      `UPDATE rooms
       SET current_question_id = NULL, current_question_index = -1, focused_entry_id = NULL, updated_at = ?
       WHERE id = ?`
    ).run(now, room.id);
  }

  db.prepare('DELETE FROM questions WHERE id = ?').run(questionId);

  const remaining = listRoomQuestions(room.id);
  remaining.forEach((q, index) => {
    db.prepare('UPDATE questions SET order_index = ? WHERE id = ?').run(index, q.id);
  });

  if (room.currentQuestionId === questionId) {
    const nextQ = remaining[0] ?? null;
    const nextPhase: RoomPhase = nextQ ? (room.phase === 'QUESTION_ACTIVE' ? 'LOBBY' : room.phase) : 'LOBBY';
    db.prepare(
      `UPDATE rooms
       SET current_question_id = ?, current_question_index = ?, phase = ?, updated_at = ?
       WHERE id = ?`
    ).run(nextQ?.id ?? null, nextQ ? 0 : -1, nextPhase, now, room.id);
  } else if (room.currentQuestionId) {
    const newIndex = remaining.findIndex((q) => q.id === room.currentQuestionId);
    db.prepare('UPDATE rooms SET current_question_index = ?, updated_at = ? WHERE id = ?').run(
      newIndex,
      now,
      room.id
    );
  }

  recalculateAndPersistRoomScores(room.id);
}

export function reorderRoomQuestions(roomId: string, questionIds: string[]): Question[] {
  const db = getDb();
  const room = getRoomById(roomId);
  if (!room || !room.questionSetId) {
    throw new Error('ルームが見つかりません。');
  }

  const existing = listRoomQuestions(room.id);
  const existingIds = new Set(existing.map((q) => q.id));

  const validOrderedIds = questionIds.filter((id) => existingIds.has(id));
  for (const q of existing) {
    if (!validOrderedIds.includes(q.id)) {
      validOrderedIds.push(q.id);
    }
  }

  const now = new Date().toISOString();
  validOrderedIds.forEach((id, idx) => {
    db.prepare('UPDATE questions SET order_index = ?, updated_at = ? WHERE id = ?').run(idx, now, id);
  });

  if (room.currentQuestionId) {
    const idx = validOrderedIds.indexOf(room.currentQuestionId);
    db.prepare('UPDATE rooms SET current_question_index = ?, updated_at = ? WHERE id = ?').run(
      idx,
      now,
      room.id
    );
  }

  return listRoomQuestions(room.id);
}

export function selectRoomQuestion(
  roomId: string,
  questionId: string,
  startImmediately = false
): { room: Room; previousPhase: RoomPhase } {
  const db = getDb();
  const room = getRoomById(roomId);
  if (!room || !room.questionSetId) {
    throw new Error('ルームが見つかりません。');
  }

  const questions = listRoomQuestions(room.id);
  const targetIndex = questions.findIndex((q) => q.id === questionId);
  if (targetIndex === -1) {
    throw new Error('指定された問題がこのルームに見つかりません。');
  }
  const targetQuestion = questions[targetIndex];
  const now = new Date().toISOString();
  const nowMs = Date.now();
  const previousPhase = room.phase;

  if (startImmediately) {
    const endsAt =
      targetQuestion.timeLimitSec > 0 ? nowMs + targetQuestion.timeLimitSec * 1000 : null;
    db.prepare(
      `UPDATE rooms
       SET current_question_id = ?, current_question_index = ?,
           phase = 'QUESTION_ACTIVE',
           question_started_at = ?, question_ends_at = ?,
           reveal_mode = 'INDIVIDUAL',
           focused_entry_id = NULL, updated_at = ?
       WHERE id = ?`
    ).run(targetQuestion.id, targetIndex, nowMs, endsAt, now, room.id);
  } else {
    db.prepare(
      `UPDATE rooms
       SET current_question_id = ?, current_question_index = ?,
           focused_entry_id = NULL, updated_at = ?
       WHERE id = ?`
    ).run(targetQuestion.id, targetIndex, now, room.id);
  }

  return { room: getRoomById(room.id)!, previousPhase };
}

// ============================================================================
// ステートマシン遷移 & スコア永続化
// ============================================================================

function isTeamAllMembersMode(room: Room): boolean {
  return room.mode === 'TEAM' && room.settings.teamAnswerMode === 'ALL_MEMBERS';
}

export function recalculateAndPersistRoomScores(roomId: string): void {
  const db = getDb();
  const normalizedRoomId = roomId.toUpperCase();
  const room = getRoomById(normalizedRoomId);
  if (!room) return;

  const finalizedRows = db
    .prepare(
      'SELECT entry_type, entry_id, is_correct, awarded_points FROM answers WHERE room_id = ? AND is_finalized = 1'
    )
    .all(room.id) as unknown as Array<{
    entry_type: EntryType;
    entry_id: string;
    is_correct: number | null;
    awarded_points: number;
  }>;

  if (room.mode === 'TEAM') {
    const participants = db
      .prepare('SELECT id, team_id, score_adjustment FROM participants WHERE room_id = ?')
      .all(room.id) as unknown as Array<{
      id: string;
      team_id: string | null;
      score_adjustment: number;
    }>;
    const teamIdByParticipant = new Map<string, string>();
    for (const p of participants) {
      if (p.team_id) teamIdByParticipant.set(p.id, p.team_id);
    }

    const teamSummary = new Map<string, { correctCount: number; totalPoints: number }>();
    const participantSummary = new Map<string, { correctCount: number; totalPoints: number }>();

    for (const row of finalizedRows) {
      if (row.entry_type === 'PARTICIPANT') {
        const pCur = participantSummary.get(row.entry_id) ?? { correctCount: 0, totalPoints: 0 };
        if (row.is_correct === 1) pCur.correctCount += 1;
        pCur.totalPoints += row.awarded_points ?? 0;
        participantSummary.set(row.entry_id, pCur);
      }

      const targetTeamId =
        row.entry_type === 'TEAM' ? row.entry_id : teamIdByParticipant.get(row.entry_id);
      if (!targetTeamId) continue;

      const cur = teamSummary.get(targetTeamId) ?? { correctCount: 0, totalPoints: 0 };
      if (row.is_correct === 1) {
        cur.correctCount += 1;
      }
      cur.totalPoints += row.awarded_points ?? 0;
      teamSummary.set(targetTeamId, cur);
    }

    const teams = db
      .prepare('SELECT id, score_adjustment FROM teams WHERE room_id = ?')
      .all(room.id) as unknown as Array<{ id: string; score_adjustment: number }>;
    const updateTeam = db.prepare(
      'UPDATE teams SET correct_count = ?, total_score = ? WHERE id = ?'
    );
    for (const t of teams) {
      const s = teamSummary.get(t.id);
      updateTeam.run(s?.correctCount ?? 0, (s?.totalPoints ?? 0) + t.score_adjustment, t.id);
    }

    const updateParticipant = db.prepare(
      'UPDATE participants SET correct_count = ?, total_score = ? WHERE id = ?'
    );
    for (const p of participants) {
      const s = participantSummary.get(p.id);
      updateParticipant.run(s?.correctCount ?? 0, (s?.totalPoints ?? 0) + p.score_adjustment, p.id);
    }
  } else {
    const summary = new Map<string, { correctCount: number; totalPoints: number }>();
    for (const row of finalizedRows) {
      if (row.entry_type !== 'PARTICIPANT') continue;
      const cur = summary.get(row.entry_id) ?? { correctCount: 0, totalPoints: 0 };
      if (row.is_correct === 1) {
        cur.correctCount += 1;
      }
      cur.totalPoints += row.awarded_points ?? 0;
      summary.set(row.entry_id, cur);
    }

    const participants = db
      .prepare('SELECT id, score_adjustment FROM participants WHERE room_id = ?')
      .all(room.id) as unknown as Array<{ id: string; score_adjustment: number }>;
    const updateParticipant = db.prepare(
      'UPDATE participants SET correct_count = ?, total_score = ? WHERE id = ?'
    );
    for (const p of participants) {
      const s = summary.get(p.id);
      updateParticipant.run(s?.correctCount ?? 0, (s?.totalPoints ?? 0) + p.score_adjustment, p.id);
    }
  }
}

export function transitionRoomPhase(
  roomId: string,
  targetPhase: RoomPhase
): { previousPhase: RoomPhase; room: Room } {
  const db = getDb();
  const normalizedRoomId = roomId.toUpperCase();
  const current = getRoomById(normalizedRoomId);
  if (!current) {
    throw new Error('ルームが見つかりません。');
  }

  if (!canTransitionPhase(current.phase, targetPhase)) {
    throw new Error(`状態遷移 ${current.phase} -> ${targetPhase} は許可されていません。`);
  }

  const now = new Date().toISOString();
  const nowMs = Date.now();

  let currentQuestionId = current.currentQuestionId;
  let currentQuestionIndex = current.currentQuestionIndex;
  let startedAt = current.questionStartedAt;
  let endsAt = current.questionEndsAt;
  let focusedEntryId = current.focusedEntryId;
  let revealMode = current.revealMode;

  if (targetPhase === 'QUESTION_ACTIVE') {
    const questions = listRoomQuestions(current.id);
    if (!currentQuestionId) {
      if (questions.length === 0) {
        throw new Error('出題する問題がありません。先に問題を1問以上作成してください。');
      }
      currentQuestionId = questions[0].id;
      currentQuestionIndex = 0;
    } else {
      const idx = questions.findIndex((q) => q.id === currentQuestionId);
      currentQuestionIndex = idx >= 0 ? idx : 0;
    }
    const activeQuestion = questions.find((q) => q.id === currentQuestionId);
    const limitSec = activeQuestion ? activeQuestion.timeLimitSec : current.settings.defaultTimeLimitSec;
    startedAt = nowMs;
    endsAt = limitSec > 0 ? nowMs + limitSec * 1000 : null;
    focusedEntryId = null;
    revealMode = 'INDIVIDUAL';
  } else if (targetPhase === 'LOBBY') {
    startedAt = null;
    endsAt = null;
    focusedEntryId = null;
  } else if (targetPhase === 'ANSWER_CLOSED') {
    endsAt = null;
    if (currentQuestionId) {
      const q = getQuestionById(currentQuestionId);
      if (q) {
        const ungraded = db
          .prepare('SELECT * FROM answers WHERE room_id = ? AND question_id = ? AND is_correct IS NULL')
          .all(current.id, currentQuestionId) as unknown as AnswerRow[];
        for (const row of ungraded) {
          const ok = evaluateAnswerAutomatically(q, row.answer_text, row.selected_choice_id);
          db.prepare(
            'UPDATE answers SET is_correct = ?, awarded_points = ?, updated_at = ? WHERE id = ?'
          ).run(ok ? 1 : 0, ok ? q.points : 0, now, row.id);
        }
      }
    }
  } else if (targetPhase === 'ANSWER_REVEAL') {
    // 伏せ状態を維持したままオープンステージへ入る（ホストが一斉オープンまたは個別めくりを実行）
    endsAt = null;
  } else if (targetPhase === 'CORRECT_REVEAL') {
    endsAt = null;
    revealMode = 'ALL';
    if (currentQuestionId) {
      const q = getQuestionById(currentQuestionId);
      if (q) {
        const ungraded = db
          .prepare('SELECT * FROM answers WHERE room_id = ? AND question_id = ? AND is_correct IS NULL')
          .all(current.id, currentQuestionId) as unknown as AnswerRow[];
        for (const row of ungraded) {
          const ok = evaluateAnswerAutomatically(q, row.answer_text, row.selected_choice_id);
          db.prepare(
            'UPDATE answers SET is_correct = ?, awarded_points = ?, updated_at = ? WHERE id = ?'
          ).run(ok ? 1 : 0, ok ? q.points : 0, now, row.id);
        }
      }
      db.prepare(
        'UPDATE answers SET is_revealed = 1, is_finalized = 1, updated_at = ? WHERE room_id = ? AND question_id = ?'
      ).run(now, current.id, currentQuestionId);
    }
  } else if (targetPhase === 'SCOREBOARD' || targetPhase === 'PODIUM') {
    endsAt = null;
    focusedEntryId = null;
  }

  db.prepare(
    `UPDATE rooms
     SET phase = ?, current_question_id = ?, current_question_index = ?,
         question_started_at = ?, question_ends_at = ?, reveal_mode = ?,
         focused_entry_id = ?, updated_at = ?
     WHERE id = ?`
  ).run(
    targetPhase,
    currentQuestionId,
    currentQuestionIndex,
    startedAt,
    endsAt,
    revealMode,
    focusedEntryId,
    now,
    normalizedRoomId
  );

  if (targetPhase === 'CORRECT_REVEAL' || targetPhase === 'SCOREBOARD' || targetPhase === 'PODIUM') {
    recalculateAndPersistRoomScores(normalizedRoomId);
  }

  const updated = getRoomById(normalizedRoomId)!;
  return { previousPhase: current.phase, room: updated };
}

// ============================================================================
// 回答保存・自動締切判定・一斉オープン／個別めくり・手動正誤・拡大表示
// ============================================================================

export function submitAnswer(params: {
  roomId: string;
  questionId: string;
  participant: Participant;
  answerText: string;
  selectedChoiceId?: string | null;
}): Answer {
  const db = getDb();
  const room = getRoomById(params.roomId);
  if (!room) {
    throw new Error('ルームが見つかりません。');
  }
  if (room.phase !== 'QUESTION_ACTIVE') {
    throw new Error('現在は回答受付中ではありません。');
  }
  if (room.questionEndsAt && Date.now() > room.questionEndsAt + 500) {
    throw new Error('制限時間が終了したため回答を受け付けられません。');
  }
  if (!room.currentQuestionId || room.currentQuestionId !== params.questionId) {
    throw new Error('現在出題中の問題と一致しません。');
  }

  const question = getQuestionById(params.questionId);
  if (!question) {
    throw new Error('問題データが見つかりません。');
  }

  const allMembersMode = isTeamAllMembersMode(room);
  let entryType: EntryType = 'PARTICIPANT';
  let entryId: string = params.participant.id;

  if (room.mode === 'TEAM') {
    if (!params.participant.teamId) {
      throw new Error('チームに所属していないため回答できません。');
    }
    const team = db
      .prepare('SELECT * FROM teams WHERE id = ? AND room_id = ?')
      .get(params.participant.teamId, room.id) as unknown as TeamRow | undefined;
    if (!team) {
      throw new Error('所属チームが見つかりません。');
    }

    if (allMembersMode) {
      // 全員回答・チーム合算モード：各自が自分のIDで回答を提出し、集計時にチームへ合算
      entryType = 'PARTICIPANT';
      entryId = params.participant.id;
    } else {
      // リーダー代表回答モード：チームリーダーのみ1つの回答を提出
      if (team.leader_participant_id !== params.participant.id) {
        throw new Error('閲覧専用モードです。回答できるのはチームリーダーのみです。');
      }
      entryType = 'TEAM';
      entryId = team.id;
    }
  }

  let finalAnswerText = params.answerText.trim();
  const selectedChoiceId = params.selectedChoiceId ?? null;

  if (question.type === 'MULTIPLE_CHOICE') {
    const choice = question.choices.find((c) => c.id === selectedChoiceId);
    if (!choice) {
      throw new Error('有効な選択肢を選んでください。');
    }
    finalAnswerText = choice.text;
  } else if (!finalAnswerText) {
    throw new Error('回答を入力してください。');
  }

  const isCorrect = evaluateAnswerAutomatically(question, finalAnswerText, selectedChoiceId);
  const awardedPoints = isCorrect ? question.points : 0;
  const now = new Date().toISOString();
  const responseTimeMs = room.questionStartedAt ? Math.max(0, Date.now() - room.questionStartedAt) : null;

  const existing = db
    .prepare('SELECT id FROM answers WHERE room_id = ? AND question_id = ? AND entry_id = ?')
    .get(room.id, params.questionId, entryId) as unknown as { id: string } | undefined;

  if (existing) {
    if (!room.settings.allowAnswerEditBeforeClose) {
      throw new Error('このルームでは回答の再送信は禁止されています。');
    }
    db.prepare(
      `UPDATE answers
       SET submitted_by_participant_id = ?, answer_text = ?, selected_choice_id = ?,
           auto_is_correct = ?, is_correct = ?, awarded_points = ?, response_time_ms = ?, updated_at = ?
       WHERE id = ?`
    ).run(
      params.participant.id,
      finalAnswerText,
      selectedChoiceId,
      isCorrect ? 1 : 0,
      isCorrect ? 1 : 0,
      awardedPoints,
      responseTimeMs,
      now,
      existing.id
    );

    const updated = db
      .prepare('SELECT * FROM answers WHERE id = ?')
      .get(existing.id) as unknown as AnswerRow;
    return mapAnswer(updated);
  }

  const answerId = generateUuid();
  db.prepare(
    `INSERT INTO answers (
      id, room_id, question_id, entry_type, entry_id, submitted_by_participant_id,
      answer_text, selected_choice_id, is_revealed, auto_is_correct, is_correct,
      is_finalized, awarded_points, response_time_ms, submitted_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, 0, ?, ?, ?, ?)`
  ).run(
    answerId,
    room.id,
    params.questionId,
    entryType,
    entryId,
    params.participant.id,
    finalAnswerText,
    selectedChoiceId,
    isCorrect ? 1 : 0,
    isCorrect ? 1 : 0,
    awardedPoints,
    responseTimeMs,
    now,
    now
  );

  const created = db
    .prepare('SELECT * FROM answers WHERE id = ?')
    .get(answerId) as unknown as AnswerRow;
  return mapAnswer(created);
}

/**
 * 「全員（全チーム）が回答を送信したら自動で締め切る」判定
 */
export function shouldAutoCloseAfterAnswer(roomId: string, questionId: string): boolean {
  const db = getDb();
  const room = getRoomById(roomId);
  if (!room || room.phase !== 'QUESTION_ACTIVE' || !room.settings.autoCloseWhenAllAnswered) {
    return false;
  }

  let requiredEntryIds: string[];
  if (room.mode === 'TEAM' && isTeamAllMembersMode(room)) {
    const teamMembers = db
      .prepare('SELECT id FROM participants WHERE room_id = ? AND team_id IS NOT NULL')
      .all(room.id) as unknown as Array<{ id: string }>;
    requiredEntryIds = teamMembers.map((p) => p.id);
  } else if (room.mode === 'TEAM') {
    const activeTeams = db
      .prepare(
        `SELECT DISTINCT t.id FROM teams t
         INNER JOIN participants p ON p.team_id = t.id
         WHERE t.room_id = ?`
      )
      .all(room.id) as unknown as Array<{ id: string }>;
    requiredEntryIds = activeTeams.map((t) => t.id);
  } else {
    const participants = db
      .prepare('SELECT id FROM participants WHERE room_id = ?')
      .all(room.id) as unknown as Array<{ id: string }>;
    requiredEntryIds = participants.map((p) => p.id);
  }

  if (requiredEntryIds.length === 0) return false;

  const submittedRows = db
    .prepare(
      "SELECT entry_id FROM answers WHERE room_id = ? AND question_id = ? AND (answer_text != '' OR selected_choice_id IS NOT NULL)"
    )
    .all(room.id, questionId) as unknown as Array<{ entry_id: string }>;
  const submittedSet = new Set(submittedRows.map((r) => r.entry_id));

  return requiredEntryIds.every((id) => submittedSet.has(id));
}

export function revealAllAnswers(roomId: string, questionId: string): number {
  const db = getDb();
  const normalizedRoomId = roomId.toUpperCase();
  const now = new Date().toISOString();

  const result = db
    .prepare('UPDATE answers SET is_revealed = 1, updated_at = ? WHERE room_id = ? AND question_id = ?')
    .run(now, normalizedRoomId, questionId);

  db.prepare("UPDATE rooms SET reveal_mode = 'ALL', updated_at = ? WHERE id = ?").run(
    now,
    normalizedRoomId
  );

  return Number(result.changes ?? 0);
}

export function toggleRevealAnswer(
  roomId: string,
  questionId: string,
  entryId: string,
  isRevealed: boolean
): void {
  const db = getDb();
  const normalizedRoomId = roomId.toUpperCase();
  const now = new Date().toISOString();

  db.prepare(
    'UPDATE answers SET is_revealed = ?, updated_at = ? WHERE room_id = ? AND question_id = ? AND entry_id = ?'
  ).run(isRevealed ? 1 : 0, now, normalizedRoomId, questionId, entryId);
}

export function toggleAnswerCorrect(params: {
  roomId: string;
  questionId: string;
  entryId: string;
  isCorrect: boolean;
}): Answer {
  const db = getDb();
  const room = getRoomById(params.roomId);
  if (!room) {
    throw new Error('ルームが見つかりません。');
  }
  const question = getQuestionById(params.questionId);
  if (!question) {
    throw new Error('対象の問題が見つかりません。');
  }

  const now = new Date().toISOString();
  const awardedPoints = params.isCorrect ? question.points : 0;
  const shouldFinalize =
    room.phase === 'CORRECT_REVEAL' || room.phase === 'SCOREBOARD' || room.phase === 'PODIUM';

  const existing = db
    .prepare('SELECT * FROM answers WHERE room_id = ? AND question_id = ? AND entry_id = ?')
    .get(room.id, question.id, params.entryId) as unknown as AnswerRow | undefined;

  let answerRow: AnswerRow;

  if (existing) {
    const nextFinalized = existing.is_finalized === 1 || shouldFinalize ? 1 : 0;
    db.prepare(
      `UPDATE answers
       SET is_correct = ?, awarded_points = ?, is_finalized = ?, updated_at = ?
       WHERE id = ?`
    ).run(params.isCorrect ? 1 : 0, awardedPoints, nextFinalized, now, existing.id);

    answerRow = db
      .prepare('SELECT * FROM answers WHERE id = ?')
      .get(existing.id) as unknown as AnswerRow;
  } else {
    const answerId = generateUuid();
    const entryType: EntryType =
      room.mode === 'TEAM' && !isTeamAllMembersMode(room) ? 'TEAM' : 'PARTICIPANT';
    db.prepare(
      `INSERT INTO answers (
        id, room_id, question_id, entry_type, entry_id, submitted_by_participant_id,
        answer_text, selected_choice_id, is_revealed, is_correct, is_finalized,
        awarded_points, response_time_ms, submitted_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, NULL, '', NULL, 1, ?, ?, ?, NULL, ?, ?)`
    ).run(
      answerId,
      room.id,
      question.id,
      entryType,
      params.entryId,
      params.isCorrect ? 1 : 0,
      shouldFinalize ? 1 : 0,
      awardedPoints,
      now,
      now
    );

    answerRow = db
      .prepare('SELECT * FROM answers WHERE id = ?')
      .get(answerId) as unknown as AnswerRow;
  }

  if (answerRow.is_finalized === 1) {
    recalculateAndPersistRoomScores(room.id);
  }

  return mapAnswer(answerRow);
}

export function setFocusedEntry(roomId: string, entryId: string | null): string | null {
  const db = getDb();
  const normalizedRoomId = roomId.toUpperCase();
  const room = getRoomById(normalizedRoomId);
  if (!room) {
    throw new Error('ルームが見つかりません。');
  }

  const now = new Date().toISOString();

  // ANSWER_REVEAL 中に拡大表示された回答は自動的にめくり（公開）状態にする
  if (entryId && room.currentQuestionId && room.phase === 'ANSWER_REVEAL') {
    db.prepare(
      'UPDATE answers SET is_revealed = 1, updated_at = ? WHERE room_id = ? AND question_id = ? AND entry_id = ?'
    ).run(now, normalizedRoomId, room.currentQuestionId, entryId);
  }

  db.prepare('UPDATE rooms SET focused_entry_id = ?, updated_at = ? WHERE id = ?').run(
    entryId,
    now,
    normalizedRoomId
  );

  return entryId;
}

// ============================================================================
// スコアボード・スナップショット構築（ロール別サニタイズ対応）
// ============================================================================

export function computeScoreboard(
  room: Room,
  participants: Participant[],
  teams: Team[]
): ScoreboardEntry[] {
  const db = getDb();
  const answerRows = db
    .prepare('SELECT * FROM answers WHERE room_id = ? AND is_finalized = 1')
    .all(room.id) as unknown as AnswerRow[];

  const teamIdByParticipant = new Map<string, string>();
  for (const p of participants) {
    if (p.teamId) teamIdByParticipant.set(p.id, p.teamId);
  }

  const aggregates = new Map<
    string,
    { totalPoints: number; correctCount: number; answeredCount: number; totalResponseTimeMs: number }
  >();

  for (const row of answerRows) {
    let targetId: string | undefined;
    if (room.mode === 'TEAM') {
      targetId = row.entry_type === 'TEAM' ? row.entry_id : teamIdByParticipant.get(row.entry_id);
    } else if (row.entry_type === 'PARTICIPANT') {
      targetId = row.entry_id;
    }
    if (!targetId) continue;

    const current = aggregates.get(targetId) ?? {
      totalPoints: 0,
      correctCount: 0,
      answeredCount: 0,
      totalResponseTimeMs: 0,
    };
    current.answeredCount += 1;
    if (row.is_correct === 1) {
      current.correctCount += 1;
    }
    current.totalPoints += row.awarded_points;
    current.totalResponseTimeMs += row.response_time_ms ?? 0;
    aggregates.set(targetId, current);
  }

  const entries: ScoreboardEntry[] =
    room.mode === 'TEAM'
      ? teams.map((team) => {
          const agg = aggregates.get(team.id);
          const memberCount = participants.filter((p) => p.teamId === team.id).length;
          return {
            rank: 1,
            entryType: 'TEAM',
            entryId: team.id,
            displayName: team.name,
            color: team.color,
            totalPoints: (agg?.totalPoints ?? 0) + team.scoreAdjustment,
            correctCount: agg?.correctCount ?? 0,
            answeredCount: agg?.answeredCount ?? 0,
            totalResponseTimeMs: agg?.totalResponseTimeMs ?? 0,
            memberCount,
          };
        })
      : participants.map((participant) => {
          const agg = aggregates.get(participant.id);
          return {
            rank: 1,
            entryType: 'PARTICIPANT',
            entryId: participant.id,
            displayName: participant.displayName,
            color: participant.avatarColor,
            totalPoints: (agg?.totalPoints ?? 0) + participant.scoreAdjustment,
            correctCount: agg?.correctCount ?? 0,
            answeredCount: agg?.answeredCount ?? 0,
            totalResponseTimeMs: agg?.totalResponseTimeMs ?? 0,
          };
        });

  entries.sort((a, b) => {
    if (b.correctCount !== a.correctCount) return b.correctCount - a.correctCount;
    if (b.totalPoints !== a.totalPoints) return b.totalPoints - a.totalPoints;
    return a.totalResponseTimeMs - b.totalResponseTimeMs;
  });

  entries.forEach((entry, index) => {
    if (index === 0) {
      entry.rank = 1;
    } else {
      const prev = entries[index - 1];
      entry.rank =
        entry.correctCount === prev.correctCount && entry.totalPoints === prev.totalPoints
          ? prev.rank
          : index + 1;
    }
  });

  return entries;
}

/**
 * チーム戦（全員回答・合算モード）向けの個人ランキングを集計する（途中＆最終対応）
 */
export function computeIndividualScoreboard(
  room: Room,
  participants: Participant[],
  teams: Team[]
): ScoreboardEntry[] {
  const db = getDb();
  const answerRows = db
    .prepare(
      "SELECT * FROM answers WHERE room_id = ? AND is_finalized = 1 AND entry_type = 'PARTICIPANT'"
    )
    .all(room.id) as unknown as AnswerRow[];

  const teamById = new Map<string, Team>(teams.map((t) => [t.id, t]));
  const aggregates = new Map<
    string,
    { totalPoints: number; correctCount: number; answeredCount: number; totalResponseTimeMs: number }
  >();

  for (const row of answerRows) {
    const current = aggregates.get(row.entry_id) ?? {
      totalPoints: 0,
      correctCount: 0,
      answeredCount: 0,
      totalResponseTimeMs: 0,
    };
    current.answeredCount += 1;
    if (row.is_correct === 1) {
      current.correctCount += 1;
    }
    current.totalPoints += row.awarded_points;
    current.totalResponseTimeMs += row.response_time_ms ?? 0;
    aggregates.set(row.entry_id, current);
  }

  const entries: ScoreboardEntry[] = participants.map((participant) => {
    const agg = aggregates.get(participant.id);
    const team = participant.teamId ? (teamById.get(participant.teamId) ?? null) : null;
    return {
      rank: 1,
      entryType: 'PARTICIPANT',
      entryId: participant.id,
      displayName: participant.displayName,
      color: team?.color ?? participant.avatarColor,
      totalPoints: (agg?.totalPoints ?? 0) + participant.scoreAdjustment,
      correctCount: agg?.correctCount ?? 0,
      answeredCount: agg?.answeredCount ?? 0,
      totalResponseTimeMs: agg?.totalResponseTimeMs ?? 0,
      teamName: team?.name ?? null,
      teamColor: team?.color ?? null,
    };
  });

  entries.sort((a, b) => {
    if (b.correctCount !== a.correctCount) return b.correctCount - a.correctCount;
    if (b.totalPoints !== a.totalPoints) return b.totalPoints - a.totalPoints;
    return a.totalResponseTimeMs - b.totalResponseTimeMs;
  });

  entries.forEach((entry, index) => {
    if (index === 0) {
      entry.rank = 1;
    } else {
      const prev = entries[index - 1];
      entry.rank =
        entry.correctCount === prev.correctCount && entry.totalPoints === prev.totalPoints
          ? prev.rank
          : index + 1;
    }
  });

  return entries;
}

export function buildRoomSnapshot(
  roomId: string,
  role: ClientRole,
  participant?: Participant | null
): RoomSnapshot | null {
  const batch = buildRoomSnapshotsBatch(roomId);
  if (!batch) return null;
  if (role === 'HOST') return batch.hostSnapshot;
  if (role === 'MONITOR') return batch.monitorSnapshot;
  return batch.buildPlayerSnapshot(participant ?? null);
}

/**
 * 20〜30名同時接続向け最適化：
 * 1回のブロードキャストにつきDBクエリを1回だけ実行し、
 * HOST / MONITOR / 各PLAYER のスナップショットをメモリ上で高速合成する。
 */
export function buildRoomSnapshotsBatch(roomId: string): {
  hostSnapshot: RoomSnapshot;
  monitorSnapshot: RoomSnapshot;
  participantsBySessionToken: Map<string, Participant>;
  buildPlayerSnapshot: (participant: Participant | null) => RoomSnapshot;
} | null {
  const db = getDb();
  const room = getRoomById(roomId);
  if (!room) return null;

  const participantRows = db
    .prepare('SELECT * FROM participants WHERE room_id = ? ORDER BY joined_at ASC')
    .all(room.id) as unknown as ParticipantRow[];
  const participants = participantRows.map(mapParticipant);
  const participantsBySessionToken = new Map<string, Participant>();
  participantRows.forEach((row, idx) => {
    participantsBySessionToken.set(row.session_token, participants[idx]);
  });

  const teamRows = db
    .prepare('SELECT * FROM teams WHERE room_id = ? ORDER BY created_at ASC')
    .all(room.id) as unknown as TeamRow[];
  const teams = teamRows.map(mapTeam);

  const participantById = new Map<string, Participant>(participants.map((p) => [p.id, p]));

  const allQuestions = listRoomQuestions(room.id);
  const totalQuestions = allQuestions.length;
  const fullCurrentQuestion = room.currentQuestionId
    ? (allQuestions.find((q) => q.id === room.currentQuestionId) ?? null)
    : null;

  const revealCorrectPublic =
    room.phase === 'CORRECT_REVEAL' || room.phase === 'SCOREBOARD' || room.phase === 'PODIUM';
  const publicCurrentQuestion = fullCurrentQuestion
    ? toPublicQuestion(fullCurrentQuestion, revealCorrectPublic)
    : null;

  const currentAnswerRows = room.currentQuestionId
    ? (db
        .prepare('SELECT * FROM answers WHERE room_id = ? AND question_id = ?')
        .all(room.id, room.currentQuestionId) as unknown as AnswerRow[])
    : [];
  const answerByEntry = new Map<string, Answer>(
    currentAnswerRows.map((row) => [row.entry_id, mapAnswer(row)])
  );

  const canRevealAnswersOnMonitor =
    room.phase === 'ANSWER_REVEAL' ||
    room.phase === 'CORRECT_REVEAL' ||
    room.phase === 'SCOREBOARD' ||
    room.phase === 'PODIUM';

  const canRevealJudgementOnMonitor =
    room.phase === 'CORRECT_REVEAL' || room.phase === 'SCOREBOARD' || room.phase === 'PODIUM';

  const teamById = new Map<string, Team>(teams.map((t) => [t.id, t]));
  const teamOrderById = new Map<string, number>(teams.map((t, idx) => [t.id, idx]));
  const allMembersMode = isTeamAllMembersMode(room);

  const baseEntries =
    room.mode === 'TEAM' && !allMembersMode
      ? teams.map((t) => {
          const members = participants.filter((p) => p.teamId === t.id);
          const leader = t.leaderParticipantId ? participantById.get(t.leaderParticipantId) : null;
          return {
            entryType: 'TEAM' as const,
            entryId: t.id,
            displayName: t.name,
            color: t.color,
            isConnected: members.some((m) => m.isConnected),
            teamId: t.id,
            teamName: t.name,
            teamColor: t.color,
            leaderName: leader?.displayName ?? null,
            memberCount: members.length,
          };
        })
      : (allMembersMode
          ? [...participants].sort((a, b) => {
              const oa = a.teamId ? (teamOrderById.get(a.teamId) ?? 999) : 999;
              const ob = b.teamId ? (teamOrderById.get(b.teamId) ?? 999) : 999;
              if (oa !== ob) return oa - ob;
              return a.joinedAt.localeCompare(b.joinedAt);
            })
          : participants
        ).map((p) => {
          const team = p.teamId ? teamById.get(p.teamId) ?? null : null;
          return {
            entryType: 'PARTICIPANT' as const,
            entryId: p.id,
            displayName: p.displayName,
            color: allMembersMode && team ? team.color : p.avatarColor,
            isConnected: p.isConnected,
            teamId: team?.id ?? null,
            teamName: team?.name ?? null,
            teamColor: team?.color ?? null,
            leaderName: null,
            memberCount: undefined,
          };
        });

  const buildAnswersForRole = (isHost: boolean): AnswerSummaryForMonitor[] =>
    baseEntries.map((entry) => {
      const ans = answerByEntry.get(entry.entryId);
      const hasAnswerContent = Boolean(ans && (ans.answerText.length > 0 || ans.selectedChoiceId));
      const shouldShowText = isHost || (canRevealAnswersOnMonitor && Boolean(ans?.isRevealed));

      const matchedChoice =
        ans?.selectedChoiceId && fullCurrentQuestion
          ? fullCurrentQuestion.choices.find((c) => c.id === ans.selectedChoiceId)
          : null;

      return {
        entryType: entry.entryType,
        entryId: entry.entryId,
        displayName: entry.displayName,
        color: entry.color,
        isConnected: entry.isConnected,
        hasSubmitted: hasAnswerContent,
        isRevealed: Boolean(ans?.isRevealed),
        answerText: ans && shouldShowText ? ans.answerText : null,
        selectedChoiceId: ans && shouldShowText ? ans.selectedChoiceId : null,
        selectedChoiceLabel: matchedChoice && shouldShowText ? matchedChoice.label : null,
        isCorrect: isHost || canRevealJudgementOnMonitor ? (ans?.isCorrect ?? null) : null,
        awardedPoints: ans?.awardedPoints ?? 0,
        responseTimeMs: ans?.responseTimeMs ?? null,
        submittedAt: ans?.submittedAt ?? null,
        teamId: entry.teamId,
        teamName: entry.teamName,
        teamColor: entry.teamColor,
        leaderName: entry.leaderName,
        memberCount: entry.memberCount,
      };
    });

  const hostAnswers = buildAnswersForRole(true);
  const publicAnswers = buildAnswersForRole(false);

  const hostFocused = room.focusedEntryId
    ? (hostAnswers.find((a) => a.entryId === room.focusedEntryId) ?? null)
    : null;
  const publicFocusedCandidate = room.focusedEntryId
    ? (publicAnswers.find((a) => a.entryId === room.focusedEntryId) ?? null)
    : null;
  const publicFocused =
    publicFocusedCandidate && canRevealAnswersOnMonitor && publicFocusedCandidate.isRevealed
      ? publicFocusedCandidate
      : null;

  const scoreboard = computeScoreboard(room, participants, teams);
  const individualScoreboard = allMembersMode
    ? computeIndividualScoreboard(room, participants, teams)
    : undefined;
  const urls = buildRoomNetworkUrls(room.id);
  const serverTime = Date.now();

  const networkUrls = {
    baseUrl: urls.baseUrl,
    playUrl: urls.playUrl,
    monitorUrl: urls.monitorUrl,
  };

  const hostSnapshot: RoomSnapshot = {
    room,
    serverTime,
    networkUrls,
    participants,
    teams,
    currentQuestion: fullCurrentQuestion,
    totalQuestions,
    questions: allQuestions,
    answers: hostAnswers,
    focusedAnswer: hostFocused,
    scoreboard,
    ...(individualScoreboard ? { individualScoreboard } : {}),
  };

  const monitorSnapshot: RoomSnapshot = {
    room,
    serverTime,
    networkUrls,
    participants,
    teams,
    currentQuestion: publicCurrentQuestion,
    totalQuestions,
    answers: publicAnswers,
    focusedAnswer: publicFocused,
    scoreboard,
    ...(individualScoreboard ? { individualScoreboard } : {}),
  };

  const buildPlayerSnapshot = (participant: Participant | null): RoomSnapshot => {
    const canViewRanking = room.settings.allowPlayersViewRanking;
    const baseForPlayer: RoomSnapshot = canViewRanking
      ? monitorSnapshot
      : {
          ...monitorSnapshot,
          scoreboard: [],
          individualScoreboard: undefined,
        };

    if (!participant) return baseForPlayer;

    const team = participant.teamId ? teams.find((t) => t.id === participant.teamId) ?? null : null;
    const teamLeader =
      team?.leaderParticipantId ? participantById.get(team.leaderParticipantId) ?? null : null;
    const entryType: EntryType = room.mode === 'TEAM' ? 'TEAM' : 'PARTICIPANT';
    const entryId = room.mode === 'TEAM' ? (team?.id ?? '') : participant.id;
    const answerLookupId = allMembersMode ? participant.id : entryId;
    const rawMyAnswer = answerLookupId ? (answerByEntry.get(answerLookupId) ?? null) : null;

    const sanitizedMyAnswer = rawMyAnswer
      ? {
          ...rawMyAnswer,
          isCorrect: canRevealJudgementOnMonitor ? rawMyAnswer.isCorrect : null,
        }
      : null;

    return {
      ...baseForPlayer,
      self: {
        participant,
        team,
        entryId,
        entryType,
        isTeamLeader: room.mode === 'TEAM' ? team?.leaderParticipantId === participant.id : true,
        teamLeaderName: teamLeader?.displayName ?? null,
        myAnswer: sanitizedMyAnswer,
      },
    };
  };

  return {
    hostSnapshot,
    monitorSnapshot,
    participantsBySessionToken,
    buildPlayerSnapshot,
  };
}

// ============================================================================
// 大会結果 CSV エクスポート（最終スコア一覧 / 全回答ログ、UTF-8 BOM付き）
// ============================================================================

export function exportRoomScoresCsv(roomId: string): string {
  const db = getDb();
  const room = getRoomById(roomId);
  if (!room) {
    throw new Error('ルームが見つかりません。');
  }

  const participants = (
    db
      .prepare('SELECT * FROM participants WHERE room_id = ? ORDER BY joined_at ASC')
      .all(room.id) as unknown as ParticipantRow[]
  ).map(mapParticipant);
  const teams = (
    db
      .prepare('SELECT * FROM teams WHERE room_id = ? ORDER BY created_at ASC')
      .all(room.id) as unknown as TeamRow[]
  ).map(mapTeam);

  const scoreboard = computeScoreboard(room, participants, teams);

  const headers = ['順位', '名前', 'チームメンバー', '累計正解数', '回答数'] as const;
  const rows = scoreboard.map((entry) => {
    const memberNames =
      entry.entryType === 'TEAM'
        ? participants
            .filter((p) => p.teamId === entry.entryId)
            .map((p) => p.displayName)
            .join('・') || '（メンバーなし）'
        : '-';

    return [
      `${entry.rank}位`,
      entry.displayName,
      memberNames,
      entry.correctCount,
      entry.answeredCount,
    ];
  });

  return toCsvString(headers, rows);
}

export function exportRoomIndividualScoresCsv(roomId: string): string {
  const db = getDb();
  const room = getRoomById(roomId);
  if (!room) {
    throw new Error('ルームが見つかりません。');
  }

  const participants = (
    db
      .prepare('SELECT * FROM participants WHERE room_id = ? ORDER BY joined_at ASC')
      .all(room.id) as unknown as ParticipantRow[]
  ).map(mapParticipant);
  const teams = (
    db
      .prepare('SELECT * FROM teams WHERE room_id = ? ORDER BY created_at ASC')
      .all(room.id) as unknown as TeamRow[]
  ).map(mapTeam);

  const individual = computeIndividualScoreboard(room, participants, teams);
  const headers = ['順位', '名前', '所属チーム', '累計正解数', '回答数'] as const;
  const rows = individual.map((entry) => [
    `${entry.rank}位`,
    entry.displayName,
    entry.teamName ?? '未所属',
    entry.correctCount,
    entry.answeredCount,
  ]);

  return toCsvString(headers, rows);
}

export function exportRoomAnswersCsv(roomId: string): string {
  const db = getDb();
  const room = getRoomById(roomId);
  if (!room) {
    throw new Error('ルームが見つかりません。');
  }

  const questions = listRoomQuestions(room.id);
  const questionById = new Map<string, { index: number; question: Question }>(
    questions.map((q, idx) => [q.id, { index: idx + 1, question: q }])
  );

  const participants = (
    db
      .prepare('SELECT * FROM participants WHERE room_id = ?')
      .all(room.id) as unknown as ParticipantRow[]
  ).map(mapParticipant);
  const participantById = new Map<string, Participant>(participants.map((p) => [p.id, p]));

  const teams = (
    db.prepare('SELECT * FROM teams WHERE room_id = ?').all(room.id) as unknown as TeamRow[]
  ).map(mapTeam);
  const teamById = new Map<string, Team>(teams.map((t) => [t.id, t]));

  const answerRows = db
    .prepare('SELECT * FROM answers WHERE room_id = ? ORDER BY submitted_at ASC')
    .all(room.id) as unknown as AnswerRow[];

  const formatMark = (val: number | null) => {
    if (val === 1) return '○';
    if (val === 0) return '×';
    return '未判定';
  };

  const headers = [
    '問題番号',
    '問題文',
    '正解',
    '回答者/チーム名',
    '提出した回答内容',
    '自動判定結果',
    '最終判定結果',
    '回答日時',
  ] as const;

  const sortedRows = answerRows
    .map((row) => {
      const qInfo = questionById.get(row.question_id);
      const q = qInfo?.question;
      let correctLabel = q?.correctAnswer ?? '';
      if (q && q.type === 'MULTIPLE_CHOICE') {
        const matched = q.choices.find((c) => c.id === q.correctAnswer);
        if (matched) correctLabel = `${matched.label}. ${matched.text}`;
      }

      let entryName: string;
      if (row.entry_type === 'TEAM') {
        entryName = teamById.get(row.entry_id)?.name ?? row.entry_id;
      } else {
        const p = participantById.get(row.entry_id);
        const t = p?.teamId ? teamById.get(p.teamId) : null;
        entryName =
          room.mode === 'TEAM' && t
            ? `${t.name}（${p?.displayName ?? row.entry_id}）`
            : (p?.displayName ?? row.entry_id);
      }

      let submittedDisplay = row.answer_text;
      if (q && q.type === 'MULTIPLE_CHOICE' && row.selected_choice_id) {
        const matched = q.choices.find((c) => c.id === row.selected_choice_id);
        if (matched) submittedDisplay = `${matched.label}. ${matched.text}`;
      }

      return {
        sortOrder: qInfo?.index ?? 9999,
        submittedAt: row.submitted_at,
        cells: [
          qInfo ? `Q${qInfo.index}` : '-',
          q?.prompt ?? '（削除された問題）',
          correctLabel,
          entryName,
          submittedDisplay || '（未回答）',
          formatMark(row.auto_is_correct),
          formatMark(row.is_correct),
          row.submitted_at,
        ],
      };
    })
    .sort((a, b) => a.sortOrder - b.sortOrder || a.submittedAt.localeCompare(b.submittedAt))
    .map((r) => r.cells);

  return toCsvString(headers, sortedRows);
}
