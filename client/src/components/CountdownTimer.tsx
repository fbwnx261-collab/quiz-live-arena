import { Infinity as InfinityIcon, Timer } from 'lucide-react';
import { useCountdown } from '@/hooks/useCountdown';

interface CountdownTimerProps {
  startedAt: number | null | undefined;
  endsAt: number | null | undefined;
  serverTime: number | undefined;
  isActive: boolean;
  size?: 'sm' | 'md' | 'lg';
}

export function CountdownTimer({
  startedAt,
  endsAt,
  serverTime,
  isActive,
  size = 'md',
}: CountdownTimerProps) {
  const { remainingSec, progress, isUrgent, isExpired, isUnlimited } = useCountdown(
    startedAt,
    endsAt,
    serverTime,
    isActive
  );

  if (!isActive) return null;

  if (isUnlimited) {
    const pad =
      size === 'lg'
        ? 'px-6 py-2.5 text-2xl'
        : size === 'sm'
          ? 'px-2.5 py-1 text-xs'
          : 'px-4 py-1.5 text-sm';
    return (
      <div
        className={`inline-flex items-center gap-2 rounded-full border border-sky-400/40 bg-sky-500/15 font-bold text-sky-200 ${pad}`}
      >
        <InfinityIcon className={size === 'lg' ? 'h-7 w-7' : 'h-4 w-4'} />
        <span>時間無制限</span>
      </div>
    );
  }

  const colorStyle = isExpired
    ? 'border-rose-500 bg-rose-500/25 text-rose-200'
    : isUrgent
      ? 'border-rose-400 bg-rose-500/25 text-rose-100 animate-pulse shadow-[0_0_30px_-5px_rgba(244,63,94,0.65)]'
      : 'border-emerald-400/60 bg-emerald-500/15 text-emerald-100';

  const barColor = isUrgent || isExpired ? 'bg-rose-400' : 'bg-emerald-400';

  if (size === 'lg') {
    return (
      <div className="w-full max-w-md mx-auto space-y-2">
        <div
          className={`inline-flex items-center justify-center gap-3 rounded-2xl border-2 px-7 py-2.5 transition ${colorStyle}`}
        >
          <Timer className="h-8 w-8" />
          <span className="font-display text-4xl lg:text-5xl font-black tabular-nums">
            {isExpired ? 'TIME UP' : `${remainingSec}秒`}
          </span>
        </div>
        <div className="h-3 w-full overflow-hidden rounded-full bg-stage-950/90 border border-slate-700/70">
          <div
            className={`h-full transition-all duration-100 ${barColor}`}
            style={{ width: `${Math.round(progress * 100)}%` }}
          />
        </div>
      </div>
    );
  }

  if (size === 'sm') {
    return (
      <div
        className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 font-display text-sm font-black tabular-nums transition ${colorStyle}`}
      >
        <Timer className="h-3.5 w-3.5" />
        <span>{isExpired ? '終了' : `${remainingSec}秒`}</span>
      </div>
    );
  }

  return (
    <div className="space-y-1.5 min-w-[160px]">
      <div
        className={`inline-flex items-center gap-2 rounded-xl border px-3.5 py-1.5 font-display text-lg font-black tabular-nums transition ${colorStyle}`}
      >
        <Timer className="h-4 w-4" />
        <span>{isExpired ? 'TIME UP' : `残り ${remainingSec}秒`}</span>
      </div>
      <div className="h-1.5 w-full overflow-hidden rounded-full bg-stage-950/90">
        <div
          className={`h-full transition-all duration-100 ${barColor}`}
          style={{ width: `${Math.round(progress * 100)}%` }}
        />
      </div>
    </div>
  );
}
