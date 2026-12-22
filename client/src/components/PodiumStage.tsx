import { useEffect, useMemo, useState } from 'react';
import confetti from 'canvas-confetti';
import { Award, ChevronDown, ChevronUp, Crown, Sparkles, Trophy } from 'lucide-react';
import type { ScoreboardEntry } from '@shared/types';

interface PodiumStageProps {
  entries: ScoreboardEntry[];
  highlightEntryId?: string | null;
  large?: boolean;
  enableConfetti?: boolean;
  instant?: boolean;
  heading?: string;
}

/**
 * 大会終了時の表彰台演出コンポーネント
 * - 3位 → 2位 → 1位の順次登場ステップ演出 + 紙吹雪（confetti）
 * - 同率順位（タイスコア）が発生しても並列バッジで破綻せず表示
 * - 4位以下の全順位も表彰台の下で確認可能
 */
export function PodiumStage({
  entries,
  highlightEntryId = null,
  large = false,
  enableConfetti = true,
  instant = false,
  heading = '表彰台・最終結果！',
}: PodiumStageProps) {
  const [revealStep, setRevealStep] = useState<number>(instant ? 3 : 0);
  const [showOthers, setShowOthers] = useState<boolean>(large);

  const grouped = useMemo(() => {
    const rank1 = entries.filter((e) => e.rank === 1);
    const rank2 = entries.filter((e) => e.rank === 2);
    const rank3 = entries.filter((e) => e.rank === 3);
    const others = entries.filter((e) => e.rank > 3);
    return { rank1, rank2, rank3, others };
  }, [entries]);

  useEffect(() => {
    if (instant) {
      setRevealStep(3);
      return;
    }

    setRevealStep(0);
    const t1 = window.setTimeout(() => setRevealStep(1), 450); // 3位登場
    const t2 = window.setTimeout(() => setRevealStep(2), 1650); // 2位登場
    const t3 = window.setTimeout(() => setRevealStep(3), 2950); // 1位登場

    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
      window.clearTimeout(t3);
    };
  }, [instant]);

  // 1位登場のタイミングで華やかに紙吹雪を発射
  useEffect(() => {
    if (!enableConfetti || instant || revealStep < 3 || entries.length === 0) return;

    const fire = (originX: number, angle: number) => {
      confetti({
        particleCount: large ? 75 : 40,
        spread: 68,
        angle,
        origin: { x: originX, y: 0.65 },
        colors: ['#facc15', '#38bdf8', '#f472b6', '#34d399', '#a78bfa'],
      });
    };

    fire(0.2, 60);
    fire(0.8, 120);
    const burst2 = window.setTimeout(() => {
      confetti({
        particleCount: large ? 90 : 45,
        spread: 100,
        origin: { x: 0.5, y: 0.45 },
        colors: ['#facc15', '#fef08a', '#38bdf8', '#fb923c'],
      });
    }, 550);

    return () => window.clearTimeout(burst2);
  }, [enableConfetti, instant, revealStep, entries.length, large]);

  if (entries.length === 0) {
    return (
      <div className="rounded-3xl border border-dashed border-slate-700 bg-stage-950/60 p-10 text-center space-y-2">
        <Trophy className="mx-auto h-12 w-12 text-amber-300/60" />
        <p className="text-lg font-bold text-slate-300">結果データがありません</p>
      </div>
    );
  }

  const renderPodiumColumn = (
    rank: 1 | 2 | 3,
    rankEntries: ScoreboardEntry[],
    visible: boolean,
    pillarHeightClass: string
  ) => {
    const theme =
      rank === 1
        ? {
            ring: 'border-amber-400 bg-gradient-to-b from-amber-400/25 via-amber-500/15 to-stage-900',
            pillar: 'from-amber-400 to-yellow-600 text-stage-950',
            crown: 'text-amber-300',
            label: '1ST',
          }
        : rank === 2
          ? {
              ring: 'border-slate-300/80 bg-gradient-to-b from-slate-300/20 via-slate-400/10 to-stage-900',
              pillar: 'from-slate-200 to-slate-400 text-stage-950',
              crown: 'text-slate-200',
              label: '2ND',
            }
          : {
              ring: 'border-orange-400/80 bg-gradient-to-b from-orange-400/20 via-orange-500/10 to-stage-900',
              pillar: 'from-orange-300 to-orange-500 text-stage-950',
              crown: 'text-orange-300',
              label: '3RD',
            };

    return (
      <div
        className={`flex flex-col items-center justify-end transition-all duration-700 ${
          visible ? 'opacity-100 translate-y-0 scale-100' : 'opacity-0 translate-y-10 scale-95'
        }`}
      >
        {/* 受賞者カード群（同率タイ複数並列対応） */}
        <div className="w-full mb-3 space-y-2">
          {rankEntries.length > 0 ? (
            <div className="flex flex-wrap justify-center gap-2">
              {rankEntries.map((entry) => {
                const isMe = Boolean(highlightEntryId && entry.entryId === highlightEntryId);
                return (
                  <div
                    key={entry.entryId}
                    className={`rounded-2xl border-2 px-3.5 py-2.5 text-center shadow-xl ${
                      rankEntries.length > 1 ? 'min-w-[110px] flex-1' : 'w-full'
                    } ${theme.ring} ${isMe ? 'ring-2 ring-white' : ''}`}
                  >
                    <div className="flex items-center justify-center gap-1.5 mb-1">
                      {rank === 1 ? (
                        <Crown className={`${large ? 'h-6 w-6' : 'h-4 w-4'} ${theme.crown}`} />
                      ) : (
                        <Award className={`${large ? 'h-5 w-5' : 'h-4 w-4'} ${theme.crown}`} />
                      )}
                      {rankEntries.length > 1 && (
                        <span className="rounded bg-white/15 px-1.5 py-0.5 text-[10px] font-black text-white">
                          同率{rank}位
                        </span>
                      )}
                    </div>
                    {entry.teamName && (
                      <div className="mb-1">
                        <span
                          className="inline-block rounded-full px-2 py-0.5 text-[10px] font-extrabold text-stage-950"
                          style={{ backgroundColor: entry.teamColor ?? entry.color }}
                        >
                          {entry.teamName}
                        </span>
                      </div>
                    )}
                    <p
                      className={`font-black text-white break-words leading-tight ${
                        large
                          ? rank === 1
                            ? 'text-2xl lg:text-3xl'
                            : 'text-xl lg:text-2xl'
                          : 'text-sm sm:text-base'
                      }`}
                    >
                      {entry.displayName}
                    </p>
                    <p
                      className={`mt-1 font-display font-extrabold text-sky-300 ${
                        large ? 'text-xl' : 'text-xs sm:text-sm'
                      }`}
                    >
                      {entry.correctCount} 問正解
                    </p>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="rounded-2xl border border-dashed border-slate-700/70 bg-stage-950/40 px-3 py-4 text-center text-xs text-slate-600">
              該当なし
            </div>
          )}
        </div>

        {/* 表彰台の柱 */}
        <div
          className={`w-full rounded-t-2xl bg-gradient-to-b ${theme.pillar} ${pillarHeightClass} flex flex-col items-center justify-center shadow-2xl`}
        >
          <span className={`font-display font-black ${large ? 'text-4xl lg:text-5xl' : 'text-2xl'}`}>
            {rank}
          </span>
          <span className="font-display text-[11px] font-black tracking-widest opacity-75">
            {theme.label}
          </span>
        </div>
      </div>
    );
  };

  return (
    <div className="w-full space-y-6">
      {/* タイトルヘッダー */}
      <div className="text-center space-y-2">
        <div className="inline-flex items-center gap-2 rounded-full border border-amber-400/50 bg-amber-500/15 px-4 py-1 text-xs font-extrabold tracking-widest text-amber-200 uppercase">
          <Sparkles className="h-3.5 w-3.5" />
          FINAL RESULTS
          <Sparkles className="h-3.5 w-3.5" />
        </div>
        <h2
          className={`font-black text-amber-300 ${
            large ? 'text-4xl lg:text-6xl' : 'text-2xl sm:text-3xl'
          }`}
        >
          {revealStep < 3 ? '結果発表...' : heading}
        </h2>
      </div>

      {/* 2位 - 1位 - 3位 の表彰台レイアウト */}
      <div
        className={`grid grid-cols-3 items-end ${
          large ? 'gap-5 pt-4 max-w-5xl mx-auto' : 'gap-2.5 pt-2'
        }`}
      >
        {renderPodiumColumn(2, grouped.rank2, revealStep >= 2, large ? 'h-32 lg:h-40' : 'h-20')}
        {renderPodiumColumn(1, grouped.rank1, revealStep >= 3, large ? 'h-44 lg:h-52' : 'h-28')}
        {renderPodiumColumn(3, grouped.rank3, revealStep >= 1, large ? 'h-24 lg:h-28' : 'h-14')}
      </div>

      {/* 4位以下の全順位 */}
      {grouped.others.length > 0 && (
        <div className="rounded-2xl border border-slate-700/70 bg-stage-950/70 p-4 space-y-3">
          <button
            type="button"
            onClick={() => setShowOthers((prev) => !prev)}
            className="w-full flex items-center justify-between text-sm font-bold text-slate-200"
          >
            <span>4位以下の全順位（{grouped.others.length}件）</span>
            {showOthers ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
          </button>

          {showOthers && (
            <div className={`grid gap-2 ${large ? 'sm:grid-cols-2 lg:grid-cols-3' : 'grid-cols-1'}`}>
              {grouped.others.map((entry) => {
                const isMe = Boolean(highlightEntryId && entry.entryId === highlightEntryId);
                return (
                  <div
                    key={entry.entryId}
                    className={`flex items-center justify-between rounded-xl border px-3.5 py-2 ${
                      isMe
                        ? 'border-amber-400/70 bg-amber-500/15'
                        : 'border-slate-800 bg-stage-900/70'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="font-display text-sm font-black text-slate-400 w-7 shrink-0">
                        {entry.rank}位
                      </span>
                      <span
                        className="h-2.5 w-2.5 shrink-0 rounded-full"
                        style={{ backgroundColor: entry.color }}
                      />
                      {entry.teamName && (
                        <span
                          className="rounded px-1.5 py-0.5 text-[10px] font-extrabold text-stage-950 shrink-0"
                          style={{ backgroundColor: entry.teamColor ?? entry.color }}
                        >
                          {entry.teamName}
                        </span>
                      )}
                      <span className="truncate text-sm font-bold text-white">
                        {entry.displayName}
                      </span>
                    </div>
                    <span className="font-display text-sm font-extrabold text-sky-300 shrink-0">
                      {entry.correctCount}問
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
