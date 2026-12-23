/**
 * リアルタイムクイズ大会Webアプリ 共有型定義（Phase 0〜3 対応）
 *
 * サーバー（Express / Socket.IO / SQLite）とフロントエンド（React）の双方で参照する。
 */

// ============================================================================
// 1. ルーム進行ステートマシン（7状態）
// ============================================================================

export const ROOM_PHASES = [
  'LOBBY',
  'QUESTION_ACTIVE',
  'ANSWER_CLOSED',
  'ANSWER_REVEAL',
  'CORRECT_REVEAL',
  'SCOREBOARD',
  'PODIUM',
] as const;

export type RoomPhase = (typeof ROOM_PHASES)[number];

export interface RoomPhaseMeta {
  phase: RoomPhase;
  label: string;
  shortLabel: string;
  description: string;
}

export const ROOM_PHASE_META: Record<RoomPhase, RoomPhaseMeta> = {
  LOBBY: {
    phase: 'LOBBY',
    label: '参加受付中',
    shortLabel: 'ロビー',
    description: 'QRコード表示・参加者受付・チーム編成を行います。',
  },
  QUESTION_ACTIVE: {
    phase: 'QUESTION_ACTIVE',
    label: '出題中',
    shortLabel: '出題中',
    description: '問題を表示し、タイマー稼働中で回答を受け付けています。',
  },
  ANSWER_CLOSED: {
    phase: 'ANSWER_CLOSED',
    label: '回答締め切り',
    shortLabel: '締切',
    description: '回答をロックしました。モニター上は回答を伏せたまま維持します。',
  },
  ANSWER_REVEAL: {
    phase: 'ANSWER_REVEAL',
    label: '回答オープン中',
    shortLabel: '回答公開',
    description: '一斉オープン・個別めくり・拡大表示・手動正誤切り替えを行えます。',
  },
  CORRECT_REVEAL: {
    phase: 'CORRECT_REVEAL',
    label: '正解発表',
    shortLabel: '正解発表',
    description: '正解を表示し、正誤判定と累計正解数を確定反映します。',
  },
  SCOREBOARD: {
    phase: 'SCOREBOARD',
    label: '成績・ランキング',
    shortLabel: 'ランキング',
    description: '現在の正解数ランキングと成績グラフを表示します。',
  },
  PODIUM: {
    phase: 'PODIUM',
    label: '表彰台・結果発表',
    shortLabel: '表彰台',
    description: '大会終了・上位入賞者（1〜3位）を表彰演出で発表します。',
  },
};

/**
 * 厳密なステートマシン遷移定義
 * ホスト操作の柔軟性を保ちつつ不正なジャンプを防止する。
 */
export const ALLOWED_PHASE_TRANSITIONS: Record<RoomPhase, readonly RoomPhase[]> = {
  LOBBY: ['QUESTION_ACTIVE', 'SCOREBOARD'],
  QUESTION_ACTIVE: ['ANSWER_CLOSED', 'LOBBY'],
  ANSWER_CLOSED: ['ANSWER_REVEAL', 'CORRECT_REVEAL', 'QUESTION_ACTIVE'],
  ANSWER_REVEAL: ['CORRECT_REVEAL', 'ANSWER_CLOSED'],
  CORRECT_REVEAL: ['SCOREBOARD', 'QUESTION_ACTIVE', 'PODIUM', 'ANSWER_REVEAL'],
  SCOREBOARD: ['QUESTION_ACTIVE', 'PODIUM', 'LOBBY'],
  PODIUM: ['SCOREBOARD', 'LOBBY'],
};

export function canTransitionPhase(from: RoomPhase, to: RoomPhase): boolean {
  if (from === to) return true;
  return ALLOWED_PHASE_TRANSITIONS[from].includes(to);
}

// ============================================================================
// 2. 参加形式・主体（Entry）抽象化・問題タイプ・クライアント種別
// ============================================================================

export type RoomMode = 'INDIVIDUAL' | 'TEAM';

/**
 * チーム戦での回答方式
 * - LEADER_ONLY: リーダー代表回答（チームで1つの回答をリーダーが入力・他メンバーは閲覧専用）
 * - ALL_MEMBERS: 全員回答・チーム合算（メンバー全員が各自回答し、正解が所属チームの得点に加算）
 */
export type TeamAnswerMode = 'LEADER_ONLY' | 'ALL_MEMBERS';

export type ScoreboardScope = 'TEAM' | 'INDIVIDUAL';

/**
 * 回答・スコアの帰属主体
 * - 個人戦: PARTICIPANT（entryId = participant.id）
 * - チーム戦: TEAM（entryId = team.id）
 * チーム戦の途中でリーダー交代しても、回答履歴とスコアが途切れない設計。
 */
export type EntryType = 'PARTICIPANT' | 'TEAM';

export type ClientRole = 'HOST' | 'MONITOR' | 'PLAYER';

export type RevealMode = 'ALL' | 'INDIVIDUAL';

export type QuestionType = 'FREE_TEXT' | 'MULTIPLE_CHOICE' | 'NUMBER';

/**
 * 回答者セッション保存形式（localStorage）
 */
export interface StoredParticipantSession {
  roomId: string;
  participantId: string;
  sessionToken: string;
  nickname: string;
}

// ============================================================================
// 3. 記述式テキスト正規化ユーティリティ（自動判定用）
// ============================================================================

/**
 * 記述式回答の自動正誤判定向け正規化：
 * - 前後の空白（半角・全角スペース含む）削除
 * - NFKC正規化（全角英数字・全角記号を半角へ統一）
 * - 連続スペースを単一半角スペースへ統一
 * - 大文字・小文字を無視（小文字化）
 */
export function normalizeAnswerText(input: string): string {
  return input
    .normalize('NFKC')
    .replace(/[\s\u3000]+/g, ' ')
    .trim()
    .toLowerCase();
}

// ============================================================================
// 4. ドメインエンティティ（DBテーブルと1対1対応）
// ============================================================================

export interface RoomSettings {
  defaultTimeLimitSec: number; // 0 = 無制限
  allowAnswerEditBeforeClose: boolean;
  autoCloseWhenAllAnswered: boolean;
  autoGradeChoiceQuestions: boolean;
  showRankingTiebreakerByTime: boolean;
  teamAnswerMode: TeamAnswerMode;
  scoreboardScope: ScoreboardScope;
  allowPlayersViewRanking: boolean;
}

export const DEFAULT_ROOM_SETTINGS: RoomSettings = {
  defaultTimeLimitSec: 30,
  allowAnswerEditBeforeClose: true,
  autoCloseWhenAllAnswered: false,
  autoGradeChoiceQuestions: true,
  showRankingTiebreakerByTime: true,
  teamAnswerMode: 'LEADER_ONLY',
  scoreboardScope: 'TEAM',
  allowPlayersViewRanking: true,
};

export interface Room {
  id: string; // ルームコード兼主キー（例: "QZ4K9P"）
  title: string;
  mode: RoomMode;
  phase: RoomPhase;
  questionSetId: string | null;
  currentQuestionId: string | null;
  currentQuestionIndex: number;
  questionStartedAt: number | null; // epoch ms
  questionEndsAt: number | null; // epoch ms（無制限時は null）
  revealMode: RevealMode;
  focusedEntryId: string | null; // 回答拡大表示対象の entryId
  settings: RoomSettings;
  createdAt: string;
  updatedAt: string;
}

export interface Team {
  id: string;
  roomId: string;
  name: string;
  color: string;
  leaderParticipantId: string | null;
  correctCount: number;
  totalScore: number;
  scoreAdjustment: number;
  createdAt: string;
}

export interface Participant {
  id: string;
  roomId: string;
  teamId: string | null;
  displayName: string;
  avatarColor: string;
  isConnected: boolean;
  correctCount: number;
  totalScore: number;
  scoreAdjustment: number;
  joinedAt: string;
  lastSeenAt: string;
}

export interface QuestionChoice {
  id: string;
  label: string; // "A", "B", "C", "D", "E", "F"
  text: string;
}

export interface QuestionSet {
  id: string;
  title: string;
  description: string;
  questionCount?: number;
  createdAt: string;
  updatedAt: string;
}

export interface Question {
  id: string;
  questionSetId: string;
  orderIndex: number;
  type: QuestionType;
  prompt: string;
  imageUrl: string | null;
  choices: QuestionChoice[];
  correctAnswer: string; // FREE_TEXT: 代表正解テキスト / MULTIPLE_CHOICE: 正解choice.id
  acceptedAnswers: string[]; // FREE_TEXT: 別解・表記ゆれパターン配列
  explanation: string;
  points: number;
  timeLimitSec: number; // 0 = 無制限
  createdAt: string;
  updatedAt: string;
}

/**
 * モニター・回答者向けのサニタイズ済み問題データ
 * CORRECT_REVEAL 以前では正解・別解・解説を含めない。
 */
export interface PublicQuestion {
  id: string;
  questionSetId: string;
  orderIndex: number;
  type: QuestionType;
  prompt: string;
  imageUrl: string | null;
  choices: QuestionChoice[];
  points: number;
  timeLimitSec: number;
  correctAnswer?: string;
  acceptedAnswers?: string[];
  explanation?: string;
}

export interface Answer {
  id: string;
  roomId: string;
  questionId: string;
  entryType: EntryType;
  entryId: string; // participantId（個人戦）または teamId（チーム戦）
  submittedByParticipantId: string | null; // 実際に送信した参加者ID（監査・チーム交代追跡用）
  answerText: string;
  selectedChoiceId: string | null;
  isRevealed: boolean;
  autoIsCorrect: boolean | null; // 自動判定時点の正誤
  isCorrect: boolean | null; // 最終判定（手動上書き含む）
  isFinalized: boolean; // CORRECT_REVEAL 以降または手動確定済みか
  awardedPoints: number;
  responseTimeMs: number | null;
  submittedAt: string;
  updatedAt: string;
}

/**
 * ランキング・スコアボード集計用のエントリ
 */
export interface ScoreboardEntry {
  rank: number;
  entryType: EntryType;
  entryId: string;
  displayName: string;
  color: string;
  totalPoints: number;
  correctCount: number;
  answeredCount: number;
  totalResponseTimeMs: number;
  memberCount?: number;
  teamName?: string | null;
  teamColor?: string | null;
}

// ============================================================================
// 5. クライアントへ配信するルームスナップショット
// ============================================================================

export interface AnswerSummaryForMonitor {
  entryType: EntryType;
  entryId: string;
  displayName: string;
  color: string;
  isConnected: boolean;
  hasSubmitted: boolean;
  isRevealed: boolean;
  answerText: string | null; // 未オープン時は null にしてネタバレ防止
  selectedChoiceId: string | null;
  selectedChoiceLabel: string | null;
  isCorrect: boolean | null;
  awardedPoints: number;
  responseTimeMs: number | null;
  submittedAt: string | null;
  teamId?: string | null;
  teamName?: string | null;
  teamColor?: string | null;
  leaderName?: string | null;
  memberCount?: number;
}

export interface RoomSnapshot {
  room: Room;
  serverTime: number; // クライアント側タイマー補正用 epoch ms
  networkUrls: {
    baseUrl: string;
    playUrl: string;
    monitorUrl: string;
  };
  participants: Participant[];
  teams: Team[];
  currentQuestion: PublicQuestion | Question | null;
  totalQuestions: number;
  /**
   * ホストロールのみ全問題一覧と接続中ホスト台数を同期
   */
  questions?: Question[];
  connectedHostCount?: number;
  answers: AnswerSummaryForMonitor[];
  focusedAnswer: AnswerSummaryForMonitor | null;
  scoreboard: ScoreboardEntry[];
  /**
   * チーム戦（全員回答・合算モード）の個人ランキング（途中＆最終）
   */
  individualScoreboard?: ScoreboardEntry[];
  /**
   * 回答者ロール向け: 自分（または自チーム）の最新状態
   */
  self?: {
    participant: Participant;
    team: Team | null;
    entryId: string;
    entryType: EntryType;
    isTeamLeader: boolean;
    teamLeaderName: string | null;
    myAnswer: Answer | null;
  };
}

// ============================================================================
// 6. REST API リクエスト / レスポンス型
// ============================================================================

export interface CreateRoomRequest {
  title: string;
  mode: RoomMode;
  customRoomCode?: string;
  questionSetId?: string | null;
  settings?: Partial<RoomSettings>;
}

export interface CreateRoomResponse {
  room: Room;
  hostToken: string;
  networkUrls: {
    baseUrl: string;
    playUrl: string;
    monitorUrl: string;
    hostUrl: string;
  };
}

export interface JoinRoomRequest {
  displayName: string;
  sessionToken?: string;
  teamId?: string | null;
}

export interface JoinRoomResponse {
  room: Room;
  participant: Participant;
  sessionToken: string;
}

export interface RoomPublicInfoResponse {
  room: Room;
  participantCount: number;
  teamCount: number;
  networkUrls: {
    baseUrl: string;
    playUrl: string;
    monitorUrl: string;
  };
}

export interface QuestionInput {
  type: QuestionType;
  prompt: string;
  imageUrl?: string | null;
  choices?: QuestionChoice[];
  correctAnswer: string;
  acceptedAnswers?: string[];
  explanation?: string;
  points?: number;
  timeLimitSec?: number; // 0 = 無制限
}

export interface ReorderQuestionsRequest {
  questionIds: string[];
}

export interface ExportedQuestionItem {
  type: QuestionType;
  prompt: string;
  choices: QuestionChoice[];
  correctAnswer: string;
  acceptedAnswers: string[];
  explanation: string;
  points: number;
  timeLimitSec: number;
  imageUrl: string | null;
  imageDataUri?: string | null; // アップロード画像のBase64埋め込み（可搬性確保）
}

export interface ExportedQuestionSetFile {
  format: 'quiz-live-question-set';
  version: 1;
  title: string;
  description: string;
  exportedAt: string;
  questions: ExportedQuestionItem[];
}

export interface ImportQuestionsResponse {
  importedCount: number;
  questions: Question[];
}

// ============================================================================
// 7. Socket.IO イベント定義（型安全な双方向通信）
// ============================================================================

export interface SocketAck<T = undefined> {
  ok: boolean;
  data?: T;
  error?: string;
}

export interface ClientJoinPayload {
  roomId: string;
  role: ClientRole;
  hostToken?: string;
  sessionToken?: string;
}

export interface PhaseTransitionPayload {
  roomId: string;
  targetPhase: RoomPhase;
}

export interface SelectQuestionPayload {
  roomId: string;
  questionId: string;
  startImmediately?: boolean;
}

export interface ToggleAnswerCorrectPayload {
  roomId: string;
  questionId: string;
  entryId: string;
  isCorrect: boolean;
}

export interface ToggleRevealAnswerPayload {
  roomId: string;
  questionId: string;
  entryId: string;
  isRevealed: boolean;
}

export interface RevealAllAnswersPayload {
  roomId: string;
  questionId: string;
}

export interface SetFocusedEntryPayload {
  roomId: string;
  entryId: string | null;
}

export interface UpdateRoomSettingsPayload {
  roomId: string;
  settings: Partial<RoomSettings>;
}

export interface UpdateRoomModePayload {
  roomId: string;
  mode: RoomMode;
}

export interface CreateTeamPayload {
  roomId: string;
  name: string;
  color?: string;
}

export interface UpdateTeamPayload {
  roomId: string;
  teamId: string;
  name?: string;
  color?: string;
}

export interface DeleteTeamPayload {
  roomId: string;
  teamId: string;
}

export interface AssignParticipantTeamPayload {
  roomId: string;
  participantId: string;
  teamId: string | null;
}

export interface SetTeamLeaderPayload {
  roomId: string;
  teamId: string;
  participantId: string;
}

export interface KickParticipantPayload {
  roomId: string;
  participantId: string;
}

export interface PlayerSelectTeamPayload {
  roomId: string;
  teamId: string | null;
}

export interface SubmitAnswerPayload {
  roomId: string;
  questionId: string;
  answerText: string;
  selectedChoiceId?: string | null;
}

export interface ServerToClientEvents {
  'room:state': (snapshot: RoomSnapshot) => void;
  'room:phaseChanged': (payload: {
    roomId: string;
    previousPhase: RoomPhase;
    phase: RoomPhase;
    serverTime: number;
  }) => void;
  'room:kicked': (payload: { roomId: string; reason: string }) => void;
  'room:error': (payload: { code: string; message: string }) => void;
  'participant:updated': (payload: { participants: Participant[]; teams: Team[] }) => void;
  'answer:received': (payload: { entryId: string; submittedCount: number; totalEntries: number }) => void;
}

export interface ClientToServerEvents {
  'room:join': (
    payload: ClientJoinPayload,
    callback?: (ack: SocketAck<{ snapshot: RoomSnapshot }>) => void
  ) => void;
  'room:requestState': (
    payload: { roomId: string },
    callback?: (ack: SocketAck<{ snapshot: RoomSnapshot }>) => void
  ) => void;
  'host:transitionPhase': (
    payload: PhaseTransitionPayload,
    callback?: (ack: SocketAck<{ phase: RoomPhase }>) => void
  ) => void;
  'host:selectQuestion': (
    payload: SelectQuestionPayload,
    callback?: (ack: SocketAck<{ questionId: string; phase: RoomPhase }>) => void
  ) => void;
  'host:toggleAnswerCorrect': (
    payload: ToggleAnswerCorrectPayload,
    callback?: (ack: SocketAck<{ answer: Answer }>) => void
  ) => void;
  'host:toggleRevealAnswer': (
    payload: ToggleRevealAnswerPayload,
    callback?: (ack: SocketAck<{ entryId: string; isRevealed: boolean }>) => void
  ) => void;
  'host:revealAllAnswers': (
    payload: RevealAllAnswersPayload,
    callback?: (ack: SocketAck<{ revealedCount: number }>) => void
  ) => void;
  'host:setFocusedEntry': (
    payload: SetFocusedEntryPayload,
    callback?: (ack: SocketAck<{ focusedEntryId: string | null }>) => void
  ) => void;
  'host:updateSettings': (
    payload: UpdateRoomSettingsPayload,
    callback?: (ack: SocketAck<{ settings: RoomSettings }>) => void
  ) => void;
  'host:updateMode': (
    payload: UpdateRoomModePayload,
    callback?: (ack: SocketAck<{ mode: RoomMode }>) => void
  ) => void;
  'host:createTeam': (
    payload: CreateTeamPayload,
    callback?: (ack: SocketAck<{ team: Team }>) => void
  ) => void;
  'host:updateTeam': (
    payload: UpdateTeamPayload,
    callback?: (ack: SocketAck<{ team: Team }>) => void
  ) => void;
  'host:deleteTeam': (
    payload: DeleteTeamPayload,
    callback?: (ack: SocketAck) => void
  ) => void;
  'host:assignParticipantTeam': (
    payload: AssignParticipantTeamPayload,
    callback?: (ack: SocketAck) => void
  ) => void;
  'host:setTeamLeader': (
    payload: SetTeamLeaderPayload,
    callback?: (ack: SocketAck<{ team: Team }>) => void
  ) => void;
  'host:kickParticipant': (
    payload: KickParticipantPayload,
    callback?: (ack: SocketAck) => void
  ) => void;
  'player:selectTeam': (
    payload: PlayerSelectTeamPayload,
    callback?: (ack: SocketAck) => void
  ) => void;
  'player:submitAnswer': (
    payload: SubmitAnswerPayload,
    callback?: (ack: SocketAck<{ answer: Answer }>) => void
  ) => void;
}
