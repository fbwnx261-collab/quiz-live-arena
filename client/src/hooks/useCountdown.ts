import { useEffect, useRef, useState } from 'react';

interface UseCountdownResult {
  remainingMs: number | null;
  remainingSec: number | null;
  progress: number; // 0 〜 1
  isUrgent: boolean; // 残り5秒以下
  isExpired: boolean;
  isUnlimited: boolean;
}

/**
 * サーバー基準の終了時刻（endsAt）と serverTime から端末時計のズレを補正し、
 * 全画面でズレなくカウントダウンを同期表示するフック。
 */
export function useCountdown(
  startedAt: number | null | undefined,
  endsAt: number | null | undefined,
  serverTime: number | undefined,
  isActive: boolean
): UseCountdownResult {
  const offsetRef = useRef(0);

  useEffect(() => {
    if (typeof serverTime === 'number') {
      offsetRef.current = serverTime - Date.now();
    }
  }, [serverTime]);

  const computeRemaining = () => {
    if (!isActive || !endsAt) return null;
    const syncedNow = Date.now() + offsetRef.current;
    return Math.max(0, endsAt - syncedNow);
  };

  const [remainingMs, setRemainingMs] = useState<number | null>(computeRemaining);

  useEffect(() => {
    if (!isActive || !endsAt) {
      setRemainingMs(null);
      return;
    }

    setRemainingMs(computeRemaining());
    const interval = window.setInterval(() => {
      setRemainingMs(computeRemaining());
    }, 100);

    return () => window.clearInterval(interval);
  }, [isActive, endsAt, serverTime]);

  if (!isActive) {
    return {
      remainingMs: null,
      remainingSec: null,
      progress: 0,
      isUrgent: false,
      isExpired: false,
      isUnlimited: false,
    };
  }

  if (!endsAt) {
    return {
      remainingMs: null,
      remainingSec: null,
      progress: 1,
      isUrgent: false,
      isExpired: false,
      isUnlimited: true,
    };
  }

  const ms = remainingMs ?? 0;
  const remainingSec = Math.ceil(ms / 1000);
  const totalMs = startedAt && endsAt > startedAt ? endsAt - startedAt : 30000;
  const progress = Math.max(0, Math.min(1, ms / totalMs));

  return {
    remainingMs: ms,
    remainingSec,
    progress,
    isUrgent: remainingSec > 0 && remainingSec <= 5,
    isExpired: ms <= 0,
    isUnlimited: false,
  };
}

/**
 * 回答者画面のパフォーマンス最適化用：
 * 100msごとの再レンダリングを避け、タイムアップ到達の1回だけ発火して入力ロックする。
 */
export function useTimerExpired(
  endsAt: number | null | undefined,
  serverTime: number | undefined,
  isActive: boolean
): boolean {
  const [expired, setExpired] = useState(false);

  useEffect(() => {
    if (!isActive || !endsAt) {
      setExpired(false);
      return;
    }

    const offset = typeof serverTime === 'number' ? serverTime - Date.now() : 0;
    const remaining = endsAt - (Date.now() + offset);
    if (remaining <= 0) {
      setExpired(true);
      return;
    }

    setExpired(false);
    const timer = window.setTimeout(() => {
      setExpired(true);
    }, remaining);

    return () => window.clearTimeout(timer);
  }, [endsAt, serverTime, isActive]);

  return expired;
}
