import { renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { rememberIntent, peekIntent } from '@/features/sync/signInIntent';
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
  };
}

describe('useSignInResume', () => {
  beforeEach(() => {
    localStorage.clear();
    setUrl('/');
  });

  test('a checkout return reopens the cloud step and confirms the payment', () => {
    rememberIntent({ type: 'create-cloud', name: 'Harbour Cafe', slug: 'harbour-cafe' });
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
    expect(peekIntent()).toMatchObject({ type: 'create-cloud' });
  });

  test('a magic-link return resumes the cloud step once the account is signed in', () => {
    rememberIntent({ type: 'create-cloud', name: 'Harbour Cafe', slug: 'harbour-cafe' });

    const handlers = callbacks();
    const { rerender } = renderHook(
      ({ signedIn }) => useSignInResume({ signedIn, ...handlers }),
      { initialProps: { signedIn: false } },
    );

    expect(handlers.onCreateCloud).not.toHaveBeenCalled();
    expect(peekIntent()).not.toBeNull();

    rerender({ signedIn: true });

    expect(handlers.onCreateCloud).toHaveBeenCalledWith({
      step: 2,
      kind: 'cloud',
      name: 'Harbour Cafe',
      slug: 'harbour-cafe',
    });
    expect(peekIntent()).toBeNull();
  });

  test('an expired link opens the expired state with the remembered email', () => {
    rememberLastSignInEmail('alex@example.com');
    setUrl('/#/?sparktype_signin=expired');

    const handlers = callbacks();
    renderHook(() => useSignInResume({ signedIn: false, ...handlers }));

    expect(handlers.onExpired).toHaveBeenCalledWith('alex@example.com');
    expect(window.location.hash).not.toContain('sparktype_signin');
    expect(localStorage.getItem(LAST_SIGN_IN_EMAIL_KEY)).toBe('alex@example.com');
  });

  test('better-auth error markers are treated as an expired link', () => {
    setUrl('/?error=INVALID_TOKEN#/');

    const handlers = callbacks();
    renderHook(() => useSignInResume({ signedIn: false, ...handlers }));

    expect(handlers.onExpired).toHaveBeenCalledWith(null);
    expect(window.location.search).not.toContain('INVALID_TOKEN');
  });

  test('a move-to-cloud intent records the site and consumes the intent', () => {
    rememberIntent({ type: 'move-to-cloud', localSiteId: 'local-7' });

    const handlers = callbacks();
    renderHook(() => useSignInResume({ signedIn: true, ...handlers }));

    expect(handlers.onMoveToCloud).toHaveBeenCalledWith({ localSiteId: 'local-7' });
    expect(handlers.onCreateCloud).not.toHaveBeenCalled();
    expect(peekIntent()).toBeNull();
  });

  test('a move-to-cloud intent waits for the confirmed session', () => {
    rememberIntent({ type: 'move-to-cloud', localSiteId: 'local-7', slug: 'garden' });

    const handlers = callbacks();
    const { rerender } = renderHook(
      ({ signedIn }) => useSignInResume({ signedIn, ...handlers }),
      { initialProps: { signedIn: false } },
    );
    expect(handlers.onMoveToCloud).not.toHaveBeenCalled();
    expect(peekIntent()).not.toBeNull();

    rerender({ signedIn: true });
    expect(handlers.onMoveToCloud).toHaveBeenCalledWith({
      localSiteId: 'local-7',
      slug: 'garden',
    });
    expect(peekIntent()).toBeNull();
  });

  test('a checkout return with a move-to-cloud intent resumes the move and confirms payment', () => {
    rememberIntent({ type: 'move-to-cloud', localSiteId: 'local-7', slug: 'garden' });
    setUrl('/#/?sparktype_checkout=return');

    const handlers = callbacks();
    renderHook(() => useSignInResume({ signedIn: false, ...handlers }));

    expect(handlers.onMoveToCloud).toHaveBeenCalledWith({
      localSiteId: 'local-7',
      slug: 'garden',
      resumeCheckout: true,
    });
    expect(handlers.onCreateCloud).not.toHaveBeenCalled();
    expect(peekIntent()).toBeNull();
    expect(window.location.hash).not.toContain('sparktype_checkout');
  });

  test('does nothing without an intent or return marker', () => {
    const handlers = callbacks();
    renderHook(() => useSignInResume({ signedIn: true, ...handlers }));

    expect(handlers.onCreateCloud).not.toHaveBeenCalled();
    expect(handlers.onMoveToCloud).not.toHaveBeenCalled();
    expect(handlers.onExpired).not.toHaveBeenCalled();
  });

  test('a checkout return with no intent does not invent one', () => {
    setUrl('/#/?sparktype_checkout=return');

    const handlers = callbacks();
    renderHook(() => useSignInResume({ signedIn: true, ...handlers }));

    expect(handlers.onCreateCloud).not.toHaveBeenCalled();
  });
});
