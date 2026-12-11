import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import {
  clearIntent,
  peekIntent,
  rememberIntent,
  SIGN_IN_INTENT_STORAGE_KEY,
  SIGN_IN_INTENT_TTL_MS,
  takeIntent,
} from '../signInIntent';

const createCloud = { type: 'create-cloud', name: 'Harbour cafe', slug: 'harbour-cafe' } as const;
const moveToCloud = { type: 'move-to-cloud', localSiteId: 'local-1', slug: 'notes' } as const;

describe('signInIntent', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-11T10:00:00Z'));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  test('remembers an intent and peeks at it without consuming it', () => {
    rememberIntent(createCloud);

    expect(peekIntent()).toEqual(createCloud);
    expect(peekIntent()).toEqual(createCloud);
  });

  test('takes an intent once and clears it', () => {
    rememberIntent(moveToCloud);

    expect(takeIntent()).toEqual(moveToCloud);
    expect(takeIntent()).toBeNull();
    expect(peekIntent()).toBeNull();
    expect(localStorage.getItem(SIGN_IN_INTENT_STORAGE_KEY)).toBeNull();
  });

  test('keeps an intent at the edge of the 15 minute window and drops it after', () => {
    rememberIntent(createCloud);

    vi.setSystemTime(new Date(Date.now() + SIGN_IN_INTENT_TTL_MS));
    expect(peekIntent()).toEqual(createCloud);

    vi.setSystemTime(new Date(Date.now() + 1));
    expect(peekIntent()).toBeNull();
    expect(localStorage.getItem(SIGN_IN_INTENT_STORAGE_KEY)).toBeNull();
  });

  test('clears an intent on request', () => {
    rememberIntent(createCloud);

    clearIntent();

    expect(peekIntent()).toBeNull();
  });

  test('ignores corrupt JSON', () => {
    localStorage.setItem(SIGN_IN_INTENT_STORAGE_KEY, '{not json');

    expect(peekIntent()).toBeNull();
    expect(takeIntent()).toBeNull();
    expect(localStorage.getItem(SIGN_IN_INTENT_STORAGE_KEY)).toBeNull();
  });

  test('ignores a stored value with an unknown intent type or no timestamp', () => {
    localStorage.setItem(
      SIGN_IN_INTENT_STORAGE_KEY,
      JSON.stringify({ intent: { type: 'delete-everything' }, savedAt: Date.now() }),
    );
    expect(peekIntent()).toBeNull();

    localStorage.setItem(
      SIGN_IN_INTENT_STORAGE_KEY,
      JSON.stringify({ intent: createCloud, savedAt: 'yesterday' }),
    );
    expect(peekIntent()).toBeNull();
  });

  test('never throws when storage refuses reads or writes', () => {
    const getItem = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    const setItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    const removeItem = vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(() => {
      throw new Error('blocked');
    });

    expect(() => rememberIntent(createCloud)).not.toThrow();
    expect(peekIntent()).toBeNull();
    expect(() => clearIntent()).not.toThrow();
    expect(takeIntent()).toBeNull();

    expect(getItem).toHaveBeenCalled();
    expect(setItem).toHaveBeenCalled();
    expect(removeItem).toHaveBeenCalled();
  });
});
