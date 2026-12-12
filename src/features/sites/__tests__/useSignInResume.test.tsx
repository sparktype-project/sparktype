import { renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { useAccountStore } from '@/core/services/sync/accountStore';
import {
  rememberIntent,
  SIGN_IN_INTENT_STORAGE_KEY,
  SIGN_IN_INTENT_TTL_MS,
} from '@/features/sync/signInIntent';
import {
  LAST_SIGN_IN_EMAIL_KEY,
  rememberLastSignInEmail,
  useSignInResume,
} from '../useSignInResume';

function setUrl(url: string) {
  window.history.replaceState({}, '', url);
}

function callbacks() {
  return {
    onCreateCloud: vi.fn(),
    onMoveToCloud: vi.fn(),
    onExpired: vi.fn(),
    onVerificationExpired: vi.fn(),
  };
}

function refreshSpy() {
  return vi.spyOn(useAccountStore.getState(), 'refresh').mockResolvedValue(undefined);
}

describe('useSignInResume', () => {
  beforeEach(() => {
    localStorage.clear();
    setUrl('/');
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  test('a checkout return reopens the cloud step and confirms the payment', () => {
    rememberIntent(
      { type: 'create-cloud', name: 'Harbour Cafe', slug: 'harbour-cafe' },
      { awaiting: 'checkout' },
    );
    setUrl('/#/?sparktype_checkout=return');

    const handlers = callbacks();
    renderHook(() => useSignInResume({ signedIn: true, ...handlers }));

    expect(handlers.onCreateCloud).toHaveBeenCalledWith({
      step: 2,
      kind: 'cloud',
      name: 'Harbour Cafe',
      slug: 'harbour-cafe',
      resumeCheckout: true,
    });
    expect(window.location.hash).not.toContain('sparktype_checkout');
    // The create dialog owns taking the intent once the payment is confirmed.
    expect(localStorage.getItem(SIGN_IN_INTENT_STORAGE_KEY)).not.toBeNull();
  });

  test('a magic-link return resumes the cloud step once the account is signed in', () => {
    rememberIntent(
      { type: 'create-cloud', name: 'Harbour Cafe', slug: 'harbour-cafe' },
      { awaiting: 'magic-link' },
    );

    const handlers = callbacks();
    const { rerender } = renderHook(
      ({ signedIn }) => useSignInResume({ signedIn, ...handlers }),
      { initialProps: { signedIn: false } },
    );

    expect(handlers.onCreateCloud).not.toHaveBeenCalled();
    expect(localStorage.getItem(SIGN_IN_INTENT_STORAGE_KEY)).not.toBeNull();

    rerender({ signedIn: true });

    expect(handlers.onCreateCloud).toHaveBeenCalledWith({
      step: 2,
      kind: 'cloud',
      name: 'Harbour Cafe',
      slug: 'harbour-cafe',
    });
    expect(localStorage.getItem(SIGN_IN_INTENT_STORAGE_KEY)).toBeNull();
  });

  test('a plain dialog intent is never replayed on a signed-in page load', () => {
    rememberIntent({ type: 'create-cloud', name: 'Harbour Cafe', slug: 'harbour-cafe' });

    const handlers = callbacks();
    renderHook(() => useSignInResume({ signedIn: true, ...handlers }));

    expect(handlers.onCreateCloud).not.toHaveBeenCalled();
    expect(handlers.onMoveToCloud).not.toHaveBeenCalled();
    // It belongs to a dialog that is still open somewhere; the hook leaves it alone.
    expect(localStorage.getItem(SIGN_IN_INTENT_STORAGE_KEY)).not.toBeNull();
  });

  test('an intent waiting on checkout is not replayed on a plain page load', () => {
    rememberIntent(
      { type: 'create-cloud', name: 'Harbour Cafe', slug: 'harbour-cafe' },
      { awaiting: 'checkout' },
    );

    const handlers = callbacks();
    renderHook(() => useSignInResume({ signedIn: true, ...handlers }));

    expect(handlers.onCreateCloud).not.toHaveBeenCalled();
  });

  test('an expired magic-link intent is not replayed on a signed-in page load', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-11T10:00:00Z'));
    rememberIntent(
      { type: 'create-cloud', name: 'Harbour Cafe', slug: 'harbour-cafe' },
      { awaiting: 'magic-link' },
    );
    vi.setSystemTime(new Date(Date.now() + SIGN_IN_INTENT_TTL_MS + 1));

    const handlers = callbacks();
    renderHook(() => useSignInResume({ signedIn: true, ...handlers }));

    expect(handlers.onCreateCloud).not.toHaveBeenCalled();
    expect(handlers.onMoveToCloud).not.toHaveBeenCalled();
    expect(localStorage.getItem(SIGN_IN_INTENT_STORAGE_KEY)).toBeNull();
  });

  test('an expired link opens the expired state with the remembered email', () => {
    rememberLastSignInEmail('alex@example.com');
    setUrl('/#/?sparktype_signin=expired');

    const handlers = callbacks();
    renderHook(() => useSignInResume({ signedIn: false, ...handlers }));

    expect(handlers.onExpired).toHaveBeenCalledWith('alex@example.com', {
      forgotPassword: false,
    });
    expect(window.location.hash).not.toContain('sparktype_signin');
    expect(localStorage.getItem(LAST_SIGN_IN_EMAIL_KEY)).toBe('alex@example.com');
  });

  test('a failed forgot-password link tells the expired state to keep the marker', () => {
    rememberLastSignInEmail('alex@example.com');
    setUrl('/#/?sparktype_signin=expired&forgot=1');

    const handlers = callbacks();
    renderHook(() => useSignInResume({ signedIn: false, ...handlers }));

    expect(handlers.onExpired).toHaveBeenCalledWith('alex@example.com', {
      forgotPassword: true,
    });
    expect(window.location.hash).not.toContain('forgot=1');
  });

  test("better-auth's token error without the magic-link marker is a verification link", () => {
    setUrl('/?error=INVALID_TOKEN#/');

    const handlers = callbacks();
    renderHook(() => useSignInResume({ signedIn: false, ...handlers }));

    expect(handlers.onVerificationExpired).toHaveBeenCalledWith(null);
    expect(handlers.onExpired).not.toHaveBeenCalled();
    expect(window.location.search).not.toContain('INVALID_TOKEN');
  });

  test('a lowercase token_expired error on the verify callback opens the verification state', () => {
    setUrl('/?error=token_expired#/');

    const handlers = callbacks();
    renderHook(() => useSignInResume({ signedIn: false, ...handlers }));

    expect(handlers.onVerificationExpired).toHaveBeenCalledWith(null);
    expect(window.location.search).not.toContain('token_expired');
  });

  test('a move-to-cloud intent waits for the confirmed session and consumes the intent', () => {
    rememberIntent(
      { type: 'move-to-cloud', localSiteId: 'local-7', slug: 'garden' },
      { awaiting: 'magic-link' },
    );

    const handlers = callbacks();
    const { rerender } = renderHook(
      ({ signedIn }) => useSignInResume({ signedIn, ...handlers }),
      { initialProps: { signedIn: false } },
    );
    expect(handlers.onMoveToCloud).not.toHaveBeenCalled();
    expect(localStorage.getItem(SIGN_IN_INTENT_STORAGE_KEY)).not.toBeNull();

    rerender({ signedIn: true });
    expect(handlers.onMoveToCloud).toHaveBeenCalledWith({
      localSiteId: 'local-7',
      slug: 'garden',
    });
    expect(handlers.onCreateCloud).not.toHaveBeenCalled();
    expect(localStorage.getItem(SIGN_IN_INTENT_STORAGE_KEY)).toBeNull();
  });

  test('a checkout return with a move-to-cloud intent resumes the move and confirms payment', () => {
    rememberIntent(
      { type: 'move-to-cloud', localSiteId: 'local-7', slug: 'garden' },
      { awaiting: 'checkout' },
    );
    setUrl('/#/?sparktype_checkout=return');

    const handlers = callbacks();
    renderHook(() => useSignInResume({ signedIn: false, ...handlers }));

    expect(handlers.onMoveToCloud).toHaveBeenCalledWith({
      localSiteId: 'local-7',
      slug: 'garden',
      resumeCheckout: true,
    });
    expect(handlers.onCreateCloud).not.toHaveBeenCalled();
    expect(localStorage.getItem(SIGN_IN_INTENT_STORAGE_KEY)).toBeNull();
    expect(window.location.hash).not.toContain('sparktype_checkout');
  });

  test('does nothing without an intent or return marker', () => {
    const handlers = callbacks();
    renderHook(() => useSignInResume({ signedIn: true, ...handlers }));

    expect(handlers.onCreateCloud).not.toHaveBeenCalled();
    expect(handlers.onMoveToCloud).not.toHaveBeenCalled();
    expect(handlers.onExpired).not.toHaveBeenCalled();
  });

  test('a checkout return with no intent clears the marker and refreshes the account', () => {
    const refresh = refreshSpy();
    setUrl('/#/?sparktype_checkout=return');

    const handlers = callbacks();
    renderHook(() => useSignInResume({ signedIn: true, ...handlers }));

    expect(handlers.onCreateCloud).not.toHaveBeenCalled();
    expect(handlers.onMoveToCloud).not.toHaveBeenCalled();
    expect(window.location.hash).not.toContain('sparktype_checkout');
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  test('a checkout return with an expired intent clears the marker and refreshes the account', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-11T10:00:00Z'));
    rememberIntent(
      { type: 'create-cloud', name: 'Harbour Cafe', slug: 'harbour-cafe' },
      { awaiting: 'checkout' },
    );
    vi.setSystemTime(new Date(Date.now() + SIGN_IN_INTENT_TTL_MS + 1));
    setUrl('/#/?sparktype_checkout=return');

    const refresh = refreshSpy();
    const handlers = callbacks();
    renderHook(() => useSignInResume({ signedIn: true, ...handlers }));

    expect(handlers.onCreateCloud).not.toHaveBeenCalled();
    expect(window.location.hash).not.toContain('sparktype_checkout');
    expect(localStorage.getItem(SIGN_IN_INTENT_STORAGE_KEY)).toBeNull();
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  test('a checkout return with an intent waiting on a magic link is not replayed', () => {
    rememberIntent(
      { type: 'create-cloud', name: 'Harbour Cafe', slug: 'harbour-cafe' },
      { awaiting: 'magic-link' },
    );
    setUrl('/#/?sparktype_checkout=return');

    const refresh = refreshSpy();
    const handlers = callbacks();
    renderHook(() => useSignInResume({ signedIn: true, ...handlers }));

    expect(handlers.onCreateCloud).not.toHaveBeenCalled();
    expect(window.location.hash).not.toContain('sparktype_checkout');
    expect(refresh).toHaveBeenCalledTimes(1);
  });
});
