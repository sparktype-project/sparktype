import { useEffect, useState } from 'react';

/** The current time in epoch ms, refreshed every `intervalMs`, so time-based status stays true on a screen left open. */
export function useNow(intervalMs: number = 60_000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(id);
  }, [intervalMs]);
  return now;
}
