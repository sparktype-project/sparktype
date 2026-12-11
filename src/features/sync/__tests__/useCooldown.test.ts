import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { useCooldown } from '../useCooldown';

describe('useCooldown', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-11T10:00:00Z'));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  test('starts idle, then counts down and stops at zero', () => {
    const { result } = renderHook(() => useCooldown(30));

    expect(result.current.remaining).toBe(0);
    expect(result.current.isCoolingDown).toBe(false);

    act(() => {
      result.current.start();
    });
    expect(result.current.remaining).toBe(30);
    expect(result.current.isCoolingDown).toBe(true);

    act(() => {
      vi.advanceTimersByTime(6_000);
    });
    expect(result.current.remaining).toBe(24);

    act(() => {
      vi.advanceTimersByTime(24_000);
    });
    expect(result.current.remaining).toBe(0);
    expect(result.current.isCoolingDown).toBe(false);
  });

  test('restarting before the countdown ends resets it to the full duration', () => {
    const { result } = renderHook(() => useCooldown(30));

    act(() => {
      result.current.start();
    });
    act(() => {
      vi.advanceTimersByTime(10_000);
    });
    expect(result.current.remaining).toBe(20);

    act(() => {
      result.current.start();
    });
    expect(result.current.remaining).toBe(30);

    act(() => {
      vi.advanceTimersByTime(30_000);
    });
    expect(result.current.remaining).toBe(0);
  });

  test('accepts an injected clock', () => {
    let now = 1_000;
    const { result } = renderHook(() => useCooldown(30, { now: () => now }));

    act(() => {
      result.current.start();
    });
    expect(result.current.remaining).toBe(30);

    now += 6_000;
    act(() => {
      vi.advanceTimersByTime(250);
    });
    expect(result.current.remaining).toBe(24);
  });

  test('does nothing for a zero duration', () => {
    const { result } = renderHook(() => useCooldown(0));

    act(() => {
      result.current.start();
    });

    expect(result.current.remaining).toBe(0);
    expect(result.current.isCoolingDown).toBe(false);
  });
});
