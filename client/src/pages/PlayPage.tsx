import { FormEvent, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  AlertTriangle,
  BarChart3,
  Check,
  CheckCircle2,
  Clock,
  Crown,
  Eye,
  Home,
  Lock,
  Send,
  Sparkles,
  UserCheck,
  Users,
  X,
  XCircle,
  ZoomIn,
} from 'lucide-react';
import type { StoredParticipantSession } from '@shared/types';
import { ConnectionBadge } from '@/components/ConnectionBadge';
import { CountdownTimer } from '@/components/CountdownTimer';
import { PhaseBadge } from '@/components/PhaseBadge';
import { PodiumStage } from '@/components/PodiumStage';
import { ScoreboardChart } from '@/components/ScoreboardChart';
import { useTimerExpired } from '@/hooks/useCountdown';
import { useRoomSocket } from '@/hooks/useRoomSocket';
import { getRoomPublicInfoApi, joinRoomApi } from '@/lib/api';
import {
  clearParticipantSession,
  loadLastDisplayName,
  loadParticipantSession,
  saveParticipantSession,
} from '@/lib/storage';

/**
 * 回答者画面（/play/:roomId）
 * - スマートフォン縦画面・片手操作に最適化
 * - { roomId, participantId, sessionToken, nickname } を localStorage へ保存し自動復帰
 * - 制限時間カウントダウン＆タイムアップ時自動ロック
 * - チーム戦（ロビーでのチーム選択、リーダー専用回答権限、メンバー閲覧専用モード、即時リーダー交代対応）
 * - 強制退出通知＆セッションクリア
 */
export function PlayPage() {
  const { roomId = '' } = useParams();
  const navigate = useNavigate();
  const normalizedRoomId = roomId.toUpperCase();

  const [session, setSession] = useState<StoredParticipantSession | null>(() =>
    loadParticipantSession(normalizedRoomId)
  );
  const [displayName, setDisplayName] = useState<string>(
    () => loadParticipantSession(normalizedRoomId)?.nickname || loadLastDisplayName()
  );
  const [roomTitle, setRoomTitle] = useState<string>('');
  const [roomNotFound, setRoomNotFound] = useState<string | null>(null);
  const [joining, setJoining] = useState(false);
  const [joinError, setJoinError] = useState<string | null>(null);

  // 回答入力状態
  const [answerDraft, setAnswerDraft] = useState('');
  const [selectedChoiceId, setSelectedChoiceId] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submitMessage, setSubmitMessage] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [teamSelectError, setTeamSelectError] = useState<string | null>(null);
  const [showScoreboardDrawer, setShowScoreboardDrawer] = useState(false);
  const [playerScoreTab, setPlayerScoreTab] = useState<'TEAM' | 'INDIVIDUAL'>('TEAM');
  const [zoomedImageUrl, setZoomedImageUrl] = useState<string | null>(null);

  // ルーム存在確認
  useEffect(() => {
    if (!normalizedRoomId) return;
    getRoomPublicInfoApi(normalizedRoomId)
      .then((info) => {
        setRoomTitle(info.room.title);
        setRoomNotFound(null);
      })
      .catch((err) => {
        setRoomNotFound(err instanceof Error ? err.message : 'ルームが見つかりません。');
      });
  }, [normalizedRoomId]);

  const { snapshot, status, error, kickedReason, selectTeam, submitAnswer } = useRoomSocket({
    roomId: normalizedRoomId,
    role: 'PLAYER',
    sessionToken: session?.sessionToken ?? null,
    enabled: Boolean(normalizedRoomId && session?.sessionToken && !roomNotFound),
  });

  // 強制退出通知を受信したらセッションをクリアしてトップページへ通知付き遷移
  useEffect(() => {
    if (!kickedReason) return;
    clearParticipantSession(normalizedRoomId);
    setSession(null);
    navigate('/', { replace: true, state: { notice: kickedReason } });
  }, [kickedReason, normalizedRoomId, navigate]);

  // 復帰後に最新セッション情報を localStorage へ補完保存 / 無効セッション時はクリア
  useEffect(() => {
    if (!snapshot || !session || kickedReason) return;
    if (!snapshot.self) {
      clearParticipantSession(normalizedRoomId);
      setSession(null);
      return;
    }
    if (
      session.participantId !== snapshot.self.participant.id ||
      session.nickname !== snapshot.self.participant.displayName
    ) {
      const updated: StoredParticipantSession = {
        roomId: normalizedRoomId,
        participantId: snapshot.self.participant.id,
        sessionToken: session.sessionToken,
        nickname: snapshot.self.participant.displayName,
      };
      saveParticipantSession(updated);
      setSession(updated);
    }
  }, [snapshot, session, kickedReason, normalizedRoomId]);

  // 問題切替やリロード復帰時に自分の既存回答をフォームへ同期
  const currentQuestionId = snapshot?.currentQuestion?.id ?? null;
  const myAnswerId = snapshot?.self?.myAnswer?.id ?? null;
  const myAnswerText = snapshot?.self?.myAnswer?.answerText ?? '';
  const myChoiceId = snapshot?.self?.myAnswer?.selectedChoiceId ?? null;

  useEffect(() => {
    setSubmitMessage(null);
    setSubmitError(null);
    if (myAnswerId) {
      setAnswerDraft(myAnswerText);
      setSelectedChoiceId(myChoiceId);
    } else {
      setAnswerDraft('');
      setSelectedChoiceId(null);
    }
  }, [currentQuestionId, myAnswerId, myAnswerText, myChoiceId]);

  const room = snapshot?.room;
  const isTimerExpired = useTimerExpired(
    room?.questionEndsAt,
    snapshot?.serverTime,
    room?.phase === 'QUESTION_ACTIVE'
  );

  async function handleJoin(e: FormEvent) {
    e.preventDefault();
    const cleanName = displayName.trim();
    if (!cleanName) {
      setJoinError('ニックネームを入力してください。');
      return;
    }

    setJoining(true);
    setJoinError(null);
    try {
      const res = await joinRoomApi(normalizedRoomId, {
        displayName: cleanName,
        sessionToken: session?.sessionToken,
      });
      const nextSession: StoredParticipantSession = {
        roomId: res.room.id,
        participantId: res.participant.id,
        sessionToken: res.sessionToken,
        nickname: res.participant.displayName,
      };
      saveParticipantSession(nextSession);
      setSession(nextSession);
    } catch (err) {
      setJoinError(err instanceof Error ? err.message : '参加に失敗しました。');
    } finally {
      setJoining(false);
    }
  }

  async function handleSelectTeam(teamId: string) {
    setTeamSelectError(null);
    const res = await selectTeam(teamId);
    if (!res.ok) {
      setTeamSelectError(res.error ?? 'チームの選択に失敗しました。');
    }
  }

  async function handleSubmitTextAnswer(e: FormEvent) {
    e.preventDefault();
    if (!snapshot?.currentQuestion || !answerDraft.trim() || isTimerExpired) return;
    setSubmitting(true);
    setSubmitError(null);
    setSubmitMessage(null);
    const res = await submitAnswer({
      questionId: snapshot.currentQuestion.id,
      answerText: answerDraft.trim(),
    });
    setSubmitting(false);
    if (res.ok) {
      setSubmitMessage('回答を送信しました！');
    } else {
      setSubmitError(res.error ?? '送信に失敗しました。');
    }
  }

  async function handleSubmitChoiceAnswer() {
    if (!snapshot?.currentQuestion || !selectedChoiceId || isTimerExpired) return;
    const choice = snapshot.currentQuestion.choices.find((c) => c.id === selectedChoiceId);
    if (!choice) return;
    setSubmitting(true);
    setSubmitError(null);
    setSubmitMessage(null);
    const res = await submitAnswer({
      questionId: snapshot.currentQuestion.id,
      answerText: choice.text,
      selectedChoiceId: choice.id,
    });
    setSubmitting(false);
    if (res.ok) {
      setSubmitMessage(`選択肢 ${choice.label} で回答を送信しました！`);
    } else {
      setSubmitError(res.error ?? '送信に失敗しました。');
    }
  }

  if (roomNotFound) {
    return (
      <div className="min-h-screen flex items-center justify-center px-5">
        <div className="quiz-card w-full max-w-md p-6 text-center space-y-4">
          <h1 className="text-xl font-extrabold text-rose-300">ルームが見つかりません</h1>
          <p className="text-sm text-slate-300">{roomNotFound}</p>
          <Link to="/" className="quiz-btn-primary w-full py-3.5">
            <Home className="h-5 w-5" />
            トップへ戻る
          </Link>
        </div>
      </div>
    );
  }

  // 未参加（ニックネーム入力画面）
  if (!session) {
    return (
      <div className="min-h-screen flex flex-col justify-center px-5 py-8">
        <div className="mx-auto w-full max-w-md quiz-card p-6 sm:p-7 space-y-6">
          <div className="text-center space-y-2">
            <span className="inline-block rounded-full border border-amber-400/40 bg-amber-500/10 px-3 py-1 font-display text-sm font-bold tracking-widest text-amber-300">
              ROOM {normalizedRoomId}
            </span>
            <h1 className="text-2xl font-black text-white">{roomTitle || 'クイズ大会へ参加'}</h1>
            <p className="text-sm text-slate-400">
              スクリーンに表示されるニックネームを入力してください（ログイン不要）
            </p>
          </div>

          <form onSubmit={handleJoin} className="space-y-4">
            <div>
              <label className="mb-1.5 block text-sm font-bold text-slate-200">ニックネーム</label>
              <input
                type="text"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder="例：たろう"
                maxLength={24}
                autoFocus
                className="quiz-input py-4 text-lg"
              />
            </div>

            {joinError && (
              <p className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-3.5 py-2.5 text-sm text-rose-200">
                {joinError}
              </p>
            )}

            <button
              type="submit"
              disabled={joining}
              className="quiz-btn-primary w-full min-h-[54px] text-lg"
            >
              <UserCheck className="h-5 w-5" />
              {joining ? '参加中...' : 'この名前で参加する'}
            </button>
          </form>
        </div>
      </div>
    );
  }

  const self = snapshot?.self;
  const currentQuestion = snapshot?.currentQuestion;
  const myAnswer = self?.myAnswer ?? null;
  const hasSubmitted = Boolean(myAnswer);
  const canEdit = Boolean(room?.settings.allowAnswerEditBeforeClose);
  const isTeamMode = room?.mode === 'TEAM';
  const isAllMembersTeamMode = isTeamMode && room?.settings.teamAnswerMode === 'ALL_MEMBERS';
  const canViewRanking = Boolean(room?.settings.allowPlayersViewRanking);
  const myTeam = self?.team ?? null;
  const isLeader = isTeamMode ? Boolean(self?.isTeamLeader) : true;
  const isViewerOnly = isTeamMode && !isAllMembersTeamMode && Boolean(myTeam) && !isLeader;
  const isInputLocked = (hasSubmitted && !canEdit) || isTimerExpired;

  useEffect(() => {
    if (!canViewRanking && showScoreboardDrawer) {
      setShowScoreboardDrawer(false);
    }
  }, [canViewRanking, showScoreboardDrawer]);

  const myScoreEntry = canViewRanking
    ? snapshot?.scoreboard.find((e) => e.entryId === self?.entryId)
    : undefined;
  const myIndividualEntry =
    canViewRanking && isAllMembersTeamMode
      ? snapshot?.individualScoreboard?.find((e) => e.entryId === self?.participant.id)
      : undefined;
  const activePlayerScoreScope = isAllMembersTeamMode ? playerScoreTab : 'TEAM';
  const playerDisplayedScoreboard =
    activePlayerScoreScope === 'INDIVIDUAL'
      ? (snapshot?.individualScoreboard ?? [])
      : (snapshot?.scoreboard ?? []);
  const playerHighlightId =
    activePlayerScoreScope === 'INDIVIDUAL'
      ? (self?.participant.id ?? null)
      : (self?.entryId ?? null);

  const correctChoice =
    currentQuestion &&
    currentQuestion.type === 'MULTIPLE_CHOICE' &&
    currentQuestion.correctAnswer
      ? currentQuestion.choices.find((c) => c.id === currentQuestion.correctAnswer)
      : null;

  return (
    <div className="min-h-screen flex flex-col justify-between px-4 py-4 max-w-lg mx-auto">
      {/* スマホ上部ステータスバー */}
      <header className="quiz-card p-3.5 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              {self && (
                <span
                  className="h-3 w-3 shrink-0 rounded-full"
                  style={{ backgroundColor: myTeam?.color ?? self.participant.avatarColor }}
                />
              )}
              <p className="truncate text-sm font-extrabold text-white">
                {self?.participant.displayName ?? session.nickname}
              </p>
              {isTeamMode && myTeam && (
                <span
                  className="rounded-md px-1.5 py-0.5 text-[10px] font-extrabold text-stage-950 shrink-0"
                  style={{ backgroundColor: myTeam.color }}
                >
                  {myTeam.name}
                </span>
              )}
            </div>
            <p className="text-[11px] text-slate-400">
              ROOM <span className="font-mono font-bold text-amber-300">{normalizedRoomId}</span>
              {myScoreEntry && (
                <span className="ml-2 text-sky-300 font-semibold">
                  {isTeamMode ? 'チーム' : '現在'} {myScoreEntry.rank}位（{myScoreEntry.correctCount}
                  問）
                </span>
              )}
              {myIndividualEntry && (
                <span className="ml-1.5 text-emerald-300 font-semibold">
                  / 個人 {myIndividualEntry.rank}位（{myIndividualEntry.correctCount}問）
                </span>
              )}
            </p>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <ConnectionBadge status={status} />
          </div>
        </div>

        {/* チーム戦の権限・ルールバッジ */}
        {isTeamMode && myTeam && (
          <div
            className={`flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-bold ${
              isAllMembersTeamMode
                ? 'border border-emerald-400/50 bg-emerald-500/15 text-emerald-200'
                : isLeader
                  ? 'border border-amber-400/50 bg-amber-500/15 text-amber-200'
                  : 'border border-sky-400/40 bg-sky-500/10 text-sky-200'
            }`}
          >
            {isAllMembersTeamMode ? (
              <>
                <Users className="h-3.5 w-3.5 text-emerald-300 shrink-0" />
                <span>全員回答モード（あなたの正解が {myTeam.name} に加算）</span>
              </>
            ) : isLeader ? (
              <>
                <Crown className="h-3.5 w-3.5 text-amber-300 shrink-0" />
                <span>あなたが回答リーダーです（{myTeam.name}）</span>
              </>
            ) : (
              <>
                <Eye className="h-3.5 w-3.5 text-sky-300 shrink-0" />
                <span>
                  閲覧専用（リーダー：{self?.teamLeaderName ?? '未設定'}さんが回答します）
                </span>
              </>
            )}
          </div>
        )}

        <div className="flex items-center justify-between gap-2 pt-1 border-t border-slate-800/90">
          {room ? <PhaseBadge phase={room.phase} size="sm" /> : <span />}
          {canViewRanking && (
            <button
              type="button"
              onClick={() => setShowScoreboardDrawer((prev) => !prev)}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition ${
                showScoreboardDrawer
                  ? 'bg-sky-500 text-stage-950'
                  : 'border border-slate-700 bg-stage-800 text-slate-200 hover:bg-stage-700'
              }`}
            >
              <BarChart3 className="h-3.5 w-3.5" />
              {showScoreboardDrawer ? 'クイズ画面へ戻る' : '成績グラフを見る'}
            </button>
          )}
        </div>
      </header>

      {/* メイン領域 */}
      <main className="flex-1 flex flex-col justify-center py-5 space-y-4">
        {error && (
          <div className="rounded-xl border border-rose-500/40 bg-rose-500/15 px-4 py-3 text-sm text-rose-200">
            {error}
          </div>
        )}

        {/* 成績グラフオーバーレイ（ホスト許可時のみ） */}
        {canViewRanking && showScoreboardDrawer && snapshot ? (
          <section className="quiz-card p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-black text-white">現在の成績グラフ</h2>
              <button
                type="button"
                onClick={() => setShowScoreboardDrawer(false)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            {isAllMembersTeamMode && (
              <div className="grid grid-cols-2 gap-1.5 rounded-xl border border-slate-700 bg-stage-950 p-1">
                <button
                  type="button"
                  onClick={() => setPlayerScoreTab('TEAM')}
                  className={`rounded-lg py-2 text-xs font-extrabold transition ${
                    activePlayerScoreScope === 'TEAM'
                      ? 'bg-amber-400 text-stage-950'
                      : 'text-slate-300 hover:text-white'
                  }`}
                >
                  チーム順位
                </button>
                <button
                  type="button"
                  onClick={() => setPlayerScoreTab('INDIVIDUAL')}
                  className={`rounded-lg py-2 text-xs font-extrabold transition ${
                    activePlayerScoreScope === 'INDIVIDUAL'
                      ? 'bg-emerald-400 text-stage-950'
                      : 'text-slate-300 hover:text-white'
                  }`}
                >
                  個人順位（MVP）
                </button>
              </div>
            )}
            <ScoreboardChart
              entries={playerDisplayedScoreboard}
              highlightEntryId={playerHighlightId}
              compact
              title={
                activePlayerScoreScope === 'INDIVIDUAL'
                  ? '個人累計正解数ランキング'
                  : isTeamMode
                    ? 'チーム累計正解数ランキング'
                    : '累計正解数ランキング（順位順）'
              }
            />
          </section>
        ) : !room ? (
          <div className="quiz-card p-8 text-center">
            <p className="text-base font-bold text-sky-300 animate-pulse">
              ルーム状態を読み込み中...
            </p>
          </div>
        ) : room.phase === 'LOBBY' ? (
          <div className="quiz-card p-6 space-y-5">
            <div className="text-center space-y-2">
              <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-sky-500/20 text-sky-300">
                {isTeamMode ? <Users className="h-7 w-7" /> : <Sparkles className="h-7 w-7" />}
              </div>
              <h2 className="text-2xl font-black text-white">
                {isTeamMode ? '所属チームを選択' : 'エントリー完了！'}
              </h2>
              <p className="text-xs text-slate-300 leading-relaxed">
                {isTeamMode
                  ? isAllMembersTeamMode
                    ? '参加するチームをタップして選んでください。全員が各自で回答し、正解がすべてチームの得点に加算されます。'
                    : '参加するチームをタップして選んでください。最初にチームに入った人が自動的に回答リーダーになります。'
                  : '出題者が問題を開始するまでこのままお待ちください。リロードしても自動復帰します。'}
              </p>
            </div>

            {/* チーム戦ロビー：スマホからチーム選択 */}
            {isTeamMode && snapshot && (
              <div className="space-y-2.5">
                {snapshot.teams.length === 0 ? (
                  <p className="rounded-xl border border-dashed border-slate-700 p-4 text-center text-xs text-slate-400">
                    出題者がチームを作成するのを待っています...
                  </p>
                ) : (
                  snapshot.teams.map((team) => {
                    const members = snapshot.participants.filter((p) => p.teamId === team.id);
                    const isMine = myTeam?.id === team.id;
                    return (
                      <button
                        key={team.id}
                        type="button"
                        onClick={() => handleSelectTeam(team.id)}
                        className={`w-full rounded-2xl border-2 p-4 text-left transition active:scale-[0.99] ${
                          isMine
                            ? 'bg-stage-800/95 shadow-lg'
                            : 'border-slate-700 bg-stage-950/80 hover:border-slate-500'
                        }`}
                        style={isMine ? { borderColor: team.color } : undefined}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2.5 min-w-0">
                            <span
                              className="h-3.5 w-3.5 shrink-0 rounded-full"
                              style={{ backgroundColor: team.color }}
                            />
                            <span className="truncate text-base font-extrabold text-white">
                              {team.name}
                            </span>
                          </div>
                          <span
                            className={`rounded-full px-2.5 py-0.5 text-[11px] font-extrabold shrink-0 ${
                              isMine
                                ? 'bg-emerald-500 text-stage-950'
                                : 'bg-stage-800 text-slate-300'
                            }`}
                          >
                            {isMine ? '所属中' : `${members.length}名`}
                          </span>
                        </div>

                        {members.length > 0 && (
                          <div className="mt-2.5 flex flex-wrap gap-1.5">
                            {members.map((m) => (
                              <span
                                key={m.id}
                                className={`inline-flex items-center gap-1 rounded-lg px-2 py-0.5 text-xs font-semibold ${
                                  !isAllMembersTeamMode && team.leaderParticipantId === m.id
                                    ? 'bg-amber-400/20 text-amber-200'
                                    : 'bg-stage-900 text-slate-300'
                                }`}
                              >
                                {!isAllMembersTeamMode && team.leaderParticipantId === m.id && (
                                  <Crown className="h-3 w-3 text-amber-300" />
                                )}
                                {m.displayName}
                              </span>
                            ))}
                          </div>
                        )}
                      </button>
                    );
                  })
                )}

                {teamSelectError && (
                  <p className="rounded-xl border border-rose-500/40 bg-rose-500/15 px-3 py-2 text-center text-xs text-rose-200">
                    {teamSelectError}
                  </p>
                )}
              </div>
            )}

            <div className="rounded-xl bg-stage-950/70 p-3 text-center text-xs text-slate-400">
              現在の参加者：{snapshot?.participants.length ?? 0} 名
            </div>
          </div>
        ) : room.phase === 'QUESTION_ACTIVE' ? (
          <div className="quiz-card p-5 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-emerald-300 font-bold text-sm">
                <Clock className="h-4 w-4" />
                Q{(room.currentQuestionIndex ?? 0) + 1} 出題中
              </span>
              <CountdownTimer
                startedAt={room.questionStartedAt}
                endsAt={room.questionEndsAt}
                serverTime={snapshot?.serverTime}
                isActive
                size="sm"
              />
            </div>

            {currentQuestion ? (
              <>
                <p className="text-xl font-black text-white leading-relaxed">
                  {currentQuestion.prompt}
                </p>

                {currentQuestion.imageUrl && (
                  <button
                    type="button"
                    onClick={() => setZoomedImageUrl(currentQuestion.imageUrl)}
                    className="group relative w-full overflow-hidden rounded-2xl border border-slate-700 bg-stage-950/90"
                  >
                    <img
                      src={currentQuestion.imageUrl}
                      alt="問題画像（タップで拡大）"
                      className="mx-auto max-h-56 w-full object-contain"
                    />
                    <span className="absolute bottom-2 right-2 inline-flex items-center gap-1 rounded-lg bg-stage-950/80 px-2.5 py-1 text-[11px] font-bold text-sky-200 border border-slate-700">
                      <ZoomIn className="h-3.5 w-3.5" />
                      タップで拡大
                    </span>
                  </button>
                )}

                {/* チーム戦：未所属の場合 */}
                {isTeamMode && !myTeam ? (
                  <div className="rounded-2xl border border-amber-400/50 bg-amber-500/10 p-5 text-center space-y-2">
                    <AlertTriangle className="mx-auto h-8 w-8 text-amber-300" />
                    <p className="text-sm font-bold text-amber-100">チームに未所属です</p>
                    <p className="text-xs text-slate-300">
                      出題者にチームへの配属をお願いしてください。
                    </p>
                  </div>
                ) : isViewerOnly ? (
                  /* チーム戦：メンバー閲覧専用モード（誤操作防止で回答ボタン非表示） */
                  <div className="space-y-4">
                    {currentQuestion.type === 'MULTIPLE_CHOICE' && (
                      <div className="space-y-2">
                        {currentQuestion.choices.map((choice) => {
                          const isTeamSelected = myAnswer?.selectedChoiceId === choice.id;
                          return (
                            <div
                              key={choice.id}
                              className={`w-full rounded-2xl border px-4 py-3 flex items-center gap-3 ${
                                isTeamSelected
                                  ? 'border-sky-400 bg-sky-500/20 text-white'
                                  : 'border-slate-700/80 bg-stage-950/60 text-slate-300'
                              }`}
                            >
                              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-stage-800 font-display text-base font-black text-sky-300">
                                {choice.label}
                              </span>
                              <span className="text-sm font-bold">{choice.text}</span>
                            </div>
                          );
                        })}
                      </div>
                    )}

                    <div className="rounded-2xl border border-sky-400/40 bg-sky-500/10 p-4 text-center space-y-2">
                      <p className="inline-flex items-center gap-1.5 text-sm font-extrabold text-sky-200">
                        <Eye className="h-4 w-4" />
                        閲覧専用（リーダー：{self?.teamLeaderName ?? '未設定'}さんが回答します）
                      </p>
                      <div className="rounded-xl bg-stage-950/80 px-3 py-2.5 text-xs">
                        {myAnswer ? (
                          <span className="text-emerald-300 font-bold">
                            自チームの回答送信済み：「{myAnswer.answerText}」
                          </span>
                        ) : (
                          <span className="text-slate-400">
                            リーダーの回答送信を待っています...
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                ) : currentQuestion.type === 'MULTIPLE_CHOICE' ? (
                  /* 選択式回答フォーム（個人戦 or チームリーダー） */
                  <div className="space-y-3">
                    <div className="space-y-2.5">
                      {currentQuestion.choices.map((choice) => {
                        const isSelected = selectedChoiceId === choice.id;
                        return (
                          <button
                            key={choice.id}
                            type="button"
                            disabled={isInputLocked || submitting}
                            onClick={() => setSelectedChoiceId(choice.id)}
                            className={`w-full min-h-[60px] rounded-2xl border-2 px-4 py-3 text-left flex items-center gap-3.5 transition active:scale-[0.99] ${
                              isSelected
                                ? 'border-sky-400 bg-sky-500/25 text-white shadow-glow'
                                : 'border-slate-700 bg-stage-950/80 text-slate-200 hover:border-slate-500'
                            } disabled:opacity-60`}
                          >
                            <span
                              className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl font-display text-lg font-black ${
                                isSelected
                                  ? 'bg-sky-400 text-stage-950'
                                  : 'bg-stage-800 text-sky-300'
                              }`}
                            >
                              {choice.label}
                            </span>
                            <span className="text-base font-bold leading-snug">{choice.text}</span>
                          </button>
                        );
                      })}
                    </div>

                    {isTimerExpired ? (
                      <div className="rounded-xl border border-rose-400/50 bg-rose-500/15 p-3.5 text-center text-sm font-bold text-rose-200">
                        制限時間終了！回答をロックしました
                      </div>
                    ) : hasSubmitted && !canEdit ? (
                      <div className="rounded-xl border border-amber-400/40 bg-amber-500/10 p-3.5 text-center text-sm font-bold text-amber-200">
                        回答をロックしました（再送信不可）
                      </div>
                    ) : (
                      <button
                        type="button"
                        disabled={!selectedChoiceId || submitting}
                        onClick={handleSubmitChoiceAnswer}
                        className="quiz-btn-primary w-full min-h-[56px] text-base"
                      >
                        <Send className="h-5 w-5" />
                        {submitting
                          ? '送信中...'
                          : hasSubmitted
                            ? 'この選択肢で回答を更新する'
                            : 'この選択肢で回答する'}
                      </button>
                    )}
                  </div>
                ) : (
                  /* 記述式回答フォーム（個人戦 or チームリーダー） */
                  <form onSubmit={handleSubmitTextAnswer} className="space-y-3">
                    <input
                      type="text"
                      value={answerDraft}
                      onChange={(e) => setAnswerDraft(e.target.value)}
                      placeholder="ここに回答を入力"
                      disabled={isInputLocked || submitting}
                      className="quiz-input py-4 text-lg"
                    />

                    {isTimerExpired ? (
                      <div className="rounded-xl border border-rose-400/50 bg-rose-500/15 p-3.5 text-center text-sm font-bold text-rose-200">
                        制限時間終了！回答をロックしました
                      </div>
                    ) : hasSubmitted && !canEdit ? (
                      <div className="rounded-xl border border-amber-400/40 bg-amber-500/10 p-3.5 text-center text-sm font-bold text-amber-200">
                        送信済み：「{myAnswer?.answerText}」（再送信不可）
                      </div>
                    ) : (
                      <button
                        type="submit"
                        disabled={!answerDraft.trim() || submitting}
                        className="quiz-btn-primary w-full min-h-[56px] text-base"
                      >
                        <Send className="h-5 w-5" />
                        {submitting
                          ? '送信中...'
                          : hasSubmitted
                            ? '回答を更新して再送信'
                            : '回答を送信する'}
                      </button>
                    )}
                  </form>
                )}

                {!isViewerOnly && hasSubmitted && canEdit && !isTimerExpired && (
                  <p className="text-center text-xs text-slate-400 flex items-center justify-center gap-1">
                    <Check className="h-3.5 w-3.5 text-emerald-400" />
                    現在の送信内容：「<strong className="text-sky-200">{myAnswer?.answerText}</strong>
                    」
                  </p>
                )}

                {submitMessage && (
                  <p className="rounded-xl border border-emerald-500/40 bg-emerald-500/15 px-3 py-2 text-center text-sm font-bold text-emerald-200">
                    {submitMessage}
                  </p>
                )}
                {submitError && (
                  <p className="rounded-xl border border-rose-500/40 bg-rose-500/15 px-3 py-2 text-center text-sm font-bold text-rose-200">
                    {submitError}
                  </p>
                )}
              </>
            ) : (
              <p className="text-sm text-slate-300">問題の準備中です...</p>
            )}
          </div>
        ) : room.phase === 'ANSWER_CLOSED' ? (
          <div className="quiz-card p-8 text-center space-y-4">
            <Lock className="mx-auto h-12 w-12 text-amber-300" />
            <h2 className="text-2xl font-black text-white">回答締め切り！</h2>
            {myAnswer ? (
              <div className="rounded-xl border border-slate-700 bg-stage-950/80 p-4 space-y-1">
                <p className="text-xs text-slate-400">
                  {isTeamMode && !isAllMembersTeamMode ? 'チームの回答' : 'あなたの回答'}
                </p>
                <p className="text-xl font-black text-sky-200">{myAnswer.answerText}</p>
              </div>
            ) : (
              <p className="text-sm text-slate-400">この問題は未回答でした。</p>
            )}
            <p className="text-sm text-slate-300">スクリーンに注目してください！</p>
          </div>
        ) : room.phase === 'ANSWER_REVEAL' ? (
          <div className="quiz-card p-7 text-center space-y-4">
            <Sparkles className="mx-auto h-11 w-11 text-violet-300" />
            <h2 className="text-2xl font-black text-white">回答オープン中！</h2>
            {myAnswer && (
              <div className="rounded-xl border border-slate-700 bg-stage-950/80 p-4 space-y-1">
                <p className="text-xs text-slate-400">
                  {isTeamMode && !isAllMembersTeamMode ? 'チームの回答' : 'あなたの回答'}
                </p>
                <p className="text-xl font-black text-white">{myAnswer.answerText}</p>
              </div>
            )}
            <p className="text-sm text-slate-300">みんなの回答がスクリーンでめくられています。</p>
          </div>
        ) : room.phase === 'CORRECT_REVEAL' ? (
          <div className="quiz-card p-6 text-center space-y-5">
            {myAnswer?.isCorrect === true ? (
              <div className="space-y-2">
                <CheckCircle2 className="mx-auto h-16 w-16 text-emerald-400" />
                <h2 className="text-3xl font-black text-emerald-300">正解！</h2>
              </div>
            ) : (
              <div className="space-y-2">
                <XCircle className="mx-auto h-16 w-16 text-rose-400" />
                <h2 className="text-3xl font-black text-rose-300">
                  {myAnswer ? '惜しい！不正解' : '未回答'}
                </h2>
              </div>
            )}

            {currentQuestion && (
              <div className="rounded-2xl border border-amber-400/40 bg-amber-500/10 p-4 space-y-2">
                {currentQuestion.imageUrl && (
                  <button
                    type="button"
                    onClick={() => setZoomedImageUrl(currentQuestion.imageUrl)}
                    className="block w-full overflow-hidden rounded-xl border border-slate-700 bg-stage-950/90"
                  >
                    <img
                      src={currentQuestion.imageUrl}
                      alt="問題画像"
                      className="mx-auto max-h-40 w-full object-contain"
                    />
                  </button>
                )}
                <p className="text-xs font-bold text-amber-200">正解</p>
                <p className="text-2xl font-black text-white">
                  {currentQuestion.type === 'MULTIPLE_CHOICE' && correctChoice
                    ? `${correctChoice.label}. ${correctChoice.text}`
                    : currentQuestion.correctAnswer ?? ''}
                </p>
                {currentQuestion.explanation && (
                  <p className="text-xs text-slate-300 pt-1">{currentQuestion.explanation}</p>
                )}
              </div>
            )}

            {myAnswer && (
              <p className="text-xs text-slate-400">
                {isTeamMode && !isAllMembersTeamMode ? 'チームの回答' : 'あなたの回答'}：
                <strong className="text-slate-200">{myAnswer.answerText}</strong>
              </p>
            )}
          </div>
        ) : room.phase === 'SCOREBOARD' ? (
          canViewRanking ? (
            <div className="quiz-card p-5 space-y-4">
              <h2 className="text-xl font-black text-center text-white">現在のランキング</h2>
              {isAllMembersTeamMode && (
                <div className="grid grid-cols-2 gap-1.5 rounded-xl border border-slate-700 bg-stage-950 p-1">
                  <button
                    type="button"
                    onClick={() => setPlayerScoreTab('TEAM')}
                    className={`rounded-lg py-2 text-xs font-extrabold transition ${
                      activePlayerScoreScope === 'TEAM'
                        ? 'bg-amber-400 text-stage-950'
                        : 'text-slate-300 hover:text-white'
                    }`}
                  >
                    チーム順位
                  </button>
                  <button
                    type="button"
                    onClick={() => setPlayerScoreTab('INDIVIDUAL')}
                    className={`rounded-lg py-2 text-xs font-extrabold transition ${
                      activePlayerScoreScope === 'INDIVIDUAL'
                        ? 'bg-emerald-400 text-stage-950'
                        : 'text-slate-300 hover:text-white'
                    }`}
                  >
                    個人順位（MVP）
                  </button>
                </div>
              )}
              <ScoreboardChart
                entries={playerDisplayedScoreboard}
                highlightEntryId={playerHighlightId}
                compact
                title={
                  activePlayerScoreScope === 'INDIVIDUAL'
                    ? '個人累計正解数ランキング'
                    : isTeamMode
                      ? 'チーム累計正解数ランキング'
                      : '累計正解数ランキング（順位順）'
                }
              />
            </div>
          ) : (
            <div className="quiz-card p-8 text-center space-y-3">
              <BarChart3 className="mx-auto h-12 w-12 text-indigo-400" />
              <h2 className="text-2xl font-black text-white">途中ランキング発表中！</h2>
              <p className="text-sm text-slate-300">
                スクリーンに注目してください！（手元スマホでのランキング表示は非公開設定です）
              </p>
            </div>
          )
        ) : canViewRanking ? (
          <div className="quiz-card p-5 space-y-4">
            {isAllMembersTeamMode && (
              <div className="grid grid-cols-2 gap-1.5 rounded-xl border border-slate-700 bg-stage-950 p-1">
                <button
                  type="button"
                  onClick={() => setPlayerScoreTab('TEAM')}
                  className={`rounded-lg py-2 text-xs font-extrabold transition ${
                    activePlayerScoreScope === 'TEAM'
                      ? 'bg-amber-400 text-stage-950'
                      : 'text-slate-300 hover:text-white'
                  }`}
                >
                  チーム表彰台
                </button>
                <button
                  type="button"
                  onClick={() => setPlayerScoreTab('INDIVIDUAL')}
                  className={`rounded-lg py-2 text-xs font-extrabold transition ${
                    activePlayerScoreScope === 'INDIVIDUAL'
                      ? 'bg-emerald-400 text-stage-950'
                      : 'text-slate-300 hover:text-white'
                  }`}
                >
                  個人MVP表彰台
                </button>
              </div>
            )}
            <PodiumStage
              key={activePlayerScoreScope}
              entries={playerDisplayedScoreboard}
              highlightEntryId={playerHighlightId}
              enableConfetti
              heading={
                activePlayerScoreScope === 'INDIVIDUAL' ? '個人MVP・表彰台！' : '表彰台・最終結果！'
              }
            />
          </div>
        ) : (
          <div className="quiz-card p-8 text-center space-y-3">
            <Sparkles className="mx-auto h-12 w-12 text-amber-300" />
            <h2 className="text-2xl font-black text-amber-300">最終結果・表彰台発表中！</h2>
            <p className="text-sm text-slate-300">
              スクリーンに注目してください！ご参加ありがとうございました！
            </p>
          </div>
        )}
      </main>

      {/* フッター */}
      <footer className="pb-2 text-center text-xs text-slate-500">
        QUIZ LIVE ARENA — セッション自動復帰対応
      </footer>

      {/* スマホ向け画像タップ拡大プレビューモーダル */}
      {zoomedImageUrl && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/90 p-4 backdrop-blur-sm"
          onClick={() => setZoomedImageUrl(null)}
        >
          <button
            type="button"
            onClick={() => setZoomedImageUrl(null)}
            className="absolute right-4 top-4 rounded-full bg-stage-900/90 border border-slate-700 p-2.5 text-white"
            aria-label="拡大を閉じる"
          >
            <X className="h-5 w-5" />
          </button>
          <img
            src={zoomedImageUrl}
            alt="問題画像拡大"
            className="max-h-[88vh] max-w-full rounded-xl object-contain"
          />
        </div>
      )}
    </div>
  );
}
