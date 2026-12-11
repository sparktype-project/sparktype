import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { SlugCheck } from '@/core/services/sync/serviceClient';
import {
  SLUG_CHECK_DEBOUNCE_MS,
  useSlugAvailability,
  type SlugCheckClient,
} from '../useSlugAvailability';

const checkSlug = vi.fn();
const client = { checkSlug } as unknown as SlugCheckClient;

async function wait(ms: number) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

describe('useSlugAvailability', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    checkSlug.mockReset();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  test('waits for the debounce, then asks once and reports available', async () => {
    checkSlug.mockResolvedValue({ available: true });

    const { result } = renderHook(() =>
      useSlugAvailability('harbour-cafe', { enabled: true, client }),
    );

    expect(result.current.state).toBe('checking');
    expect(checkSlug).not.toHaveBeenCalled();

    await wait(SLUG_CHECK_DEBOUNCE_MS - 1);
    expect(checkSlug).not.toHaveBeenCalled();

    await wait(1);
    expect(checkSlug).toHaveBeenCalledWith('harbour-cafe');
    expect(result.current.state).toBe('available');
  });

  test('does not ask for an empty address', async () => {
    const { result } = renderHook(() => useSlugAvailability('', { client }));

    expect(result.current.state).toBe('idle');
    await wait(SLUG_CHECK_DEBOUNCE_MS);
    expect(checkSlug).not.toHaveBeenCalled();
  });

  test('treats an address under 3 characters as too short without a request', async () => {
    const { result } = renderHook(() => useSlugAvailability('ab', { client }));

    expect(result.current.state).toBe('too_short');
    await wait(SLUG_CHECK_DEBOUNCE_MS);
    expect(checkSlug).not.toHaveBeenCalled();
  });

  test('treats characters the address cannot contain as invalid without a request', async () => {
    const { result } = renderHook(() => useSlugAvailability('Bad Slug', { client }));

    expect(result.current.state).toBe('invalid');
    await wait(SLUG_CHECK_DEBOUNCE_MS);
    expect(checkSlug).not.toHaveBeenCalled();
  });

  test('does not ask while disabled', async () => {
    const { result } = renderHook(() =>
      useSlugAvailability('harbour-cafe', { enabled: false, client }),
    );

    expect(result.current.state).toBe('idle');
    await wait(SLUG_CHECK_DEBOUNCE_MS);
    expect(checkSlug).not.toHaveBeenCalled();
  });

  test('taken answers carry the service suggestion', async () => {
    checkSlug.mockResolvedValue({ available: false, reason: 'taken', suggestion: 'harbour-cafe-2' });

    const { result } = renderHook(() => useSlugAvailability('harbour-cafe', { client }));
    await wait(SLUG_CHECK_DEBOUNCE_MS);

    expect(result.current).toEqual({ state: 'taken', suggestion: 'harbour-cafe-2' });
  });

  test('a failed check is an error, not a refusal', async () => {
    checkSlug.mockRejectedValue(new Error('offline'));

    const { result } = renderHook(() => useSlugAvailability('harbour-cafe', { client }));
    await wait(SLUG_CHECK_DEBOUNCE_MS);

    expect(result.current).toEqual({ state: 'error' });
  });

  test('a slow answer for an old address cannot overwrite the latest answer', async () => {
    let resolveFirst: (check: SlugCheck) => void = () => {};
    let resolveSecond: (check: SlugCheck) => void = () => {};

    checkSlug.mockImplementation((slug: string) =>
      slug === 'one-two'
        ? new Promise<SlugCheck>((resolve) => {
            resolveFirst = resolve;
          })
        : new Promise<SlugCheck>((resolve) => {
            resolveSecond = resolve;
          }),
    );

    const { result, rerender } = renderHook(
      ({ slug }: { slug: string }) => useSlugAvailability(slug, { client }),
      { initialProps: { slug: 'one-two' } },
    );

    await wait(SLUG_CHECK_DEBOUNCE_MS);
    expect(checkSlug).toHaveBeenCalledWith('one-two');

    rerender({ slug: 'two-three' });
    await wait(SLUG_CHECK_DEBOUNCE_MS);
    expect(checkSlug).toHaveBeenCalledWith('two-three');

    await act(async () => {
      resolveSecond({ available: true });
      await Promise.resolve();
    });
    expect(result.current.state).toBe('available');

    await act(async () => {
      resolveFirst({ available: false, reason: 'taken', suggestion: 'one-two-2' });
      await Promise.resolve();
    });
    expect(result.current.state).toBe('available');
  });
});
