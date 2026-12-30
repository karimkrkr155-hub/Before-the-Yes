import { useCallback, useEffect, useState } from 'react';

export interface ServerClockState {
  serverNowMs: number;
  serverOffsetMs: number;
  serverSynced: boolean;
  syncNow: () => Promise<number>;
}

/**
 * Synchronizes UI countdowns and daily reset keys against /api/server-time
 * so changing the device clock cannot unlock UI states early.
 * (Firestore Security Rules independently enforce request.time on the server.)
 */
export function useServerClock(tickMs = 1000): ServerClockState {
  const [serverOffsetMs, setServerOffsetMs] = useState(0);
  const [serverSynced, setServerSynced] = useState(false);
  const [tick, setTick] = useState(() => Date.now());

  const syncNow = useCallback(async (): Promise<number> => {
    try {
      const t0 = Date.now();
      const res = await fetch('/api/server-time', { cache: 'no-store' });
      if (!res.ok) return Date.now() + serverOffsetMs;
      const data = (await res.json()) as { nowMs?: number };
      if (typeof data.nowMs === 'number' && Number.isFinite(data.nowMs)) {
        const rtt = Math.max(0, Date.now() - t0);
        const offset = data.nowMs + Math.round(rtt / 2) - Date.now();
        setServerOffsetMs(offset);
        setServerSynced(true);
        return Date.now() + offset;
      }
    } catch {
      // Leave previous offset in place; Firestore rules still protect data server-side
    }
    return Date.now() + serverOffsetMs;
  }, [serverOffsetMs]);

  useEffect(() => {
    syncNow();
    const resyncId = window.setInterval(syncNow, 60_000);
    const onVis = () => {
      if (document.visibilityState === 'visible') syncNow();
    };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      window.clearInterval(resyncId);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [syncNow]);

  useEffect(() => {
    if (tickMs <= 0) return;
    const id = window.setInterval(() => setTick(Date.now()), tickMs);
    return () => window.clearInterval(id);
  }, [tickMs]);

  return {
    serverNowMs: tick + serverOffsetMs,
    serverOffsetMs,
    serverSynced,
    syncNow,
  };
}
