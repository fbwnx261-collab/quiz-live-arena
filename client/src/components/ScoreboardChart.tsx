import { memo } from 'react';
import { Award, BarChart3 } from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  LabelList,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { ScoreboardEntry } from '@shared/types';

interface ScoreboardChartProps {
  entries: ScoreboardEntry[];
  highlightEntryId?: string | null;
  compact?: boolean;
  large?: boolean;
  title?: string;
}

const RANK_BADGE_STYLE: Record<number, string> = {
  1: 'bg-amber-400 text-stage-950',
  2: 'bg-slate-300 text-stage-950',
  3: 'bg-orange-400 text-stage-950',
};

export const ScoreboardChart = memo(function ScoreboardChart({
  entries,
  highlightEntryId = null,
  compact = false,
  large = false,
  title = '累計正解数ランキング（順位順）',
}: ScoreboardChartProps) {
  if (entries.length === 0) {
    return (
      <div className="rounded-2xl border border-dashed border-slate-700 bg-stage-950/50 p-8 text-center space-y-2">
        <BarChart3 className="mx-auto h-8 w-8 text-slate-500" />
        <p className="text-sm font-semibold text-slate-300">まだ参加者がいません</p>
        <p className="text-xs text-slate-500">
          参加者が入室し、正解発表（CORRECT_REVEAL）を行うと順位グラフが更新されます。
        </p>
      </div>
    );
  }

  const maxCorrect = Math.max(1, ...entries.map((e) => e.correctCount));
  const chartData = entries.map((entry) => ({
    ...entry,
    labelName: `${entry.rank}位 ${entry.displayName}`,
  }));
  const chartHeight = Math.max(
    compact ? 220 : large ? 380 : 280,
    Math.min(large ? 560 : 480, entries.length * (compact ? 42 : large ? 54 : 46))
  );

  return (
    <div className="space-y-5">
      {/* 棒グラフ（正解数・順位順ソート） */}
      <div className="rounded-2xl border border-slate-700/70 bg-stage-950/60 p-4">
        <div className="mb-3 flex items-center justify-between text-xs text-slate-400">
          <span className="font-semibold text-slate-200 flex items-center gap-1.5">
            <BarChart3 className="h-4 w-4 text-sky-400" />
            {title}
          </span>
          <span>単位：問正解</span>
        </div>

        <div style={{ height: chartHeight }} className="w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart
              data={chartData}
              layout="vertical"
              margin={{ top: 4, right: 44, left: 8, bottom: 4 }}
            >
              <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" horizontal={false} />
              <XAxis
                type="number"
                allowDecimals={false}
                domain={[0, maxCorrect + 1]}
                stroke="#94a3b8"
                tick={{ fill: '#94a3b8', fontSize: large ? 16 : 12 }}
              />
              <YAxis
                type="category"
                dataKey="labelName"
                width={compact ? 110 : large ? 200 : 140}
                stroke="#cbd5e1"
                tick={{
                  fill: '#f1f5f9',
                  fontSize: compact ? 12 : large ? 18 : 13,
                  fontWeight: 700,
                }}
              />
              <Tooltip
                cursor={{ fill: 'rgba(148, 163, 184, 0.08)' }}
                contentStyle={{
                  backgroundColor: '#0b1224',
                  border: '1px solid #334155',
                  borderRadius: '12px',
                  color: '#f8fafc',
                }}
                formatter={(value: number) => [`${value} 問正解`, '累計正解数']}
              />
              <Bar dataKey="correctCount" radius={[0, 10, 10, 0]} maxBarSize={large ? 38 : 28}>
                {chartData.map((entry) => {
                  const isHighlighted = highlightEntryId && entry.entryId === highlightEntryId;
                  return (
                    <Cell
                      key={entry.entryId}
                      fill={isHighlighted ? '#facc15' : entry.color || '#38bdf8'}
                      stroke={isHighlighted ? '#fef08a' : 'none'}
                      strokeWidth={isHighlighted ? 2 : 0}
                    />
                  );
                })}
                <LabelList
                  dataKey="correctCount"
                  position="right"
                  formatter={(v: number) => `${v}問`}
                  style={{
                    fill: '#e2e8f0',
                    fontSize: large ? 18 : 13,
                    fontWeight: 800,
                  }}
                />
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* 順位詳細リスト */}
      <div className="space-y-2">
        {entries.map((entry) => {
          const isHighlighted = Boolean(highlightEntryId && entry.entryId === highlightEntryId);
          const badgeClass =
            RANK_BADGE_STYLE[entry.rank] ?? 'bg-stage-800 text-slate-200 border border-slate-700';

          return (
            <div
              key={entry.entryId}
              className={`flex items-center justify-between rounded-xl border px-4 py-2.5 transition ${
                isHighlighted
                  ? 'border-amber-400/70 bg-amber-500/15 shadow-glow-amber'
                  : 'border-slate-700/60 bg-stage-950/60'
              }`}
            >
              <div className="flex items-center gap-3 min-w-0">
                <span
                  className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg font-display text-sm font-black ${badgeClass}`}
                >
                  {entry.rank === 1 ? <Award className="h-4 w-4" /> : entry.rank}
                </span>
                <span
                  className="h-3 w-3 shrink-0 rounded-full"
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
                <span
                  className={`truncate font-bold ${large ? 'text-xl' : 'text-sm'} ${
                    isHighlighted ? 'text-amber-200' : 'text-white'
                  }`}
                >
                  {entry.displayName}
                  {isHighlighted && (
                    <span className="ml-2 rounded bg-amber-400/20 px-1.5 py-0.5 text-[10px] font-bold text-amber-200">
                      あなた
                    </span>
                  )}
                </span>
              </div>

              <div className="flex items-center gap-3 shrink-0">
                <span className={`font-display font-black text-sky-300 ${large ? 'text-2xl' : 'text-base'}`}>
                  {entry.correctCount}
                  <span className="ml-1 text-xs font-semibold text-slate-400">問正解</span>
                </span>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
});
