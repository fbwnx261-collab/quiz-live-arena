import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const DATA_DIR = process.env.DATA_DIR
  ? path.resolve(process.env.DATA_DIR)
  : path.resolve(__dirname, '../../data');
const DB_PATH = process.env.SQLITE_DB_PATH || path.join(DATA_DIR, 'quiz.db');

let dbInstance: DatabaseSync | null = null;

/**
 * 全Phase（Phase 1〜3）を見据えたSQLiteスキーマ定義
 * - question_sets: 事前問題セット（ルーム専用セット含む）
 * - questions: 問題本体（FREE_TEXT / MULTIPLE_CHOICE / NUMBER、画像URL、配点、制限時間、別解対応）
 * - rooms: 大会ルーム（ステートマシン7状態、タイマー同期時刻、拡大表示対象、ホストトークン）
 * - teams: チーム戦用チーム情報（リーダー交代対応、累計正解数・スコア永続化）
 * - participants: 参加者情報（session_token による自動復帰、累計正解数・スコア永続化）
 * - answers: 回答履歴（entry_type + entry_id で個人戦・チーム戦を統一抽象化、確定フラグ・正誤・獲得点）
 */
const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS question_sets (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS questions (
  id TEXT PRIMARY KEY,
  question_set_id TEXT NOT NULL,
  order_index INTEGER NOT NULL DEFAULT 0,
  type TEXT NOT NULL DEFAULT 'FREE_TEXT' CHECK (type IN ('FREE_TEXT', 'MULTIPLE_CHOICE', 'NUMBER')),
  prompt TEXT NOT NULL,
  image_url TEXT,
  choices_json TEXT NOT NULL DEFAULT '[]',
  correct_answer TEXT NOT NULL DEFAULT '',
  accepted_answers_json TEXT NOT NULL DEFAULT '[]',
  explanation TEXT NOT NULL DEFAULT '',
  points INTEGER NOT NULL DEFAULT 1,
  time_limit_sec INTEGER NOT NULL DEFAULT 30,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (question_set_id) REFERENCES question_sets(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS rooms (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  mode TEXT NOT NULL DEFAULT 'INDIVIDUAL' CHECK (mode IN ('INDIVIDUAL', 'TEAM')),
  phase TEXT NOT NULL DEFAULT 'LOBBY' CHECK (
    phase IN (
      'LOBBY',
      'QUESTION_ACTIVE',
      'ANSWER_CLOSED',
      'ANSWER_REVEAL',
      'CORRECT_REVEAL',
      'SCOREBOARD',
      'PODIUM'
    )
  ),
  host_token TEXT NOT NULL,
  question_set_id TEXT,
  current_question_id TEXT,
  current_question_index INTEGER NOT NULL DEFAULT -1,
  question_started_at INTEGER,
  question_ends_at INTEGER,
  reveal_mode TEXT NOT NULL DEFAULT 'ALL' CHECK (reveal_mode IN ('ALL', 'INDIVIDUAL')),
  focused_entry_id TEXT,
  settings_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (question_set_id) REFERENCES question_sets(id) ON DELETE SET NULL,
  FOREIGN KEY (current_question_id) REFERENCES questions(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS teams (
  id TEXT PRIMARY KEY,
  room_id TEXT NOT NULL,
  name TEXT NOT NULL,
  color TEXT NOT NULL DEFAULT '#38bdf8',
  leader_participant_id TEXT,
  correct_count INTEGER NOT NULL DEFAULT 0,
  total_score INTEGER NOT NULL DEFAULT 0,
  score_adjustment INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (room_id) REFERENCES rooms(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS participants (
  id TEXT PRIMARY KEY,
  room_id TEXT NOT NULL,
  team_id TEXT,
  display_name TEXT NOT NULL,
  avatar_color TEXT NOT NULL DEFAULT '#38bdf8',
  session_token TEXT NOT NULL UNIQUE,
  is_connected INTEGER NOT NULL DEFAULT 0,
  correct_count INTEGER NOT NULL DEFAULT 0,
  total_score INTEGER NOT NULL DEFAULT 0,
  score_adjustment INTEGER NOT NULL DEFAULT 0,
  joined_at TEXT NOT NULL DEFAULT (datetime('now')),
  last_seen_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (room_id) REFERENCES rooms(id) ON DELETE CASCADE,
  FOREIGN KEY (team_id) REFERENCES teams(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS answers (
  id TEXT PRIMARY KEY,
  room_id TEXT NOT NULL,
  question_id TEXT NOT NULL,
  entry_type TEXT NOT NULL CHECK (entry_type IN ('PARTICIPANT', 'TEAM')),
  entry_id TEXT NOT NULL,
  submitted_by_participant_id TEXT,
  answer_text TEXT NOT NULL DEFAULT '',
  selected_choice_id TEXT,
  is_revealed INTEGER NOT NULL DEFAULT 0,
  auto_is_correct INTEGER,
  is_correct INTEGER,
  is_finalized INTEGER NOT NULL DEFAULT 0,
  awarded_points INTEGER NOT NULL DEFAULT 0,
  response_time_ms INTEGER,
  submitted_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (room_id, question_id, entry_id),
  FOREIGN KEY (room_id) REFERENCES rooms(id) ON DELETE CASCADE,
  FOREIGN KEY (question_id) REFERENCES questions(id) ON DELETE CASCADE,
  FOREIGN KEY (submitted_by_participant_id) REFERENCES participants(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_questions_set_order
  ON questions(question_set_id, order_index);

CREATE INDEX IF NOT EXISTS idx_teams_room
  ON teams(room_id);

CREATE INDEX IF NOT EXISTS idx_participants_room
  ON participants(room_id);

CREATE INDEX IF NOT EXISTS idx_participants_token
  ON participants(session_token);

CREATE INDEX IF NOT EXISTS idx_answers_room_question
  ON answers(room_id, question_id);

CREATE INDEX IF NOT EXISTS idx_answers_entry
  ON answers(room_id, entry_id);
`;

function ensureColumnExists(db: DatabaseSync, table: string, column: string, definition: string): void {
  const columns = db
    .prepare(`PRAGMA table_info(${table})`)
    .all() as unknown as Array<{ name: string }>;
  if (!columns.some((col) => col.name === column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  }
}

function runMigrations(db: DatabaseSync): void {
  ensureColumnExists(db, 'teams', 'correct_count', 'INTEGER NOT NULL DEFAULT 0');
  ensureColumnExists(db, 'teams', 'total_score', 'INTEGER NOT NULL DEFAULT 0');
  ensureColumnExists(db, 'participants', 'correct_count', 'INTEGER NOT NULL DEFAULT 0');
  ensureColumnExists(db, 'participants', 'total_score', 'INTEGER NOT NULL DEFAULT 0');
  ensureColumnExists(db, 'answers', 'auto_is_correct', 'INTEGER');
  ensureColumnExists(db, 'answers', 'is_finalized', 'INTEGER NOT NULL DEFAULT 0');
}

export function initDatabase(): DatabaseSync {
  if (dbInstance) {
    return dbInstance;
  }

  fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });

  const db = new DatabaseSync(DB_PATH);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec(SCHEMA_SQL);
  runMigrations(db);

  dbInstance = db;
  return db;
}

export function getDb(): DatabaseSync {
  if (!dbInstance) {
    return initDatabase();
  }
  return dbInstance;
}

export function getDbPath(): string {
  return DB_PATH;
}
