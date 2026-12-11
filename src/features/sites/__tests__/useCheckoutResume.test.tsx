import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { BillingSummary } from '@/core/services/sync/serviceClient';
import { defaultBillingSummary } from '@/core/services/sync/__tests__/fakeServiceClient';
import { beginCheckout, useCheckoutResume } from '../useCheckoutResume';

function billing(overrides: Partial<BillingSummary> = {}): BillingSummary {
  return { ...defaultBillingSummary(), ...overrides };
}

function deferred<T>() {
  let resolve: (value: T) => void = () => {};
  const promise = new Promise<T>((next) => {
    resolve = next;
  });
  return { promise, resolve };
}

describe('useCheckoutResume', () => {
  const getBilling = vi.fn<() => Promise<BillingSummary>>();
  const client = { getBilling };

  beforeEach(() => {
    getBilling.mockReset();
    getBilling.mockResolvedValue(billing());
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  test('does nothing until it is active', async () => {
    vi.useFakeTimers();
    const onActive = vi.fn();

    const { result } = renderHook(() =>
      useCheckoutResume({ active: false, onActive, client }),
    );

    await act(async () => {
      await vi.advanceTimersByTimeAsync(20_000);
    });

    expect(getBilling).not.toHaveBeenCalled();
    expect(onActive).not.toHaveBeenCalled();
    expect(result.current.phase).toBe('idle');
  });

  test('shows confirming while the first check is in flight, then calls onActive', async () => {
    const pending = deferred<BillingSummary>();
    getBilling.mockReturnValue(pending.promise);
    const onActive = vi.fn();

    const { result } = renderHook(() =>
      useCheckoutResume({ active: true, onActive, client }),
    );

    expect(result.current.phase).toBe('confirming');

    await act(async () => {
      pending.resolve(billing({ enforced: true, state: 'active' }));
      await Promise.resolve();
    });

    expect(onActive).toHaveBeenCalledTimes(1);
    expect(result.current.phase).toBe('idle');
  });

  test('polls every two seconds for fifteen seconds, then reports a cancellation', async () => {
    vi.useFakeTimers();
    getBilling.mockResolvedValue(billing({ enforced: true, state: 'none' }));
    const onActive = vi.fn();

    const { result } = renderHook(() =>
      useCheckoutResume({ active: true, onActive, client }),
    );

    await act(async () => {
      await vi.advanceTimersByTimeAsync(16_000);
    });

    // Checks at 0, 2, 4, 6, 8, 10, 12 and 14 seconds; the next check would be past the window.
    expect(getBilling).toHaveBeenCalledTimes(8);
    expect(onActive).not.toHaveBeenCalled();
    expect(result.current.phase).toBe('cancelled');
  });

  test('checkAgain polls at once and confirms a payment made later', async () => {
    vi.useFakeTimers();
    getBilling.mockResolvedValue(billing({ enforced: true, state: 'none' }));
    const onActive = vi.fn();

    const { result } = renderHook(() =>
      useCheckoutResume({ active: true, onActive, client }),
    );

    await act(async () => {
      await vi.advanceTimersByTimeAsync(16_000);
    });
    expect(result.current.phase).toBe('cancelled');

    getBilling.mockResolvedValue(billing({ enforced: true, state: 'active' }));

    act(() => {
      result.current.checkAgain();
    });

    expect(result.current.phase).toBe('confirming');

    await act(async () => {
      await vi.advanceTimersByTimeAsync(10);
    });

    expect(onActive).toHaveBeenCalledTimes(1);
    expect(result.current.phase).toBe('idle');
  });

  test('keeps polling when a check fails', async () => {
    vi.useFakeTimers();
    getBilling
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValue(billing({ enforced: true, state: 'active' }));
    const onActive = vi.fn();

    renderHook(() => useCheckoutResume({ active: true, onActive, client }));

    await act(async () => {
      await vi.advanceTimersByTimeAsync(2_000);
    });

    expect(onActive).toHaveBeenCalledTimes(1);
  });

  test('reset stops the poll and returns to idle', async () => {
    vi.useFakeTimers();
    getBilling.mockResolvedValue(billing({ enforced: true, state: 'none' }));
    const onActive = vi.fn();

    const { result } = renderHook(() =>
      useCheckoutResume({ active: true, onActive, client }),
    );

    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(getBilling).toHaveBeenCalledTimes(1);

    act(() => {
      result.current.reset();
    });

    await act(async () => {
      await vi.advanceTimersByTimeAsync(10_000);
    });

    expect(getBilling).toHaveBeenCalledTimes(1);
    expect(onActive).not.toHaveBeenCalled();
    expect(result.current.phase).toBe('idle');
  });

  test('stops polling when it becomes inactive and when it unmounts', async () => {
    vi.useFakeTimers();
    getBilling.mockResolvedValue(billing({ enforced: true, state: 'none' }));
    const onActive = vi.fn();

    const { rerender, unmount } = renderHook(
      ({ active }) => useCheckoutResume({ active, onActive, client }),
      { initialProps: { active: true } },
    );

    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(getBilling).toHaveBeenCalledTimes(1);

    rerender({ active: false });

    await act(async () => {
      await vi.advanceTimersByTimeAsync(10_000);
    });
    expect(getBilling).toHaveBeenCalledTimes(1);

    unmount();
  });
});

describe('beginCheckout', () => {
  test('uses the checkout return URL for this origin and sends the browser there', async () => {
    const startCheckout = vi.fn().mockResolvedValue({ url: 'https://checkout.test/session' });
    const navigate = vi.fn();

    await beginCheckout({
      returnTo: 'https://app.example.test',
      navigate,
      client: { startCheckout },
    });

    expect(startCheckout).toHaveBeenCalledWith({
      returnTo: 'https://app.example.test/#/?sparktype_checkout=return',
    });
    expect(navigate).toHaveBeenCalledWith('https://checkout.test/session');
  });
});
