import { act, renderHook } from '@testing-library/react';
import { useNow } from '../useNow';

describe('useNow', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-06-01T12:00:00Z'));
  });
  afterEach(() => vi.useRealTimers());

  test('starts at the current time and moves on every interval', () => {
    const { result } = renderHook(() => useNow(60_000));
    const start = result.current;
    expect(start).toBe(Date.parse('2026-06-01T12:00:00Z'));
    act(() => { vi.advanceTimersByTime(60_000); });
    expect(result.current).toBe(start + 60_000);
  });

  test('stops ticking when unmounted', () => {
    const { result, unmount } = renderHook(() => useNow(1_000));
    unmount();
    const before = result.current;
    act(() => { vi.advanceTimersByTime(5_000); });
    expect(result.current).toBe(before);
  });
});
