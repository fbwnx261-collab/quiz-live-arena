import { useEffect } from 'react';
import { Check, Maximize2, X } from 'lucide-react';
import type { AnswerSummaryForMonitor } from '@shared/types';

interface FocusedAnswerModalProps {
  answer: AnswerSummaryForMonitor;
  readOnly?: boolean;
  onClose?: () => void;
  onToggleCorrect?: (isCorrect: boolean) => void;
}

/**
 * 回答の拡大表示（ピックアップ）モーダル
 * - ホスト操作画面では「閉じる」「正解／不正解切り替え」ボタン付きで表示
 * - 投影モニター画面（readOnly）では操作ボタン一切なしの大型ピックアップ表示
 */
export function FocusedAnswerModal({
  answer,
  readOnly = false,
  onClose,
  onToggleCorrect,
}: FocusedAnswerModalProps) {
  useEffect(() => {
    if (readOnly || !onClose) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [readOnly, onClose]);

  const borderStyle =
    answer.isCorrect === true
      ? 'border-emerald-400 shadow-[0_0_50px_-10px_rgba(52,211,153,0.45)]'
      : answer.isCorrect === false
        ? 'border-rose-400/80 shadow-[0_0_50px_-10px_rgba(251,113,133,0.35)]'
        : 'border-sky-400/70 shadow-glow';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-stage-950/85 backdrop-blur-md p-6"
      onClick={!readOnly ? onClose : undefined}
    >
      <div
        className={`relative w-full max-w-3xl rounded-3xl border-2 bg-stage-900 p-8 sm:p-12 text-center space-y-7 ${borderStyle}`}
        onClick={(e) => e.stopPropagation()}
      >
        {!readOnly && onClose && (
          <button
            type="button"
            onClick={onClose}
            className="absolute right-5 top-5 rounded-xl border border-slate-700 bg-stage-800 p-2.5 text-slate-300 hover:bg-stage-700 hover:text-white transition"
            aria-label="拡大表示を閉じる"
          >
            <X className="h-5 w-5" />
          </button>
        )}

        <div className="inline-flex items-center gap-2 rounded-full border border-sky-400/40 bg-sky-500/15 px-4 py-1.5 text-sm font-bold text-sky-200">
          <Maximize2 className="h-4 w-4" />
          PICKUP ANSWER
        </div>

        {/* 回答者名（全員回答チーム戦時はチームバッジも表示） */}
        <div className="space-y-2">
          {answer.entryType === 'PARTICIPANT' && answer.teamName && (
            <div>
              <span
                className="inline-block rounded-full px-3.5 py-1 text-sm font-extrabold text-stage-950"
                style={{ backgroundColor: answer.teamColor ?? answer.color }}
              >
                {answer.teamName}
              </span>
            </div>
          )}
          <div className="flex items-center justify-center gap-3">
            <span
              className="h-5 w-5 rounded-full ring-4 ring-white/10"
              style={{ backgroundColor: answer.color }}
            />
            <h2 className="text-3xl sm:text-4xl font-black text-white">{answer.displayName}</h2>
          </div>
        </div>

        {/* 回答本文 */}
        <div className="rounded-2xl border border-slate-700/80 bg-stage-950/90 px-6 py-10">
          {answer.hasSubmitted ? (
            <div className="space-y-3">
              {answer.selectedChoiceLabel && (
                <span className="inline-block rounded-xl bg-sky-500/20 border border-sky-400/50 px-4 py-1 font-display text-2xl font-black text-sky-200">
                  選択肢 {answer.selectedChoiceLabel}
                </span>
              )}
              <p className="text-4xl sm:text-6xl font-black tracking-tight text-white break-words">
                {answer.answerText ?? '（非公開）'}
              </p>
            </div>
          ) : (
            <p className="text-3xl font-bold text-slate-500">未回答</p>
          )}
        </div>

        {/* 正誤ステータス */}
        {answer.isCorrect !== null && (
          <div className="flex justify-center">
            {answer.isCorrect ? (
              <span className="inline-flex items-center gap-2 rounded-full bg-emerald-500/20 border border-emerald-400 px-6 py-2 text-2xl font-black text-emerald-300">
                <Check className="h-7 w-7 stroke-[3]" />
                正解！
              </span>
            ) : (
              <span className="inline-flex items-center gap-2 rounded-full bg-rose-500/20 border border-rose-400 px-6 py-2 text-2xl font-black text-rose-300">
                <X className="h-7 w-7 stroke-[3]" />
                不正解
              </span>
            )}
          </div>
        )}

        {/* ホスト操作ボタン */}
        {!readOnly && onToggleCorrect && (
          <div className="flex flex-wrap items-center justify-center gap-3 pt-2 border-t border-slate-800">
            <button
              type="button"
              onClick={() => onToggleCorrect(true)}
              className={`inline-flex items-center gap-2 rounded-xl px-6 py-3 font-bold transition ${
                answer.isCorrect === true
                  ? 'bg-emerald-500 text-stage-950 shadow-lg shadow-emerald-500/30'
                  : 'border border-emerald-500/50 bg-emerald-500/10 text-emerald-200 hover:bg-emerald-500/25'
              }`}
            >
              <Check className="h-5 w-5" />
              正解（○）にする
            </button>
            <button
              type="button"
              onClick={() => onToggleCorrect(false)}
              className={`inline-flex items-center gap-2 rounded-xl px-6 py-3 font-bold transition ${
                answer.isCorrect === false
                  ? 'bg-rose-500 text-white shadow-lg shadow-rose-500/30'
                  : 'border border-rose-500/50 bg-rose-500/10 text-rose-200 hover:bg-rose-500/25'
              }`}
            >
              <X className="h-5 w-5" />
              不正解（×）にする
            </button>
            {onClose && (
              <button type="button" onClick={onClose} className="quiz-btn-secondary px-5 py-3">
                拡大を閉じる
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
