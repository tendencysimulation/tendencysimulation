import { useEffect, useState } from 'react';
import { snapshotDate, today, type Slate } from './schedule';

export function useSlate(day: string, calendar: URLSearchParams, followToday: boolean) {
  const [slate, set] = useState<Slate | null>();
  useEffect(() => {
    if (day < snapshotDate) {
      set(null);
      return;
    }
    // At most one outstanding request. Preserve the last view if it fails.
    let timer: number | undefined;
    let stopped = false;
    let fetching = false;
    const refresh = async () => {
      if (stopped || fetching) return;
      window.clearTimeout(timer);
      if (followToday && today() !== day && (!location.hash || location.hash === '#schedule')) {
        location.reload();
        return;
      }
      fetching = true;
      let seconds = 30;
      try {
        const response = await fetch('/api/schedule?' + calendar, {
          signal: AbortSignal.timeout(30000),
          cache: 'no-store',
        });
        if (!response.ok) throw new Error('Schedule unavailable');
        const next: Slate = await response.json();
        // Vercel and Render can finish deploying at different times. Never
        // mix the previous API's draws with the season-based interface.
        if (!next.version || !next.reportTimes || !next.dataRevision || !Array.isArray(next.week)) {
          seconds = 5;
          throw new Error('Waiting for the season API');
        }
        if (!stopped) set(next);
        seconds = next.refreshSeconds || 30;
      } catch {
        if (!stopped)
          set((old) =>
            old
              ? { ...old, disconnected: true, week: old.week.map((d) => ({ ...d, disconnected: true })) }
              : null,
          );
      } finally {
        fetching = false;
        if (!stopped && !document.hidden)
          timer = window.setTimeout(refresh, Math.max(1, seconds) * 1000);
      }
    };
    const visibility = () => {
      if (document.hidden) window.clearTimeout(timer);
      else void refresh();
    };
    void refresh();
    window.addEventListener('online', visibility);
    document.addEventListener('visibilitychange', visibility);
    return () => {
      stopped = true;
      window.clearTimeout(timer);
      window.removeEventListener('online', visibility);
      document.removeEventListener('visibilitychange', visibility);
    };
  }, [day, calendar, followToday]);
  return slate;
}
