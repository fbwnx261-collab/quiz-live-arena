import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { toPng } from 'html-to-image';
import { QRCodeSVG } from 'qrcode.react';
import {
  AlertTriangle,
  ArrowRight,
  Award,
  BarChart3,
  BookOpen,
  Camera,
  Check,
  Copy,
  Crown,
  ExternalLink,
  Eye,
  EyeOff,
  FileSpreadsheet,
  Home,
  KeyRound,
  LayoutGrid,
  Lock,
  Maximize2,
  Monitor,
  Play,
  QrCode,
  Settings,
  ShieldCheck,
  SkipForward,
  Smartphone,
  Sparkles,
  Trophy,
  User,
  UserX,
  Users,
  X,
} from 'lucide-react';
import {
  ALLOWED_PHASE_TRANSITIONS,
  ROOM_PHASES,
  ROOM_PHASE_META,
  type Question,
  type RoomMode,
  type RoomPhase,
} from '@shared/types';
import { ConnectionBadge } from '@/components/ConnectionBadge';
import { CountdownTimer } from '@/components/CountdownTimer';
import { FocusedAnswerModal } from '@/components/FocusedAnswerModal';
import { PhaseBadge } from '@/components/PhaseBadge';
import { PodiumStage } from '@/components/PodiumStage';
import { QuestionManager } from '@/components/QuestionManager';
import { ScoreboardChart } from '@/components/ScoreboardChart';
import { TeamManager } from '@/components/TeamManager';
import { useRoomSocket } from '@/hooks/useRoomSocket';
import { downloadProtectedFile } from '@/lib/api';
import { loadHostToken, saveHostToken } from '@/lib/storage';

type HostTab = 'live' | 'questions' | 'teams' | 'scoreboard';

export function HostPage() {
  const { roomId = '' } = useParams();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const normalizedRoomId = roomId.toUpperCase();

  // ホスト引き継ぎURL（?hostToken=...）で開かれた場合は自動で保存しURLからトークンを除去
  const queryHostToken = searchParams.get('hostToken');
  if (queryHostToken && normalizedRoomId) {
    saveHostToken(normalizedRoomId, queryHostToken);
  }
  const hostToken = queryHostToken || loadHostToken(normalizedRoomId);

  useEffect(() => {
    if (queryHostToken && normalizedRoomId) {
      navigate(`/host/${encodeURIComponent(normalizedRoomId)}`, { replace: true });
    }
  }, [queryHostToken, normalizedRoomId, navigate]);

  const {
    snapshot,
    status,
    error,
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
  } = useRoomSocket({
    roomId: normalizedRoomId,
    role: 'HOST',
    hostToken,
    enabled: Boolean(normalizedRoomId && hostToken),
  });

  const [activeTab, setActiveTab] = useState<HostTab>('live');
  const [resultViewMode, setResultViewMode] = useState<'chart' | 'podium'>('chart');
  const [previewAnswers, setPreviewAnswers] = useState(true);
  const [showHostQrModal, setShowHostQrModal] = useState(false);
  const [copiedTarget, setCopiedTarget] = useState<'play' | 'monitor' | 'host' | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [exportMessage, setExportMessage] = useState<string | null>(null);
  const [exportingPng, setExportingPng] = useState(false);
  const [busy, setBusy] = useState(false);
  const exportCaptureRef = useRef<HTMLDivElement | null>(null);

  if (!hostToken) {
    return (
      <div className="min-h-screen flex items-center justify-center px-4">
        <div className="quiz-card max-w-md w-full p-7 text-center space-y-4">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-amber-500/20 text-amber-300">
            <AlertTriangle className="h-6 w-6" />
          </div>
          <h1 className="text-xl font-bold text-white">ホスト権限が見つかりません</h1>
          <p className="text-sm text-slate-300">
            このブラウザにはルーム{' '}
            <span className="font-mono font-bold text-sky-300">{normalizedRoomId}</span>{' '}
            のホスト認証情報（hostToken）が保存されていません。ルームを作成した端末からアクセスしてください。
          </p>
          <Link to="/" className="quiz-btn-primary w-full">
            <Home className="h-4 w-4" />
            トップページへ戻る
          </Link>
        </div>
      </div>
    );
  }

  const room = snapshot?.room;
  const questions: Question[] = snapshot?.questions ?? [];
  const currentQuestion = snapshot?.currentQuestion as Question | null;
  const answers = snapshot?.answers ?? [];
  const teams = snapshot?.teams ?? [];
  const participants = snapshot?.participants ?? [];
  const scoreboard = snapshot?.scoreboard ?? [];
  const individualScoreboard = snapshot?.individualScoreboard ?? [];

  const isLocalHostOrigin = /^(http:\/\/)?(localhost|127\.0\.0\.1)(:\d+)?$/i.test(
    window.location.origin
  );
  const publicBaseUrl = !isLocalHostOrigin
    ? window.location.origin
    : snapshot?.networkUrls.baseUrl ?? window.location.origin;

  const playUrl = `${publicBaseUrl}/play/${encodeURIComponent(normalizedRoomId)}`;
  const monitorUrl = `${publicBaseUrl}/monitor/${encodeURIComponent(normalizedRoomId)}`;
  const hostHandoverUrl = `${publicBaseUrl}/host/${encodeURIComponent(normalizedRoomId)}?hostToken=${encodeURIComponent(hostToken)}`;
  const monitorPath = `/monitor/${normalizedRoomId}`;

  const currentIndex = currentQuestion
    ? questions.findIndex((q) => q.id === currentQuestion.id)
    : -1;
  const nextQuestion =
    currentIndex >= 0 && currentIndex + 1 < questions.length ? questions[currentIndex + 1] : null;

  const submittedCount = answers.filter((a) => a.hasSubmitted).length;
  const revealedCount = answers.filter((a) => a.isRevealed).length;
  const correctCount = answers.filter((a) => a.isCorrect === true).length;
  const allowedTargets = room ? ALLOWED_PHASE_TRANSITIONS[room.phase] : [];

  const isAllMembersTeamMode =
    room?.mode === 'TEAM' && room.settings.teamAnswerMode === 'ALL_MEMBERS';
  const activeScoreboardScope =
    isAllMembersTeamMode && room?.settings.scoreboardScope === 'INDIVIDUAL' ? 'INDIVIDUAL' : 'TEAM';
  const displayedScoreboard =
    activeScoreboardScope === 'INDIVIDUAL' ? individualScoreboard : scoreboard;
  const modeDisplayLabel =
    room?.mode === 'TEAM'
      ? isAllMembersTeamMode
        ? 'チーム戦（全員回答・合算）'
        : 'チーム戦（リーダー代表）'
      : '個人戦';

  const teamsMissingLeader =
    room?.mode === 'TEAM' && !isAllMembersTeamMode
      ? teams.filter(
          (t) => !t.leaderParticipantId && participants.some((p) => p.teamId === t.id)
        )
      : [];

  async function runAction(fn: () => Promise<{ ok: boolean; error?: string }>) {
    setActionError(null);
    const res = await fn();
    if (!res.ok) {
      setActionError(res.error ?? '操作に失敗しました。');
    }
    return res.ok;
  }

  async function handleCopy(target: 'play' | 'monitor' | 'host', text: string) {
    await navigator.clipboard.writeText(text);
    setCopiedTarget(target);
    setTimeout(() => setCopiedTarget(null), 1800);
  }

  async function handlePhaseChange(targetPhase: RoomPhase) {
    setBusy(true);
    await runAction(() => transitionPhase(targetPhase));
    setBusy(false);
  }

  async function handleSelectQuestion(questionId: string, startImmediately: boolean) {
    setBusy(true);
    const ok = await runAction(() => selectQuestion(questionId, startImmediately));
    setBusy(false);
    if (ok && startImmediately) {
      setActiveTab('live');
    }
  }

  async function handleModeSwitch(mode: RoomMode) {
    if (!room || room.mode === mode) return;
    const ok = await runAction(() => updateMode(mode));
    if (ok && mode === 'TEAM') {
      setActiveTab('teams');
    }
  }

  async function handleRevealAll() {
    if (!currentQuestion) return;
    await runAction(() => revealAllAnswers(currentQuestion.id));
  }

  async function handleToggleReveal(entryId: string, nextRevealed: boolean) {
    if (!currentQuestion) return;
    await runAction(() =>
      toggleRevealAnswer({
        questionId: currentQuestion.id,
        entryId,
        isRevealed: nextRevealed,
      })
    );
  }

  async function handleToggleCorrect(entryId: string, isCorrect: boolean) {
    if (!currentQuestion) return;
    await runAction(() =>
      toggleAnswerCorrect({
        questionId: currentQuestion.id,
        entryId,
        isCorrect,
      })
    );
  }

  async function handleFocusEntry(entryId: string | null) {
    await runAction(() => setFocusedEntry(entryId));
  }

  async function handleKick(participantId: string, displayName: string) {
    if (!window.confirm(`「${displayName}」さんをルームから強制退出させますか？`)) {
      return;
    }
    await runAction(() => kickParticipant(participantId));
  }

  async function handleExportResultCsv(kind: 'scores' | 'individual-scores' | 'answers') {
    if (!hostToken) return;
    setActionError(null);
    setExportMessage(null);
    try {
      const filename = `${kind.replace('-', '_')}_${normalizedRoomId}.csv`;
      await downloadProtectedFile(
        `/api/rooms/${encodeURIComponent(normalizedRoomId)}/export/${kind}.csv`,
        filename,
        hostToken
      );
      setExportMessage(
        kind === 'scores'
          ? '最終スコア一覧CSVをダウンロードしました。'
          : kind === 'individual-scores'
            ? '個人スコア一覧CSVをダウンロードしました。'
            : '全回答ログCSVをダウンロードしました。'
      );
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'CSVの書き出しに失敗しました。');
    }
  }

  async function handleExportResultPng() {
    if (!exportCaptureRef.current) return;
    setActionError(null);
    setExportMessage(null);
    setExportingPng(true);
    try {
      const dataUrl = await toPng(exportCaptureRef.current, {
        cacheBust: true,
        pixelRatio: 2,
        backgroundColor: '#060a14',
      });
      const link = document.createElement('a');
      link.download = `quiz_result_${normalizedRoomId}_${resultViewMode}.png`;
      link.href = dataUrl;
      document.body.appendChild(link);
      link.click();
      link.remove();
      setExportMessage('結果画像（PNG）をダウンロードしました。');
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'PNG画像の生成に失敗しました。');
    } finally {
      setExportingPng(false);
    }
  }

  const correctChoiceForCurrent =
    currentQuestion && currentQuestion.type === 'MULTIPLE_CHOICE'
      ? currentQuestion.choices.find((c) => c.id === currentQuestion.correctAnswer)
      : null;

  return (
    <div className="min-h-screen px-4 py-5 pb-24 sm:pb-6 sm:px-6 lg:px-8">
      <div className="mx-auto max-w-7xl space-y-5">
        {/* ヘッダーバー */}
        <header className="quiz-card p-4 sm:p-5 flex flex-wrap items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-3">
            <Link to="/" className="quiz-btn-secondary !px-3 !py-2" title="トップへ戻る">
              <Home className="h-4 w-4" />
            </Link>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1 rounded-md bg-sky-500/20 px-2 py-0.5 text-xs font-bold text-sky-300">
                  <ShieldCheck className="h-3.5 w-3.5" />
                  HOST
                  {typeof snapshot?.connectedHostCount === 'number' &&
                    snapshot.connectedHostCount > 0 && (
                      <span className="ml-0.5 text-[11px] opacity-90">
                        ({snapshot.connectedHostCount}台)
                      </span>
                    )}
                </span>
                <h1 className="text-lg sm:text-xl font-extrabold text-white">
                  {room?.title ?? '読み込み中...'}
                </h1>
              </div>
              <div className="mt-1 flex flex-wrap items-center gap-2.5 text-xs text-slate-400">
                <span>
                  ルームコード:{' '}
                  <strong className="font-display text-sm tracking-widest text-amber-300">
                    {normalizedRoomId}
                  </strong>
                </span>
                <span>•</span>
                <span>形式: {modeDisplayLabel}</span>
                <span>•</span>
                <span>問題数: {questions.length}問</span>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {room && <PhaseBadge phase={room.phase} />}
            <ConnectionBadge status={status} />
            <a
              href={monitorPath}
              target="_blank"
              rel="noreferrer"
              className="quiz-btn-primary !py-2 text-sm"
            >
              <Monitor className="h-4 w-4" />
              投影モニターを開く
              <ExternalLink className="h-3.5 w-3.5" />
            </a>
          </div>
        </header>

        {(error || actionError) && (
          <div className="rounded-xl border border-rose-500/50 bg-rose-500/15 px-4 py-3 text-sm text-rose-200 flex flex-wrap items-center justify-between gap-3">
            <span>{actionError || error}</span>
            <div className="flex items-center gap-2 shrink-0">
              {!room && (
                <>
                  <button
                    type="button"
                    onClick={() => window.location.reload()}
                    className="rounded-lg border border-rose-400/50 bg-rose-500/20 px-3 py-1 text-xs font-bold text-white hover:bg-rose-500/35"
                  >
                    再読み込み
                  </button>
                  <Link
                    to="/"
                    className="rounded-lg bg-sky-500 px-3 py-1 text-xs font-extrabold text-stage-950 hover:bg-sky-400"
                  >
                    トップへ戻る
                  </Link>
                </>
              )}
              {actionError && (
                <button
                  type="button"
                  onClick={() => setActionError(null)}
                  className="rounded p-1 hover:bg-rose-500/20"
                >
                  <X className="h-4 w-4" />
                </button>
              )}
            </div>
          </div>
        )}

        {teamsMissingLeader.length > 0 && (
          <div className="rounded-xl border border-amber-400/60 bg-amber-500/15 px-4 py-3 text-sm text-amber-100 flex flex-wrap items-center justify-between gap-2">
            <span className="flex items-center gap-2 font-bold">
              <AlertTriangle className="h-4 w-4 text-amber-300" />
              リーダー未設定のチームがあります：{teamsMissingLeader.map((t) => t.name).join('、')}
            </span>
            <button
              type="button"
              onClick={() => setActiveTab('teams')}
              className="rounded-lg bg-amber-400 px-3 py-1 text-xs font-extrabold text-stage-950 hover:bg-amber-300"
            >
              チーム管理で設定
            </button>
          </div>
        )}

        {/* メイン2カラム */}
        <div className="grid gap-5 lg:grid-cols-12">
          {/* 左：進行コンソール＆タブコンテンツ */}
          <main className="lg:col-span-8 space-y-5">
            {/* 進行ステートマシン＆タイマー＆設定バー */}
            <section className="quiz-card p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-3">
                  <div>
                    <h2 className="text-base font-bold text-white">進行コントロール</h2>
                    <p className="text-xs text-slate-400">
                      投影モニター・全スマホ画面とリアルタイム同期されます。
                    </p>
                  </div>
                  {room?.phase === 'QUESTION_ACTIVE' && (
                    <CountdownTimer
                      startedAt={room.questionStartedAt}
                      endsAt={room.questionEndsAt}
                      serverTime={snapshot?.serverTime}
                      isActive
                      size="md"
                    />
                  )}
                </div>

                {/* 推奨ワンクリック次アクション */}
                {room && (
                  <div className="flex flex-wrap items-center gap-2">
                    {room.phase === 'LOBBY' && (
                      <button
                        type="button"
                        disabled={busy || questions.length === 0}
                        onClick={() => handlePhaseChange('QUESTION_ACTIVE')}
                        className="inline-flex items-center gap-2 rounded-xl bg-emerald-500 px-4 py-2.5 text-sm font-extrabold text-stage-950 shadow-lg shadow-emerald-500/25 hover:bg-emerald-400 disabled:opacity-40 transition"
                      >
                        <Play className="h-4 w-4 fill-current" />
                        出題を開始する
                      </button>
                    )}
                    {room.phase === 'QUESTION_ACTIVE' && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handlePhaseChange('ANSWER_CLOSED')}
                        className="inline-flex items-center gap-2 rounded-xl bg-amber-400 px-4 py-2.5 text-sm font-extrabold text-stage-950 shadow-lg shadow-amber-500/25 hover:bg-amber-300 disabled:opacity-40 transition"
                      >
                        <Lock className="h-4 w-4" />
                        回答を締め切る
                      </button>
                    )}
                    {room.phase === 'ANSWER_CLOSED' && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handlePhaseChange('ANSWER_REVEAL')}
                        className="inline-flex items-center gap-2 rounded-xl bg-violet-500 px-4 py-2.5 text-sm font-extrabold text-white shadow-lg shadow-violet-500/25 hover:bg-violet-400 disabled:opacity-40 transition"
                      >
                        <Eye className="h-4 w-4" />
                        回答オープン画面へ
                      </button>
                    )}
                    {room.phase === 'ANSWER_REVEAL' && (
                      <>
                        <button
                          type="button"
                          disabled={busy || !currentQuestion}
                          onClick={handleRevealAll}
                          className="inline-flex items-center gap-2 rounded-xl bg-sky-400 px-4 py-2.5 text-sm font-extrabold text-stage-950 shadow-lg shadow-sky-500/25 hover:bg-sky-300 disabled:opacity-40 transition"
                        >
                          <Eye className="h-4 w-4" />
                          全カード一斉オープン
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => handlePhaseChange('CORRECT_REVEAL')}
                          className="inline-flex items-center gap-2 rounded-xl bg-rose-500 px-4 py-2.5 text-sm font-extrabold text-white shadow-lg shadow-rose-500/25 hover:bg-rose-400 disabled:opacity-40 transition"
                        >
                          <Sparkles className="h-4 w-4" />
                          正解発表（スコア確定）
                        </button>
                      </>
                    )}
                    {room.phase === 'CORRECT_REVEAL' && (
                      <>
                        {nextQuestion && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => handleSelectQuestion(nextQuestion.id, true)}
                            className="inline-flex items-center gap-2 rounded-xl bg-emerald-500 px-4 py-2.5 text-sm font-extrabold text-stage-950 hover:bg-emerald-400 disabled:opacity-40 transition"
                          >
                            <SkipForward className="h-4 w-4" />
                            次の問題（Q{currentIndex + 2}）を出題
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => {
                            void handlePhaseChange('SCOREBOARD');
                            setActiveTab('scoreboard');
                            setResultViewMode('chart');
                          }}
                          className="inline-flex items-center gap-2 rounded-xl bg-indigo-500 px-4 py-2.5 text-sm font-extrabold text-white hover:bg-indigo-400 disabled:opacity-40 transition"
                        >
                          <BarChart3 className="h-4 w-4" />
                          成績グラフを表示
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => {
                            void handlePhaseChange('PODIUM');
                            setActiveTab('scoreboard');
                            setResultViewMode('podium');
                          }}
                          className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-amber-400 to-yellow-500 px-4 py-2.5 text-sm font-extrabold text-stage-950 shadow-lg shadow-amber-500/25 hover:from-amber-300 hover:to-yellow-400 disabled:opacity-40 transition"
                        >
                          <Trophy className="h-4 w-4" />
                          最終結果発表（表彰台へ）
                        </button>
                      </>
                    )}
                    {room.phase === 'SCOREBOARD' && (
                      <>
                        {nextQuestion && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => handleSelectQuestion(nextQuestion.id, true)}
                            className="inline-flex items-center gap-2 rounded-xl bg-emerald-500 px-4 py-2.5 text-sm font-extrabold text-stage-950 hover:bg-emerald-400 disabled:opacity-40 transition"
                          >
                            <SkipForward className="h-4 w-4" />
                            次の問題（Q{currentIndex + 2}）を出題
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => {
                            void handlePhaseChange('PODIUM');
                            setActiveTab('scoreboard');
                            setResultViewMode('podium');
                          }}
                          className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-amber-400 to-yellow-500 px-4 py-2.5 text-sm font-extrabold text-stage-950 shadow-lg shadow-amber-500/25 hover:from-amber-300 hover:to-yellow-400 disabled:opacity-40 transition"
                        >
                          <Trophy className="h-4 w-4" />
                          最終結果発表（表彰台へ進む）
                        </button>
                      </>
                    )}
                  </div>
                )}
              </div>

              {/* 7状態ステップバー */}
              <div className="grid grid-cols-2 sm:grid-cols-4 xl:grid-cols-7 gap-2">
                {ROOM_PHASES.map((phase) => {
                  const meta = ROOM_PHASE_META[phase];
                  const isCurrent = room?.phase === phase;
                  const isAllowed = allowedTargets.includes(phase);

                  return (
                    <button
                      key={phase}
                      type="button"
                      disabled={!room || isCurrent || !isAllowed || busy}
                      onClick={() => handlePhaseChange(phase)}
                      className={`rounded-xl border p-2.5 text-left transition ${
                        isCurrent
                          ? 'border-sky-400 bg-sky-500/25 text-white shadow-glow'
                          : isAllowed
                            ? 'border-emerald-400/50 bg-emerald-500/10 text-emerald-100 hover:bg-emerald-500/20 cursor-pointer'
                            : 'border-slate-800 bg-stage-950/50 text-slate-500 opacity-55 cursor-not-allowed'
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-[10px] font-mono uppercase tracking-wider opacity-75">
                          {isCurrent ? '現在' : isAllowed ? '遷移可' : '待機'}
                        </span>
                        {isAllowed && !isCurrent && <ArrowRight className="h-3 w-3" />}
                      </div>
                      <p className="mt-1 text-xs font-bold leading-tight">{meta.shortLabel}</p>
                    </button>
                  );
                })}
              </div>

              {/* ルームオプション設定バー（各項目を枠分け＆チェックを左側に配置） */}
              {room && (
                <div className="space-y-2.5 rounded-xl border border-slate-700/70 bg-stage-950/60 p-3.5">
                  <div className="grid gap-2 sm:grid-cols-2">
                    {/* 再送信許可 */}
                    <label className="flex items-center gap-2.5 rounded-xl border border-slate-800 bg-stage-900/75 px-3 py-2.5 text-xs text-slate-200 cursor-pointer hover:border-slate-600 transition">
                      <input
                        type="checkbox"
                        checked={room.settings.allowAnswerEditBeforeClose}
                        onChange={() =>
                          runAction(() =>
                            updateSettings({
                              allowAnswerEditBeforeClose: !room.settings.allowAnswerEditBeforeClose,
                            })
                          )
                        }
                        className="h-4 w-4 shrink-0 accent-emerald-500 rounded"
                      />
                      <Settings className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
                      <span className="font-semibold">締め切り前の回答再送信を許可</span>
                    </label>

                    {/* 全員回答で自動締切 */}
                    <label className="flex items-center gap-2.5 rounded-xl border border-slate-800 bg-stage-900/75 px-3 py-2.5 text-xs text-slate-200 cursor-pointer hover:border-slate-600 transition">
                      <input
                        type="checkbox"
                        checked={room.settings.autoCloseWhenAllAnswered}
                        onChange={() =>
                          runAction(() =>
                            updateSettings({
                              autoCloseWhenAllAnswered: !room.settings.autoCloseWhenAllAnswered,
                            })
                          )
                        }
                        className="h-4 w-4 shrink-0 accent-amber-400 rounded"
                      />
                      <Lock className="h-3.5 w-3.5 text-amber-400 shrink-0" />
                      <span className="font-semibold">全員（全チーム）回答で自動締切</span>
                    </label>

                    {/* 参加者のスマホにランキングを表示するか */}
                    <label className="sm:col-span-2 flex items-center gap-2.5 rounded-xl border border-slate-800 bg-stage-900/75 px-3 py-2.5 text-xs text-slate-200 cursor-pointer hover:border-slate-600 transition">
                      <input
                        type="checkbox"
                        checked={room.settings.allowPlayersViewRanking}
                        onChange={() =>
                          runAction(() =>
                            updateSettings({
                              allowPlayersViewRanking: !room.settings.allowPlayersViewRanking,
                            })
                          )
                        }
                        className="h-4 w-4 shrink-0 accent-sky-400 rounded"
                      />
                      <BarChart3 className="h-3.5 w-3.5 text-sky-400 shrink-0" />
                      <span className="font-semibold">
                        参加者のスマホにランキングを表示する（OFFでネタバレ防止・スクリーン専用）
                      </span>
                    </label>
                  </div>

                  {/* ロビー中のみ個人戦／チーム戦＆チーム回答方式の切替 */}
                  {room.phase === 'LOBBY' && (
                    <div className="sm:col-span-2 flex flex-wrap items-center justify-between gap-2.5 pt-2 border-t border-slate-800">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-xs font-semibold text-slate-400">
                          参加形式（ロビー中のみ）：
                        </span>
                        <div className="inline-flex rounded-xl border border-slate-700 bg-stage-900 p-0.5">
                          <button
                            type="button"
                            onClick={() => handleModeSwitch('INDIVIDUAL')}
                            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1 text-xs font-bold transition ${
                              room.mode === 'INDIVIDUAL'
                                ? 'bg-sky-500 text-stage-950'
                                : 'text-slate-400 hover:text-white'
                            }`}
                          >
                            <User className="h-3.5 w-3.5" />
                            個人戦
                          </button>
                          <button
                            type="button"
                            onClick={() => handleModeSwitch('TEAM')}
                            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1 text-xs font-bold transition ${
                              room.mode === 'TEAM'
                                ? 'bg-amber-400 text-stage-950'
                                : 'text-slate-400 hover:text-white'
                            }`}
                          >
                            <Users className="h-3.5 w-3.5" />
                            チーム戦
                          </button>
                        </div>
                      </div>

                      {room.mode === 'TEAM' && (
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-xs font-semibold text-slate-400">回答方式：</span>
                          <div className="inline-flex rounded-xl border border-slate-700 bg-stage-900 p-0.5">
                            <button
                              type="button"
                              onClick={() =>
                                runAction(() => updateSettings({ teamAnswerMode: 'LEADER_ONLY' }))
                              }
                              className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-bold transition ${
                                !isAllMembersTeamMode
                                  ? 'bg-amber-400 text-stage-950'
                                  : 'text-slate-400 hover:text-white'
                              }`}
                            >
                              <Crown className="h-3 w-3" />
                              リーダー代表
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                runAction(() => updateSettings({ teamAnswerMode: 'ALL_MEMBERS' }))
                              }
                              className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-bold transition ${
                                isAllMembersTeamMode
                                  ? 'bg-sky-400 text-stage-950'
                                  : 'text-slate-400 hover:text-white'
                              }`}
                            >
                              <Users className="h-3 w-3" />
                              全員回答・合算
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}
            </section>

            {/* タブナビゲーション */}
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setActiveTab('live')}
                className={`inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-bold transition ${
                  activeTab === 'live'
                    ? 'bg-sky-500 text-stage-950 shadow-glow'
                    : 'border border-slate-700 bg-stage-900/80 text-slate-300 hover:bg-stage-800'
                }`}
              >
                <LayoutGrid className="h-4 w-4" />
                出題・回答一覧
                <span className="rounded-full bg-black/20 px-2 py-0.5 text-xs">
                  {submittedCount}/{answers.length}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setActiveTab('questions')}
                className={`inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-bold transition ${
                  activeTab === 'questions'
                    ? 'bg-sky-500 text-stage-950 shadow-glow'
                    : 'border border-slate-700 bg-stage-900/80 text-slate-300 hover:bg-stage-800'
                }`}
              >
                <BookOpen className="h-4 w-4" />
                問題作成・管理
                <span className="rounded-full bg-black/20 px-2 py-0.5 text-xs">
                  {questions.length}問
                </span>
              </button>

              {room?.mode === 'TEAM' && (
                <button
                  type="button"
                  onClick={() => setActiveTab('teams')}
                  className={`inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-bold transition ${
                    activeTab === 'teams'
                      ? 'bg-amber-400 text-stage-950 shadow-glow-amber'
                      : 'border border-slate-700 bg-stage-900/80 text-slate-300 hover:bg-stage-800'
                  }`}
                >
                  <Users className="h-4 w-4" />
                  チーム管理
                  <span className="rounded-full bg-black/20 px-2 py-0.5 text-xs">
                    {teams.length}
                  </span>
                </button>
              )}

              <button
                type="button"
                onClick={() => setActiveTab('scoreboard')}
                className={`inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-bold transition ${
                  activeTab === 'scoreboard'
                    ? 'bg-sky-500 text-stage-950 shadow-glow'
                    : 'border border-slate-700 bg-stage-900/80 text-slate-300 hover:bg-stage-800'
                }`}
              >
                <BarChart3 className="h-4 w-4" />
                成績・表彰台・出力
              </button>
            </div>

            {/* タブ1：ライブ進行・回答グリッド（めくり＆プレビュー対応） */}
            {activeTab === 'live' && (
              <section className="quiz-card p-5 space-y-5">
                {questions.length === 0 ? (
                  <div className="rounded-2xl border border-dashed border-sky-500/40 bg-sky-500/5 p-8 text-center space-y-3">
                    <p className="text-base font-bold text-white">まだ問題が作成されていません</p>
                    <p className="text-sm text-slate-400">
                      「問題作成・管理」タブから問題を作成すると、ここから出題とリアルタイム採点が行えます。
                    </p>
                    <button
                      type="button"
                      onClick={() => setActiveTab('questions')}
                      className="quiz-btn-primary text-sm"
                    >
                      <BookOpen className="h-4 w-4" />
                      問題を作成する
                    </button>
                  </div>
                ) : (
                  <>
                    <div className="rounded-2xl border border-slate-700/80 bg-stage-950/70 p-4 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="rounded-md bg-sky-500/20 px-2.5 py-0.5 font-display text-xs font-black text-sky-300">
                            Q{currentIndex >= 0 ? currentIndex + 1 : '-'} / {questions.length}
                          </span>
                          <select
                            value={currentQuestion?.id ?? ''}
                            onChange={(e) => {
                              if (e.target.value) handleSelectQuestion(e.target.value, false);
                            }}
                            className="rounded-lg border border-slate-700 bg-stage-900 px-3 py-1.5 text-xs font-semibold text-slate-200 focus:border-sky-400 focus:outline-none"
                          >
                            {questions.map((q, idx) => (
                              <option key={q.id} value={q.id}>
                                Q{idx + 1}. {q.prompt.slice(0, 32)}
                                {q.prompt.length > 32 ? '…' : ''}
                              </option>
                            ))}
                          </select>
                        </div>

                        <div className="flex flex-wrap items-center gap-3 text-xs font-bold">
                          <span className="text-sky-300">
                            回答済: {submittedCount}/{answers.length}
                          </span>
                          <span className="text-violet-300">
                            公開済: {revealedCount}/{submittedCount}
                          </span>
                          <span className="text-emerald-300">正解: {correctCount}</span>
                        </div>
                      </div>

                      {currentQuestion && (
                        <div className="flex items-start gap-4">
                          {currentQuestion.imageUrl && (
                            <img
                              src={currentQuestion.imageUrl}
                              alt="出題画像"
                              className="h-20 w-20 shrink-0 rounded-xl border border-slate-700 object-cover bg-stage-900"
                            />
                          )}
                          <div className="space-y-2 min-w-0 flex-1">
                            <p className="text-lg font-extrabold text-white">
                              {currentQuestion.prompt}
                            </p>
                            <div className="flex flex-wrap items-center gap-2 text-xs">
                              <span className="rounded bg-emerald-500/15 border border-emerald-500/30 px-2.5 py-1 font-bold text-emerald-300">
                                正解:{' '}
                                {currentQuestion.type === 'MULTIPLE_CHOICE' &&
                                correctChoiceForCurrent
                                  ? `${correctChoiceForCurrent.label}. ${correctChoiceForCurrent.text}`
                                  : currentQuestion.correctAnswer}
                              </span>
                              {currentQuestion.type === 'FREE_TEXT' &&
                                currentQuestion.acceptedAnswers.length > 0 && (
                                  <span className="text-slate-400">
                                    別解: {currentQuestion.acceptedAnswers.join(' / ')}
                                  </span>
                                )}
                            </div>
                          </div>
                        </div>
                      )}
                    </div>

                    {/* 回答一覧ツールバー（一斉オープン・プレビュートグル） */}
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="text-sm font-bold text-slate-200">
                        {room?.mode === 'TEAM'
                          ? isAllMembersTeamMode
                            ? 'メンバー別回答一覧（正解がチームへ合算）'
                            : 'チーム回答一覧'
                          : '回答者一覧'}
                        {room?.phase === 'ANSWER_REVEAL' && (
                          <span className="ml-2 text-xs font-normal text-violet-300">
                            （カードごとに「めくる」または「一斉オープン」でモニターへ公開）
                          </span>
                        )}
                      </h3>

                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setPreviewAnswers((v) => !v)}
                          className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-bold transition ${
                            previewAnswers
                              ? 'border-sky-400/50 bg-sky-500/15 text-sky-200'
                              : 'border-slate-700 bg-stage-900 text-slate-400'
                          }`}
                        >
                          {previewAnswers ? (
                            <Eye className="h-3.5 w-3.5" />
                          ) : (
                            <EyeOff className="h-3.5 w-3.5" />
                          )}
                          {previewAnswers ? 'ホスト側プレビューON' : 'ホスト側も伏せる'}
                        </button>

                        {room?.phase === 'ANSWER_REVEAL' && currentQuestion && (
                          <button
                            type="button"
                            onClick={handleRevealAll}
                            className="inline-flex items-center gap-1.5 rounded-lg bg-violet-500 px-3 py-1.5 text-xs font-extrabold text-white hover:bg-violet-400 transition"
                          >
                            <Eye className="h-3.5 w-3.5" />
                            一斉オープン
                          </button>
                        )}
                      </div>
                    </div>

                    {/* 回答カードグリッド */}
                    {answers.length === 0 ? (
                      <div className="rounded-xl border border-dashed border-slate-700 p-8 text-center text-sm text-slate-400">
                        {room?.mode === 'TEAM'
                          ? 'チーム管理タブでチームを作成すると、ここにチームごとの回答カードが表示されます。'
                          : '参加者が入室すると、ここに回答カードがグリッド表示されます。'}
                      </div>
                    ) : (
                      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                        {answers.map((ans) => {
                          const isFocused = room?.focusedEntryId === ans.entryId;
                          const canFlip =
                            room?.phase === 'ANSWER_REVEAL' && ans.hasSubmitted && Boolean(currentQuestion);
                          const showTextOnHost = previewAnswers || ans.isRevealed;

                          const cardBorder =
                            ans.isCorrect === true
                              ? 'border-emerald-400/70 bg-emerald-500/10'
                              : ans.isCorrect === false && ans.hasSubmitted
                                ? 'border-rose-400/50 bg-rose-500/5'
                                : ans.isRevealed
                                  ? 'border-violet-400/60 bg-violet-500/5'
                                  : 'border-slate-700/70 bg-stage-950/70';

                          return (
                            <div
                              key={ans.entryId}
                              className={`rounded-2xl border p-4 flex flex-col justify-between gap-3 transition ${cardBorder} ${
                                isFocused ? 'ring-2 ring-amber-400' : ''
                              }`}
                            >
                              {/* カード上部 */}
                              <div className="flex items-start justify-between gap-2">
                                <div className="min-w-0">
                                  <div className="flex items-center gap-2">
                                    <span
                                      className={`h-2.5 w-2.5 shrink-0 rounded-full ${
                                        ans.isConnected ? 'bg-emerald-400' : 'bg-slate-600'
                                      }`}
                                    />
                                    {ans.entryType === 'PARTICIPANT' && ans.teamName && (
                                      <span
                                        className="rounded px-1.5 py-0.5 text-[10px] font-extrabold text-stage-950 shrink-0"
                                        style={{ backgroundColor: ans.teamColor ?? ans.color }}
                                      >
                                        {ans.teamName}
                                      </span>
                                    )}
                                    <span className="truncate text-sm font-extrabold text-white">
                                      {ans.displayName}
                                    </span>
                                  </div>
                                  {ans.entryType === 'TEAM' && (
                                    <p className="mt-0.5 text-[11px] text-slate-400 truncate">
                                      リーダー：{ans.leaderName ?? '未設定'}（{ans.memberCount ?? 0}名）
                                    </p>
                                  )}
                                </div>

                                <div className="flex items-center gap-1 shrink-0">
                                  {canFlip && (
                                    <button
                                      type="button"
                                      onClick={() => handleToggleReveal(ans.entryId, !ans.isRevealed)}
                                      className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-bold transition ${
                                        ans.isRevealed
                                          ? 'bg-violet-500 text-white'
                                          : 'border border-violet-400/60 bg-violet-500/15 text-violet-200 hover:bg-violet-500 hover:text-white'
                                      }`}
                                      title="モニター上でこのカードをめくる／伏せる"
                                    >
                                      {ans.isRevealed ? (
                                        <>
                                          <Eye className="h-3 w-3" />
                                          公開済
                                        </>
                                      ) : (
                                        <>
                                          <EyeOff className="h-3 w-3" />
                                          めくる
                                        </>
                                      )}
                                    </button>
                                  )}

                                  <button
                                    type="button"
                                    onClick={() => handleFocusEntry(isFocused ? null : ans.entryId)}
                                    className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-bold transition ${
                                      isFocused
                                        ? 'bg-amber-400 text-stage-950'
                                        : 'border border-slate-700 bg-stage-900 text-slate-300 hover:border-sky-400 hover:text-sky-200'
                                    }`}
                                    title="モニター＆ホスト中央に拡大表示"
                                  >
                                    <Maximize2 className="h-3 w-3" />
                                    拡大
                                  </button>
                                </div>
                              </div>

                              {/* 回答本文（個別めくりクリック対応） */}
                              <div
                                onClick={
                                  canFlip
                                    ? () => handleToggleReveal(ans.entryId, !ans.isRevealed)
                                    : undefined
                                }
                                className={`min-h-[56px] rounded-xl bg-stage-950/80 border border-slate-800/90 px-3 py-2.5 flex items-center justify-between gap-2 ${
                                  canFlip ? 'cursor-pointer hover:border-violet-400/60' : ''
                                }`}
                              >
                                {ans.hasSubmitted ? (
                                  showTextOnHost ? (
                                    <div className="w-full">
                                      {ans.selectedChoiceLabel && (
                                        <span className="mr-1.5 inline-block rounded bg-sky-500/20 px-1.5 py-0.5 font-display text-xs font-black text-sky-300">
                                          {ans.selectedChoiceLabel}
                                        </span>
                                      )}
                                      <span className="text-base font-bold text-white break-words">
                                        {ans.answerText}
                                      </span>
                                      {!ans.isRevealed && (
                                        <span className="ml-2 rounded bg-slate-800 px-1.5 py-0.5 text-[10px] font-semibold text-slate-400">
                                          モニター伏せ中
                                        </span>
                                      )}
                                    </div>
                                  ) : (
                                    <span className="text-xs font-bold text-sky-300">
                                      回答済み（プレビュー非表示）
                                    </span>
                                  )
                                ) : (
                                  <span className="text-xs font-semibold text-slate-500">未回答</span>
                                )}
                              </div>

                              {/* 正誤ワンクリック切り替え */}
                              <div className="grid grid-cols-2 gap-2">
                                <button
                                  type="button"
                                  disabled={!currentQuestion}
                                  onClick={() => handleToggleCorrect(ans.entryId, true)}
                                  className={`inline-flex items-center justify-center gap-1 rounded-xl py-1.5 text-xs font-extrabold transition ${
                                    ans.isCorrect === true
                                      ? 'bg-emerald-500 text-stage-950 shadow'
                                      : 'border border-slate-700 bg-stage-900 text-slate-300 hover:border-emerald-400/60 hover:text-emerald-200'
                                  }`}
                                >
                                  <Check className="h-3.5 w-3.5" />
                                  正解 ○
                                </button>
                                <button
                                  type="button"
                                  disabled={!currentQuestion}
                                  onClick={() => handleToggleCorrect(ans.entryId, false)}
                                  className={`inline-flex items-center justify-center gap-1 rounded-xl py-1.5 text-xs font-extrabold transition ${
                                    ans.isCorrect === false
                                      ? 'bg-rose-500 text-white shadow'
                                      : 'border border-slate-700 bg-stage-900 text-slate-300 hover:border-rose-400/60 hover:text-rose-200'
                                  }`}
                                >
                                  <X className="h-3.5 w-3.5" />
                                  不正解 ×
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </>
                )}
              </section>
            )}

            {/* タブ2：問題管理 */}
            {activeTab === 'questions' && (
              <section className="quiz-card p-5">
                <QuestionManager
                  roomId={normalizedRoomId}
                  hostToken={hostToken}
                  questions={questions}
                  currentQuestionId={room?.currentQuestionId ?? null}
                  onSelectAndStart={handleSelectQuestion}
                />
              </section>
            )}

            {/* タブ3：チーム管理 */}
            {activeTab === 'teams' && room?.mode === 'TEAM' && (
              <section className="quiz-card p-5">
                <TeamManager
                  teams={teams}
                  participants={participants}
                  teamAnswerMode={room.settings.teamAnswerMode}
                  onCreateTeam={async (name, color) => {
                    await runAction(() => createTeam(name, color));
                  }}
                  onUpdateTeam={async (teamId, updates) => {
                    await runAction(() => updateTeam(teamId, updates));
                  }}
                  onDeleteTeam={async (teamId) => {
                    await runAction(() => deleteTeam(teamId));
                  }}
                  onAssignParticipant={async (participantId, teamId) => {
                    await runAction(() => assignParticipantTeam(participantId, teamId));
                  }}
                  onSetLeader={async (teamId, participantId) => {
                    await runAction(() => setTeamLeader(teamId, participantId));
                  }}
                />
              </section>
            )}

            {/* タブ4：成績グラフ・表彰台・結果エクスポート（CSV / PNG） */}
            {activeTab === 'scoreboard' && (
              <section className="quiz-card p-5 space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="text-base font-bold text-white">
                      成績グラフ・表彰台・結果エクスポート
                    </h2>
                    <p className="text-xs text-slate-400">
                      スコア一覧CSV・全回答ログCSV（UTF-8 BOM付き）・結果PNG画像をダウンロードできます。
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {room && room.phase !== 'SCOREBOARD' && allowedTargets.includes('SCOREBOARD') && (
                      <button
                        type="button"
                        onClick={() => handlePhaseChange('SCOREBOARD')}
                        className="quiz-btn-secondary text-xs !py-2"
                      >
                        <Monitor className="h-3.5 w-3.5" />
                        モニターにグラフ投影
                      </button>
                    )}
                    {room && room.phase !== 'PODIUM' && allowedTargets.includes('PODIUM') && (
                      <button
                        type="button"
                        onClick={() => {
                          void handlePhaseChange('PODIUM');
                          setResultViewMode('podium');
                        }}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-amber-400 to-yellow-500 px-3.5 py-2 text-xs font-extrabold text-stage-950 hover:from-amber-300 hover:to-yellow-400 transition"
                      >
                        <Trophy className="h-3.5 w-3.5" />
                        最終結果発表（表彰台へ）
                      </button>
                    )}
                  </div>
                </div>

                {/* エクスポート＆表示切替操作バー */}
                <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-2xl border border-slate-700/70 bg-stage-950/60 p-3.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="inline-flex rounded-xl border border-slate-700 bg-stage-900 p-0.5">
                      <button
                        type="button"
                        onClick={() => setResultViewMode('chart')}
                        className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition ${
                          resultViewMode === 'chart'
                            ? 'bg-sky-500 text-stage-950'
                            : 'text-slate-400 hover:text-white'
                        }`}
                      >
                        <BarChart3 className="h-3.5 w-3.5" />
                        ランキンググラフ
                      </button>
                      <button
                        type="button"
                        onClick={() => setResultViewMode('podium')}
                        className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition ${
                          resultViewMode === 'podium'
                            ? 'bg-amber-400 text-stage-950'
                            : 'text-slate-400 hover:text-white'
                        }`}
                      >
                        <Award className="h-3.5 w-3.5" />
                        表彰台ビュー
                      </button>
                    </div>

                    {/* 全員回答チーム戦時：チーム順位 ↔ 個人順位（MVP）切替（モニターにも即時同期） */}
                    {isAllMembersTeamMode && (
                      <div className="inline-flex rounded-xl border border-emerald-500/40 bg-stage-900 p-0.5">
                        <button
                          type="button"
                          onClick={() =>
                            runAction(() => updateSettings({ scoreboardScope: 'TEAM' }))
                          }
                          className={`inline-flex items-center gap-1 rounded-lg px-3 py-1.5 text-xs font-bold transition ${
                            activeScoreboardScope === 'TEAM'
                              ? 'bg-amber-400 text-stage-950'
                              : 'text-slate-300 hover:text-white'
                          }`}
                        >
                          <Users className="h-3.5 w-3.5" />
                          チーム順位
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            runAction(() => updateSettings({ scoreboardScope: 'INDIVIDUAL' }))
                          }
                          className={`inline-flex items-center gap-1 rounded-lg px-3 py-1.5 text-xs font-bold transition ${
                            activeScoreboardScope === 'INDIVIDUAL'
                              ? 'bg-emerald-400 text-stage-950'
                              : 'text-slate-300 hover:text-white'
                          }`}
                        >
                          <User className="h-3.5 w-3.5" />
                          個人順位（MVP）
                        </button>
                      </div>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handleExportResultCsv('scores')}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-stage-900 px-3 py-2 text-xs font-bold text-emerald-300 hover:border-emerald-400 transition"
                    >
                      <FileSpreadsheet className="h-3.5 w-3.5" />
                      {room?.mode === 'TEAM' ? 'チームスコアCSV' : '最終スコアCSV'}
                    </button>
                    {isAllMembersTeamMode && (
                      <button
                        type="button"
                        onClick={() => handleExportResultCsv('individual-scores')}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-stage-900 px-3 py-2 text-xs font-bold text-amber-300 hover:border-amber-400 transition"
                      >
                        <FileSpreadsheet className="h-3.5 w-3.5" />
                        個人スコアCSV
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => handleExportResultCsv('answers')}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-stage-900 px-3 py-2 text-xs font-bold text-sky-300 hover:border-sky-400 transition"
                    >
                      <FileSpreadsheet className="h-3.5 w-3.5" />
                      全回答ログCSV
                    </button>
                    <button
                      type="button"
                      disabled={exportingPng}
                      onClick={handleExportResultPng}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-500 px-3 py-2 text-xs font-extrabold text-white hover:bg-indigo-400 disabled:opacity-40 transition"
                    >
                      <Camera className="h-3.5 w-3.5" />
                      {exportingPng ? 'PNG生成中...' : '結果画像（PNG）保存'}
                    </button>
                  </div>
                </div>

                {exportMessage && (
                  <p className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-3.5 py-2 text-xs font-bold text-emerald-200">
                    {exportMessage}
                  </p>
                )}

                {/* PNGキャプチャ対象エリア */}
                <div
                  ref={exportCaptureRef}
                  className="rounded-2xl border border-slate-800 bg-stage-950 p-5 space-y-4"
                >
                  <div className="flex items-center justify-between border-b border-slate-800 pb-3">
                    <div>
                      <p className="text-[11px] font-bold uppercase tracking-widest text-sky-400">
                        QUIZ LIVE ARENA —{' '}
                        {activeScoreboardScope === 'INDIVIDUAL'
                          ? 'INDIVIDUAL MVP RANKING'
                          : 'FINAL REPORT'}
                      </p>
                      <h3 className="text-lg font-black text-white">{room?.title}</h3>
                    </div>
                    <span className="text-xs text-slate-400">
                      ROOM {normalizedRoomId} • {modeDisplayLabel}
                    </span>
                  </div>

                  {resultViewMode === 'podium' ? (
                    <PodiumStage
                      entries={displayedScoreboard}
                      instant
                      enableConfetti={false}
                      heading={
                        activeScoreboardScope === 'INDIVIDUAL'
                          ? '個人MVP・表彰台！'
                          : '表彰台・最終結果！'
                      }
                    />
                  ) : (
                    <ScoreboardChart
                      entries={displayedScoreboard}
                      title={
                        activeScoreboardScope === 'INDIVIDUAL'
                          ? '個人累計正解数ランキング（MVP順位）'
                          : room?.mode === 'TEAM'
                            ? 'チーム累計正解数ランキング'
                            : '累計正解数ランキング（順位順）'
                      }
                    />
                  )}
                </div>
              </section>
            )}
          </main>

          {/* 右サイドバー：参加QRコード＆参加者一覧（強制退出対応） */}
          <aside className="lg:col-span-4 space-y-5">
            {/* スマホ参加用QRコード */}
            <section className="quiz-card p-5 space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-bold text-white flex items-center gap-2">
                  <Smartphone className="h-4 w-4 text-sky-400" />
                  スマホ参加用QRコード
                </h2>
                <a
                  href={`/play/${normalizedRoomId}`}
                  target="_blank"
                  rel="noreferrer"
                  className="text-xs font-semibold text-sky-300 hover:underline flex items-center gap-1"
                >
                  別タブで参加テスト
                  <ExternalLink className="h-3 w-3" />
                </a>
              </div>

              <div className="flex flex-col items-center rounded-2xl bg-white p-5 space-y-2">
                <QRCodeSVG value={playUrl} size={204} level="M" />
                <p className="font-display text-xl font-black tracking-[0.22em] text-stage-950">
                  {normalizedRoomId}
                </p>
              </div>

              <div className="space-y-2">
                <p className="break-all rounded-lg bg-stage-950/80 px-3 py-2 font-mono text-xs text-slate-300 border border-slate-800">
                  {playUrl}
                </p>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => handleCopy('play', playUrl)}
                    className="quiz-btn-secondary text-xs !px-3"
                  >
                    {copiedTarget === 'play' ? (
                      <>
                        <Check className="h-3.5 w-3.5 text-emerald-400" />
                        コピー済み
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5" />
                        参加URLコピー
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleCopy('monitor', monitorUrl)}
                    className="quiz-btn-secondary text-xs !px-3"
                  >
                    {copiedTarget === 'monitor' ? (
                      <>
                        <Check className="h-3.5 w-3.5 text-emerald-400" />
                        コピー済み
                      </>
                    ) : (
                      <>
                        <Monitor className="h-3.5 w-3.5" />
                        投影URLコピー
                      </>
                    )}
                  </button>
                </div>

                {/* 複数人運営用：運営QRコード表示 & 運営URLコピー */}
                <div className="pt-2 border-t border-slate-800/80 space-y-2">
                  <p className="text-[11px] font-bold text-amber-300 flex items-center gap-1.5">
                    <ShieldCheck className="h-3.5 w-3.5" />
                    複数人で運営（共同ホスト招待）
                  </p>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setShowHostQrModal(true)}
                      className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-amber-400/50 bg-amber-500/15 px-3 py-2 text-xs font-extrabold text-amber-200 hover:bg-amber-500/25 transition"
                    >
                      <QrCode className="h-3.5 w-3.5" />
                      運営用QRを表示
                    </button>
                    <button
                      type="button"
                      onClick={() => handleCopy('host', hostHandoverUrl)}
                      className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-amber-400/35 bg-stage-900 px-3 py-2 text-xs font-bold text-amber-200 hover:border-amber-400 transition"
                    >
                      {copiedTarget === 'host' ? (
                        <>
                          <Check className="h-3.5 w-3.5 text-emerald-400" />
                          コピー済み
                        </>
                      ) : (
                        <>
                          <KeyRound className="h-3.5 w-3.5" />
                          運営URLコピー
                        </>
                      )}
                    </button>
                  </div>
                </div>
              </div>
            </section>

            {/* 参加者リスト（強制退出対応） */}
            <section className="quiz-card p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-bold text-white flex items-center gap-2">
                  <Users className="h-4 w-4 text-amber-400" />
                  参加者一覧
                </h2>
                <span className="rounded-full bg-stage-800 px-2.5 py-0.5 text-xs font-bold text-sky-300">
                  {participants.filter((p) => p.isConnected).length} / {participants.length} 接続中
                </span>
              </div>

              {participants.length > 0 ? (
                <ul className="space-y-2 max-h-80 overflow-y-auto pr-1">
                  {participants.map((p) => {
                    const team = p.teamId ? teams.find((t) => t.id === p.teamId) : null;
                    const isLeader = Boolean(
                      !isAllMembersTeamMode && team && team.leaderParticipantId === p.id
                    );

                    return (
                      <li
                        key={p.id}
                        className="flex items-center justify-between gap-2 rounded-xl border border-slate-700/60 bg-stage-950/70 px-3 py-2.5"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span
                              className={`h-2.5 w-2.5 shrink-0 rounded-full ${
                                p.isConnected ? 'bg-emerald-400' : 'bg-slate-600'
                              }`}
                              title={p.isConnected ? '接続中' : 'オフライン'}
                            />
                            <span className="truncate text-sm font-semibold text-slate-100">
                              {p.displayName}
                            </span>
                            {isLeader && (
                              <Crown className="h-3.5 w-3.5 text-amber-300 shrink-0" />
                            )}
                          </div>
                          {room?.mode === 'TEAM' && (
                            <p className="mt-0.5 text-[11px] text-slate-400 truncate">
                              {team ? team.name : '未所属'}
                            </p>
                          )}
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          {(room?.mode === 'INDIVIDUAL' || isAllMembersTeamMode) && (
                            <span className="rounded-md bg-stage-800 px-2 py-0.5 font-display text-xs font-bold text-sky-300">
                              {p.correctCount}問
                            </span>
                          )}
                          <button
                            type="button"
                            onClick={() => handleKick(p.id, p.displayName)}
                            className="rounded-lg border border-slate-700 p-1.5 text-slate-400 hover:border-rose-500/60 hover:bg-rose-500/15 hover:text-rose-300 transition"
                            title="このメンバーを強制退出させる"
                          >
                            <UserX className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <p className="rounded-xl border border-dashed border-slate-700 p-4 text-center text-xs text-slate-400">
                  QRコードまたはルームコードから参加者が入室すると、ここにリアルタイム表示されます。
                </p>
              )}
            </section>
          </aside>
        </div>
      </div>

      {/* スマホ幅専用：片手操作用 固定進行ボトムバー */}
      {room && (
        <div className="sm:hidden fixed bottom-0 inset-x-0 z-40 border-t border-slate-700/90 bg-stage-950/95 backdrop-blur-md px-4 py-3 flex items-center justify-between gap-2.5 shadow-2xl">
          <div className="min-w-0">
            <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
              {ROOM_PHASE_META[room.phase].shortLabel} • 回答 {submittedCount}/{answers.length}
            </p>
            <p className="truncate text-xs font-bold text-white">
              {currentQuestion ? `Q${currentIndex + 1}. ${currentQuestion.prompt}` : room.title}
            </p>
          </div>
          <div className="shrink-0 flex items-center gap-1.5">
            {room.phase === 'LOBBY' && (
              <button
                type="button"
                disabled={busy || questions.length === 0}
                onClick={() => handlePhaseChange('QUESTION_ACTIVE')}
                className="rounded-xl bg-emerald-500 px-3.5 py-2.5 text-xs font-extrabold text-stage-950 disabled:opacity-40"
              >
                出題開始
              </button>
            )}
            {room.phase === 'QUESTION_ACTIVE' && (
              <button
                type="button"
                disabled={busy}
                onClick={() => handlePhaseChange('ANSWER_CLOSED')}
                className="rounded-xl bg-amber-400 px-3.5 py-2.5 text-xs font-extrabold text-stage-950 disabled:opacity-40"
              >
                締め切り
              </button>
            )}
            {room.phase === 'ANSWER_CLOSED' && (
              <button
                type="button"
                disabled={busy}
                onClick={() => handlePhaseChange('ANSWER_REVEAL')}
                className="rounded-xl bg-violet-500 px-3.5 py-2.5 text-xs font-extrabold text-white disabled:opacity-40"
              >
                回答公開へ
              </button>
            )}
            {room.phase === 'ANSWER_REVEAL' && (
              <>
                <button
                  type="button"
                  disabled={busy || !currentQuestion}
                  onClick={handleRevealAll}
                  className="rounded-xl bg-sky-400 px-3 py-2.5 text-xs font-extrabold text-stage-950 disabled:opacity-40"
                >
                  一斉開く
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => handlePhaseChange('CORRECT_REVEAL')}
                  className="rounded-xl bg-rose-500 px-3 py-2.5 text-xs font-extrabold text-white disabled:opacity-40"
                >
                  正解発表
                </button>
              </>
            )}
            {room.phase === 'CORRECT_REVEAL' && (
              nextQuestion ? (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => handleSelectQuestion(nextQuestion.id, true)}
                  className="rounded-xl bg-emerald-500 px-3.5 py-2.5 text-xs font-extrabold text-stage-950 disabled:opacity-40"
                >
                  次の問題へ
                </button>
              ) : (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    void handlePhaseChange('PODIUM');
                    setActiveTab('scoreboard');
                    setResultViewMode('podium');
                  }}
                  className="rounded-xl bg-amber-400 px-3.5 py-2.5 text-xs font-extrabold text-stage-950 disabled:opacity-40"
                >
                  表彰台へ
                </button>
              )
            )}
            {room.phase === 'SCOREBOARD' && (
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  nextQuestion
                    ? handleSelectQuestion(nextQuestion.id, true)
                    : handlePhaseChange('PODIUM')
                }
                className="rounded-xl bg-amber-400 px-3.5 py-2.5 text-xs font-extrabold text-stage-950 disabled:opacity-40"
              >
                {nextQuestion ? '次の問題へ' : '表彰台へ'}
              </button>
            )}
          </div>
        </div>
      )}

      {/* 運営スタッフ招待用（共同ホスト）QRコードモーダル */}
      {showHostQrModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-stage-950/85 backdrop-blur-md p-4"
          onClick={() => setShowHostQrModal(false)}
        >
          <div
            className="quiz-card relative w-full max-w-md border-2 border-amber-400/70 p-6 space-y-5 text-center"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => setShowHostQrModal(false)}
              className="absolute right-4 top-4 rounded-xl border border-slate-700 bg-stage-800 p-2 text-slate-300 hover:bg-stage-700 hover:text-white"
              aria-label="閉じる"
            >
              <X className="h-4 w-4" />
            </button>

            <div className="space-y-2">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-rose-400/60 bg-rose-500/20 px-3 py-1 text-xs font-extrabold text-rose-200">
                <AlertTriangle className="h-3.5 w-3.5" />
                運営スタッフ専用（回答者に見せないでください）
              </span>
              <h2 className="text-xl font-black text-white">共同ホスト招待用 QRコード</h2>
              <p className="text-xs text-slate-300 leading-relaxed">
                他の運営スタッフのスマホ・タブレット・PCでこのQRコードを読み取ると、
                同じルームのホスト操作画面が開き、問題編集・進行・採点をリアルタイム分担できます。
              </p>
            </div>

            <div className="inline-flex flex-col items-center rounded-2xl bg-white p-5 space-y-2 shadow-2xl">
              <QRCodeSVG value={hostHandoverUrl} size={220} level="M" />
              <span className="rounded-md bg-amber-400 px-3 py-0.5 font-display text-sm font-black tracking-widest text-stage-950">
                HOST / {normalizedRoomId}
              </span>
            </div>

            <div className="space-y-2.5">
              <button
                type="button"
                onClick={() => handleCopy('host', hostHandoverUrl)}
                className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-amber-400 px-4 py-3 text-sm font-extrabold text-stage-950 hover:bg-amber-300 transition"
              >
                {copiedTarget === 'host' ? (
                  <>
                    <Check className="h-4 w-4" />
                    運営用URLをコピーしました
                  </>
                ) : (
                  <>
                    <Copy className="h-4 w-4" />
                    運営用URLをコピーする
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={() => setShowHostQrModal(false)}
                className="quiz-btn-secondary w-full text-sm"
              >
                閉じる
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 回答の拡大表示（ピックアップ）モーダル */}
      {snapshot?.focusedAnswer && (
        <FocusedAnswerModal
          answer={snapshot.focusedAnswer}
          onClose={() => handleFocusEntry(null)}
          onToggleCorrect={(isCorrect) =>
            handleToggleCorrect(snapshot.focusedAnswer!.entryId, isCorrect)
          }
        />
      )}
    </div>
  );
}
