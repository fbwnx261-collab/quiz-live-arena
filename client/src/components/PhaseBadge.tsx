import { ROOM_PHASE_META, type RoomPhase } from '@shared/types';

const PHASE_COLOR_CLASS: Record<RoomPhase, string> = {
  LOBBY: 'border-sky-400/50 bg-sky-500/15 text-sky-200',
  QUESTION_ACTIVE: 'border-emerald-400/60 bg-emerald-500/20 text-emerald-200',
  ANSWER_CLOSED: 'border-amber-400/60 bg-amber-500/20 text-amber-200',
  ANSWER_REVEAL: 'border-violet-400/60 bg-violet-500/20 text-violet-200',
  CORRECT_REVEAL: 'border-rose-400/60 bg-rose-500/20 text-rose-200',
  SCOREBOARD: 'border-indigo-400/60 bg-indigo-500/20 text-indigo-200',
  PODIUM: 'border-yellow-400/70 bg-yellow-500/20 text-yellow-200',
};

interface PhaseBadgeProps {
  phase: RoomPhase;
  size?: 'sm' | 'md' | 'lg';
}

export function PhaseBadge({ phase, size = 'md' }: PhaseBadgeProps) {
  const meta = ROOM_PHASE_META[phase];
  const sizeClass =
    size === 'lg'
      ? 'px-5 py-2 text-lg font-extrabold tracking-wide'
      : size === 'sm'
        ? 'px-2.5 py-0.5 text-xs font-bold'
        : 'px-3.5 py-1 text-sm font-bold';

  return (
    <span
      className={`inline-flex items-center gap-2 rounded-full border ${PHASE_COLOR_CLASS[phase]} ${sizeClass}`}
    >
      <span className="h-2 w-2 rounded-full bg-current" />
      <span>{meta.label}</span>
    </span>
  );
}
