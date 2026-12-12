/**
 * A countdown that disables an action for a number of seconds, used by the resend button.
 *
 * The clock and interval functions can be injected so tests can drive time without waiting.
 */
import { useCallback, useEffect, useRef, useState } from 'react';

// Browsers return a number and Node returns a Timeout; the hook never inspects the handle.
type IntervalHandle = unknown;

export interface CooldownTimers {
  now?: () => number;
  setInterval?: (handler: () => void, milliseconds: number) => IntervalHandle;
  clearInterval?: (handle: IntervalHandle) => void;
}

const defaultNow = () => Date.now();
const defaultSetInterval = (handler: () => void, milliseconds: number): IntervalHandle =>
  window.setInterval(handler, milliseconds);
const defaultClearInterval = (handle: IntervalHandle) =>
  window.clearInterval(handle as number);

const TICK_MS = 250;

export function useCooldown(seconds: number, timers: CooldownTimers = {}) {
  const now = timers.now ?? defaultNow;
  const setIntervalFn = timers.setInterval ?? defaultSetInterval;
  const clearIntervalFn = timers.clearInterval ?? defaultClearInterval;

  const [remaining, setRemaining] = useState(0);
  const deadlineRef = useRef<number | null>(null);
  const intervalRef = useRef<IntervalHandle | null>(null);

  const stop = useCallback(() => {
    if (intervalRef.current !== null) {
      clearIntervalFn(intervalRef.current);
      intervalRef.current = null;
    }
  }, [clearIntervalFn]);

  useEffect(() => stop, [stop]);

  const tick = useCallback(() => {
    const deadline = deadlineRef.current;
    if (deadline === null) return;

    const next = Math.max(0, Math.ceil((deadline - now()) / 1000));
    setRemaining(next);

    if (next === 0) {
      deadlineRef.current = null;
      stop();
    }
  }, [now, stop]);

  const start = useCallback(
    (overrideSeconds?: number) => {
      stop();

      const duration = overrideSeconds ?? seconds;
      if (duration <= 0) {
        deadlineRef.current = null;
        setRemaining(0);
        return;
      }

      deadlineRef.current = now() + duration * 1000;
      setRemaining(duration);
      intervalRef.current = setIntervalFn(tick, TICK_MS);
    },
    [now, seconds, setIntervalFn, stop, tick],
  );

  const reset = useCallback(() => {
    stop();
    deadlineRef.current = null;
    setRemaining(0);
  }, [stop]);

  return { remaining, isCoolingDown: remaining > 0, start, reset };
}
