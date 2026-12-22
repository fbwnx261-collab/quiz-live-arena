import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { QRCodeSVG } from 'qrcode.react';
import {
  BarChart3,
  Check,
  CheckCircle2,
  Crown,
  Eye,
  HelpCircle,
  Lock,
  Maximize,
  Minimize,
  Users,
  X,
} from 'lucide-react';
import { ROOM_PHASE_META } from '@shared/types';
import { ConnectionBadge } from '@/components/ConnectionBadge';
import { CountdownTimer } from '@/components/CountdownTimer';
import { FocusedAnswerModal } from '@/components/FocusedAnswerModal';
import { PhaseBadge } from '@/components/PhaseBadge';
import { PodiumStage } from '@/components/PodiumStage';
import { ScoreboardChart } from '@/components/ScoreboardChart';
import { useRoomSocket } from '@/hooks/useRoomSocket';

/**
 * 投影用スクリーン画面（/monitor/:roomId）
 * - プロジェクター投影専用：操作ボタン・管理メニュー・正解ネタバレは一切表示しない
 * - 右下隅に控えめな「全画面表示（Fullscreen）」トグルボタンのみ配置
 * - 伏せカードからの3Dフリップアニメーション（一斉オープン／個別めくり）対応
 * - 回答拡大表示（ピックアップ）を迫力ある大型モーダルでリアルタイム同期
 */
export function MonitorPage() {
  const { roomId = '' } = useParams();
  const normalizedRoomId = roomId.toUpperCase();
  const [isFullscreen, setIsFullscreen] = useState(false);

  const { snapshot, status, error } = useRoomSocket({
    roomId: normalizedRoomId,
    role: 'MONITOR',
    enabled: Boolean(normalizedRoomId),
  });

  useEffect(() => {
    const onFullscreenChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', onFullscreenChange);
    return () => document.removeEventListener('fullscreenchange', onFullscreenChange);
  }, []);

  async function toggleFullscreen() {
    try {
      if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen();
      } else {
        await document.exitFullscreen();
      }
    } catch {
      // 全画面非対応環境では無視
    }
  }

  if (error) {
    return (
      <div className="min-h-screen flex items-center justify-center p-8 text-center">
        <div className="quiz-card max-w-xl p-10 space-y-4">
          <h1 className="text-3xl font-black text-rose-300">ルームに接続できません</h1>
          <p className="text-xl text-slate-300">{error}</p>
        </div>
      </div>
    );
  }

  if (!snapshot) {
    return (
      <div className="min-h-screen flex items-center justify-center p-8">
        <div className="text-center space-y-3">
          <p className="font-display text-3xl font-bold text-sky-300 animate-pulse">
            SCREEN LOADING...
          </p>
          <p className="text-lg text-slate-400">ルーム {normalizedRoomId} と同期しています</p>
        </div>
      </div>
    );
  }

  const {
    room,
    participants,
    teams,
    answers,
    scoreboard,
    individualScoreboard,
    currentQuestion,
    networkUrls,
  } = snapshot;
  const isAllMembersTeamMode =
    room.mode === 'TEAM' && room.settings.teamAnswerMode === 'ALL_MEMBERS';
  const showIndividualOnMonitor =
    isAllMembersTeamMode && room.settings.scoreboardScope === 'INDIVIDUAL';
  const displayedScoreboard = showIndividualOnMonitor
    ? (individualScoreboard ?? [])
    : scoreboard;
  const modeDisplayLabel =
    room.mode === 'TEAM'
      ? isAllMembersTeamMode
        ? 'チーム戦（全員回答・合算）'
        : 'チーム戦（リーダー代表）'
      : '個人戦';
  const isLocalHostOrigin = /^(http:\/\/)?(localhost|127\.0\.0\.1)(:\d+)?$/i.test(
    window.location.origin
  );
  const monitorPlayUrl = !isLocalHostOrigin
    ? `${window.location.origin}/play/${encodeURIComponent(room.id)}`
    : networkUrls.playUrl;
  const submittedCount = answers.filter((a) => a.hasSubmitted).length;

  const correctChoice =
    currentQuestion &&
    currentQuestion.type === 'MULTIPLE_CHOICE' &&
    currentQuestion.correctAnswer
      ? currentQuestion.choices.find((c) => c.id === currentQuestion.correctAnswer)
      : null;

  return (
    <div className="relative min-h-screen flex flex-col justify-between px-8 py-6 lg:px-14 lg:py-8 select-none">
      {/* 上部バー（表示専用） */}
      <header className="flex items-center justify-between gap-6 border-b border-slate-700/60 pb-5">
        <div className="flex items-center gap-5 min-w-0">
          <span className="font-display text-2xl lg:text-3xl font-black tracking-tight bg-gradient-to-r from-sky-400 to-amber-300 bg-clip-text text-transparent shrink-0">
            QUIZ LIVE
          </span>
          <h1 className="truncate text-2xl lg:text-4xl font-extrabold text-white">{room.title}</h1>
        </div>

        <div className="flex items-center gap-4 shrink-0">
          <div className="rounded-xl border border-slate-700 bg-stage-900/90 px-4 py-2 text-right">
            <span className="block text-[11px] uppercase tracking-widest text-slate-400">
              ROOM CODE
            </span>
            <span className="font-display text-2xl font-black tracking-[0.2em] text-amber-300">
              {room.id}
            </span>
          </div>
          <PhaseBadge phase={room.phase} size="lg" />
        </div>
      </header>

      {/* メインステージ（7状態ごとの大型レイアウト） */}
      <main className="flex-1 flex items-center justify-center py-6">
        {/* 1. LOBBY */}
        {room.phase === 'LOBBY' && (
          <div className="w-full max-w-6xl grid gap-10 lg:grid-cols-12 items-center">
            <div className="lg:col-span-5 quiz-card p-8 text-center space-y-6">
              <p className="text-xl font-bold text-sky-300">スマホでQRコードを読み取って参加！</p>
              <div className="inline-block rounded-3xl bg-white p-6 shadow-2xl">
                <QRCodeSVG value={monitorPlayUrl} size={260} level="M" />
              </div>
              <div className="space-y-2">
                <p className="text-sm font-semibold text-slate-400">ルームコード</p>
                <p className="font-display text-5xl font-black tracking-[0.25em] text-amber-300">
                  {room.id}
                </p>
                <p className="break-all font-mono text-sm text-slate-400 pt-1">
                  {monitorPlayUrl}
                </p>
              </div>
            </div>

            <div className="lg:col-span-7 space-y-6">
              <div className="flex items-center justify-between">
                <h2 className="text-3xl lg:text-4xl font-black text-white flex items-center gap-3">
                  <Users className="h-9 w-9 text-sky-400" />
                  {room.mode === 'TEAM' ? 'チーム編成中' : '参加者エントリー中'}
                </h2>
                <span className="font-display text-3xl lg:text-4xl font-black text-amber-300">
                  {room.mode === 'TEAM'
                    ? `${teams.length}チーム / ${participants.length}名`
                    : `${participants.length} 名`}
                </span>
              </div>

              {room.mode === 'TEAM' ? (
                <div className="grid gap-4 sm:grid-cols-2">
                  {teams.map((team) => {
                    const members = participants.filter((p) => p.teamId === team.id);
                    return (
                      <div
                        key={team.id}
                        className="rounded-2xl border-2 bg-stage-900/90 p-5 space-y-3"
                        style={{ borderColor: `${team.color}99` }}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2.5 min-w-0">
                            <span
                              className="h-4 w-4 shrink-0 rounded-full"
                              style={{ backgroundColor: team.color }}
                            />
                            <h3 className="truncate text-2xl font-black text-white">{team.name}</h3>
                          </div>
                          <span className="text-sm font-bold text-slate-300">
                            {members.length}名
                          </span>
                        </div>
                        {members.length > 0 ? (
                          <div className="flex flex-wrap gap-2">
                            {members.map((m) => {
                              const isLeader =
                                !isAllMembersTeamMode && team.leaderParticipantId === m.id;
                              return (
                                <span
                                  key={m.id}
                                  className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-base font-bold ${
                                    isLeader
                                      ? 'bg-amber-400/20 border border-amber-400/60 text-amber-200'
                                      : 'bg-stage-950/80 border border-slate-700 text-slate-200'
                                  }`}
                                >
                                  {isLeader && <Crown className="h-4 w-4 text-amber-300" />}
                                  {m.displayName}
                                </span>
                              );
                            })}
                          </div>
                        ) : (
                          <p className="text-sm text-slate-500">メンバー募集中...</p>
                        )}
                      </div>
                    );
                  })}
                </div>
              ) : participants.length > 0 ? (
                <div className="flex flex-wrap gap-3">
                  {participants.map((p) => (
                    <div
                      key={p.id}
                      className="flex items-center gap-3 rounded-2xl border border-slate-600/70 bg-stage-900/90 px-5 py-3 shadow-lg"
                    >
                      <span
                        className="h-4 w-4 rounded-full"
                        style={{ backgroundColor: p.avatarColor }}
                      />
                      <span className="text-xl lg:text-2xl font-bold text-white">
                        {p.displayName}
                      </span>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="quiz-card p-12 text-center">
                  <p className="text-2xl font-bold text-slate-300">参加者の入室を待っています...</p>
                </div>
              )}
            </div>
          </div>
        )}

        {/* 2. QUESTION_ACTIVE & ANSWER_CLOSED（問題＋タイマー＋伏せステータスカード） */}
        {(room.phase === 'QUESTION_ACTIVE' || room.phase === 'ANSWER_CLOSED') && (
          <div className="w-full max-w-6xl space-y-6">
            <div className="quiz-card p-8 lg:p-10 text-center space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <span className="rounded-full bg-sky-500/20 border border-sky-400/50 px-5 py-1.5 font-display text-2xl font-black text-sky-200">
                  Q{(room.currentQuestionIndex ?? 0) + 1} / {snapshot.totalQuestions || '-'}
                </span>

                {room.phase === 'QUESTION_ACTIVE' ? (
                  <CountdownTimer
                    startedAt={room.questionStartedAt}
                    endsAt={room.questionEndsAt}
                    serverTime={snapshot.serverTime}
                    isActive
                    size="lg"
                  />
                ) : (
                  <div className="inline-flex items-center gap-3 rounded-2xl border-2 border-amber-400 bg-amber-500/20 px-7 py-2.5 text-3xl font-black text-amber-200">
                    <Lock className="h-8 w-8" />
                    回答締め切り！
                  </div>
                )}

                <span className="rounded-full bg-stage-800 border border-slate-600 px-5 py-2 text-xl font-bold text-amber-300">
                  回答済み：{submittedCount} / {answers.length}
                </span>
              </div>

              <h2 className="text-3xl lg:text-5xl font-black leading-tight text-white">
                {currentQuestion?.prompt ?? 'まもなく問題が表示されます'}
              </h2>

              {currentQuestion?.imageUrl && (
                <div className="flex justify-center pt-1">
                  <img
                    src={currentQuestion.imageUrl}
                    alt="問題画像"
                    className="max-h-[34vh] max-w-full rounded-2xl border border-slate-600/80 bg-stage-950/80 object-contain shadow-2xl"
                  />
                </div>
              )}

              {currentQuestion?.type === 'MULTIPLE_CHOICE' && currentQuestion.choices.length > 0 && (
                <div className="grid gap-3 sm:grid-cols-2 pt-1 text-left">
                  {currentQuestion.choices.map((choice) => (
                    <div
                      key={choice.id}
                      className="flex items-center gap-4 rounded-2xl border border-slate-600/80 bg-stage-950/85 px-5 py-4"
                    >
                      <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-sky-500/20 border border-sky-400/50 font-display text-2xl font-black text-sky-300">
                        {choice.label}
                      </span>
                      <span className="text-xl lg:text-2xl font-bold text-white">{choice.text}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* 回答状況カード（中身は伏せ状態維持） */}
            {answers.length > 0 && (
              <div className="grid gap-3 grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
                {answers.map((ans) => (
                  <div
                    key={ans.entryId}
                    className={`rounded-2xl border-2 px-4 py-3.5 flex items-center justify-between gap-2 transition ${
                      ans.hasSubmitted
                        ? 'border-sky-400/70 bg-sky-500/15 shadow-glow'
                        : 'border-slate-700/70 bg-stage-900/75 opacity-75'
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className="h-3.5 w-3.5 shrink-0 rounded-full"
                        style={{ backgroundColor: ans.color }}
                      />
                      {ans.entryType === 'PARTICIPANT' && ans.teamName && (
                        <span
                          className="rounded px-1.5 py-0.5 text-[11px] font-extrabold text-stage-950 shrink-0"
                          style={{ backgroundColor: ans.teamColor ?? ans.color }}
                        >
                          {ans.teamName}
                        </span>
                      )}
                      <span className="truncate text-lg font-extrabold text-white">
                        {ans.displayName}
                      </span>
                    </div>
                    {ans.hasSubmitted ? (
                      <span className="inline-flex items-center gap-1 rounded-lg bg-sky-400 px-2.5 py-1 text-xs font-black text-stage-950 shrink-0">
                        <HelpCircle className="h-3.5 w-3.5" />
                        回答済
                      </span>
                    ) : (
                      <span className="text-xs font-bold text-slate-500 shrink-0">考え中...</span>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* 3. ANSWER_REVEAL & CORRECT_REVEAL（3Dフリップカード＆正解発表） */}
        {(room.phase === 'ANSWER_REVEAL' || room.phase === 'CORRECT_REVEAL') && (
          <div className="w-full max-w-6xl space-y-6">
            <div className="quiz-card p-6 lg:p-8 text-center space-y-4">
              <div className="flex items-center justify-center gap-3 text-2xl font-extrabold text-slate-200">
                {room.phase === 'CORRECT_REVEAL' ? (
                  <CheckCircle2 className="h-8 w-8 text-rose-400 shrink-0" />
                ) : (
                  <Eye className="h-8 w-8 text-violet-400 shrink-0" />
                )}
                <span>{currentQuestion?.prompt}</span>
              </div>

              {currentQuestion?.imageUrl && (
                <div className="flex justify-center">
                  <img
                    src={currentQuestion.imageUrl}
                    alt="問題画像"
                    className="max-h-[24vh] max-w-full rounded-2xl border border-slate-700 bg-stage-950/80 object-contain"
                  />
                </div>
              )}

              {room.phase === 'CORRECT_REVEAL' && currentQuestion && (
                <div className="rounded-2xl border-2 border-amber-400/80 bg-amber-500/15 px-8 py-4 inline-block space-y-1 shadow-glow-amber">
                  <p className="text-sm font-bold uppercase tracking-widest text-amber-300">
                    CORRECT ANSWER
                  </p>
                  <p className="text-4xl lg:text-6xl font-black text-white">
                    {currentQuestion.type === 'MULTIPLE_CHOICE' && correctChoice
                      ? `${correctChoice.label}. ${correctChoice.text}`
                      : currentQuestion.correctAnswer ?? ''}
                  </p>
                  {currentQuestion.explanation && (
                    <p className="text-lg text-slate-200 pt-1">{currentQuestion.explanation}</p>
                  )}
                </div>
              )}
            </div>

            {/* 3Dフリップ回答カード一覧 */}
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
              {answers.map((ans) => {
                const isOpen = ans.isRevealed || room.phase === 'CORRECT_REVEAL';
                const frontBorder =
                  room.phase === 'CORRECT_REVEAL' && ans.isCorrect === true
                    ? 'border-emerald-400 bg-emerald-500/15 shadow-[0_0_28px_-5px_rgba(52,211,153,0.55)]'
                    : room.phase === 'CORRECT_REVEAL' && ans.isCorrect === false
                      ? 'border-rose-500/45 bg-stage-900/75 opacity-80'
                      : 'border-sky-400/80 bg-stage-900/95 shadow-glow';

                return (
                  <div key={ans.entryId} className="flip-scene h-44">
                    <div className={`flip-card-inner ${isOpen ? 'is-flipped' : ''}`}>
                      {/* 裏面（伏せ状態） */}
                      <div className="flip-card-face rounded-2xl border-2 border-slate-600/80 bg-gradient-to-br from-stage-800 to-stage-950 p-5 flex flex-col justify-between">
                        <div className="flex items-center gap-2 min-w-0">
                          <span
                            className="h-3.5 w-3.5 shrink-0 rounded-full"
                            style={{ backgroundColor: ans.color }}
                          />
                          {ans.entryType === 'PARTICIPANT' && ans.teamName && (
                            <span
                              className="rounded px-1.5 py-0.5 text-[11px] font-extrabold text-stage-950 shrink-0"
                              style={{ backgroundColor: ans.teamColor ?? ans.color }}
                            >
                              {ans.teamName}
                            </span>
                          )}
                          <span className="truncate text-lg font-extrabold text-slate-100">
                            {ans.displayName}
                          </span>
                        </div>
                        <div className="flex-1 flex flex-col items-center justify-center gap-1">
                          {ans.hasSubmitted ? (
                            <>
                              <HelpCircle className="h-12 w-12 text-sky-400/80" />
                              <span className="text-xs font-bold tracking-widest text-sky-300/80 uppercase">
                                LOCKED ANSWER
                              </span>
                            </>
                          ) : (
                            <span className="text-lg font-bold text-slate-500">未回答</span>
                          )}
                        </div>
                      </div>

                      {/* 表面（オープン状態） */}
                      <div
                        className={`flip-card-face flip-card-front rounded-2xl border-2 p-5 flex flex-col justify-between ${frontBorder}`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2 min-w-0">
                            <span
                              className="h-3.5 w-3.5 shrink-0 rounded-full"
                              style={{ backgroundColor: ans.color }}
                            />
                            {ans.entryType === 'PARTICIPANT' && ans.teamName && (
                              <span
                                className="rounded px-1.5 py-0.5 text-[11px] font-extrabold text-stage-950 shrink-0"
                                style={{ backgroundColor: ans.teamColor ?? ans.color }}
                              >
                                {ans.teamName}
                              </span>
                            )}
                            <span className="truncate text-lg font-extrabold text-slate-200">
                              {ans.displayName}
                            </span>
                          </div>
                          {room.phase === 'CORRECT_REVEAL' && ans.isCorrect !== null && (
                            <span
                              className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full ${
                                ans.isCorrect
                                  ? 'bg-emerald-400 text-stage-950'
                                  : 'bg-rose-500/80 text-white'
                              }`}
                            >
                              {ans.isCorrect ? (
                                <Check className="h-5 w-5 stroke-[3]" />
                              ) : (
                                <X className="h-5 w-5 stroke-[3]" />
                              )}
                            </span>
                          )}
                        </div>

                        <div className="rounded-xl bg-stage-950/85 px-3 py-4 text-center">
                          {ans.hasSubmitted ? (
                            <p className="text-2xl lg:text-3xl font-black text-white break-words line-clamp-2">
                              {ans.selectedChoiceLabel && (
                                <span className="mr-1.5 text-sky-300">
                                  {ans.selectedChoiceLabel}.
                                </span>
                              )}
                              {ans.answerText ?? '？？？'}
                            </p>
                          ) : (
                            <p className="text-xl font-bold text-slate-500">未回答</p>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* 4. SCOREBOARD */}
        {room.phase === 'SCOREBOARD' && (
          <div className="w-full max-w-5xl quiz-card p-10 space-y-6">
            <div className="flex items-center justify-center gap-3">
              <BarChart3 className="h-9 w-9 text-indigo-400" />
              <h2 className="text-4xl lg:text-5xl font-black text-white">
                {showIndividualOnMonitor
                  ? '個人正解数ランキング'
                  : room.mode === 'TEAM'
                    ? 'チーム累計正解数ランキング'
                    : '累計正解数ランキング'}
              </h2>
            </div>
            <ScoreboardChart
              entries={displayedScoreboard}
              large
              title={
                showIndividualOnMonitor
                  ? '個人累計正解数ランキング（順位順）'
                  : room.mode === 'TEAM'
                    ? 'チーム累計正解数ランキング（順位順）'
                    : '累計正解数ランキング（順位順）'
              }
            />
          </div>
        )}

        {/* 5. PODIUM（3位→2位→1位ステップ演出＋紙吹雪＋同率対応＋4位以下） */}
        {room.phase === 'PODIUM' && (
          <div className="w-full max-w-6xl quiz-card p-8 lg:p-12">
            <PodiumStage
              key={showIndividualOnMonitor ? 'individual' : 'team'}
              entries={displayedScoreboard}
              large
              enableConfetti
              heading={showIndividualOnMonitor ? '個人MVP・表彰台！' : '表彰台・最終結果！'}
            />
          </div>
        )}
      </main>

      {/* フッターステータス */}
      <footer className="flex items-center justify-between border-t border-slate-800/80 pt-4 text-sm text-slate-400">
        <span>{ROOM_PHASE_META[room.phase].description}</span>
        <div className="flex items-center gap-4 pr-14">
          <span>参加形式: {modeDisplayLabel}</span>
          <ConnectionBadge status={status} />
        </div>
      </footer>

      {/* 画面右下隅の控えめな全画面表示トグルボタンのみ配置 */}
      <button
        type="button"
        onClick={toggleFullscreen}
        title={isFullscreen ? '全画面表示を終了' : '全画面表示にする'}
        className="fixed bottom-4 right-4 z-40 rounded-xl border border-slate-700/70 bg-stage-900/70 p-2.5 text-slate-400 hover:border-sky-400/60 hover:bg-stage-800 hover:text-white backdrop-blur transition opacity-65 hover:opacity-100"
      >
        {isFullscreen ? <Minimize className="h-4 w-4" /> : <Maximize className="h-4 w-4" />}
      </button>

      {/* 拡大表示（ピックアップ）同期モーダル（表示専用） */}
      {snapshot.focusedAnswer && <FocusedAnswerModal answer={snapshot.focusedAnswer} readOnly />}
    </div>
  );
}
