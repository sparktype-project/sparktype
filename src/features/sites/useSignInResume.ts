/**
 * Resume whatever the person was doing before they left for a magic link or checkout.
 *
 * The markers live in the URL and the intent lives in `localStorage`. Both are read once on
 * mount (and again when a late account refresh settles on "signed in") so a returning tab opens
 * the dialog it was using. A checkout return is recognised before a magic-link return, and a
 * move-to-cloud intent only records its target here: the move dialog belongs to another task.
 */
import { useEffect, useRef } from 'react';
import type { CreateSiteDialogInitial } from './CreateSiteDialog';
import { parseCheckoutReturn, CHECKOUT_RETURN_PARAM } from './checkoutReturn';
import { parseSignInReturn, SIGN_IN_EXPIRED_PARAM } from '@/features/sync/signInReturn';
import { peekIntent, takeIntent } from '@/features/sync/signInIntent';

export const LAST_SIGN_IN_EMAIL_KEY = 'sparktype:last-signin-email';

export function readLastSignInEmail(): string | null {
  try {
    return window.localStorage.getItem(LAST_SIGN_IN_EMAIL_KEY);
  } catch {
    return null;
  }
}

export function rememberLastSignInEmail(email: string): void {
  try {
    window.localStorage.setItem(LAST_SIGN_IN_EMAIL_KEY, email);
  } catch {
    // Storage can be blocked; only the expired-link convenience is lost.
  }
}

/** Remove the given query parameters from the search and from inside the hash route. */
export function removeUrlMarkers(names: string[]): void {
  try {
    const url = new URL(window.location.href);

    for (const name of names) {
      url.searchParams.delete(name);
    }

    const rawHash = url.hash.replace(/^#/, '');
    const questionMark = rawHash.indexOf('?');
    if (questionMark !== -1) {
      const path = rawHash.slice(0, questionMark);
      const params = new URLSearchParams(rawHash.slice(questionMark + 1));
      for (const name of names) params.delete(name);
      const rest = params.toString();
      url.hash = rest ? `${path}?${rest}` : path;
    }

    window.history.replaceState(
      window.history.state,
      '',
      `${url.pathname}${url.search}${url.hash}`,
    );
  } catch {
    // A history that refuses the write leaves the marker for the next load; nothing breaks now.
  }
}

/** A move to Sparktype Cloud to pick up again after a sign-in or a payment. */
export interface MoveResumeRequest {
  localSiteId: string;
  slug?: string;
  resumeCheckout?: boolean;
}

export interface UseSignInResumeOptions {
  signedIn: boolean;
  onCreateCloud(initial: CreateSiteDialogInitial): void;
  onMoveToCloud(request: MoveResumeRequest): void;
  onExpired(email: string | null): void;
}

export function useSignInResume({
  signedIn,
  onCreateCloud,
  onMoveToCloud,
  onExpired,
}: UseSignInResumeOptions): void {
  const handled = useRef(false);

  useEffect(() => {
    if (handled.current) return;

    // (a) Back from Stripe: rebuild the cloud step and let it confirm the payment.
    if (parseCheckoutReturn(window.location).returning) {
      const intent = peekIntent();
      if (intent?.type === 'create-cloud') {
        handled.current = true;
        onCreateCloud({
          step: 2,
          kind: 'cloud',
          ...(intent.name ? { name: intent.name } : {}),
          ...(intent.slug ? { slug: intent.slug } : {}),
          resumeCheckout: true,
        });
        removeUrlMarkers([CHECKOUT_RETURN_PARAM]);
      } else if (intent?.type === 'move-to-cloud') {
        handled.current = true;
        takeIntent();
        onMoveToCloud({
          localSiteId: intent.localSiteId,
          ...(intent.slug ? { slug: intent.slug } : {}),
          resumeCheckout: true,
        });
        removeUrlMarkers([CHECKOUT_RETURN_PARAM]);
      }
      return;
    }

    // (c) A magic link that could not be used opens the expired state with the same address.
    if (parseSignInReturn(window.location).expired) {
      handled.current = true;
      onExpired(readLastSignInEmail());
      removeUrlMarkers([SIGN_IN_EXPIRED_PARAM, 'error', 'error_description']);
      return;
    }

    const intent = peekIntent();
    if (!intent) return;

    // A move waits for the confirmed session too, or its dialog would ask to sign in again.
    if (intent.type === 'move-to-cloud') {
      if (!signedIn) return;
      handled.current = true;
      takeIntent();
      onMoveToCloud({
        localSiteId: intent.localSiteId,
        ...(intent.slug ? { slug: intent.slug } : {}),
      });
      return;
    }

    // (b) Back from the magic link on the way to creating a cloud site. Wait until the account
    // store confirms the session, otherwise the create step would ask the person to sign in again.
    if (signedIn) {
      handled.current = true;
      takeIntent();
      onCreateCloud({
        step: 2,
        kind: 'cloud',
        ...(intent.name ? { name: intent.name } : {}),
        ...(intent.slug ? { slug: intent.slug } : {}),
      });
    }
  }, [signedIn, onCreateCloud, onExpired, onMoveToCloud]);
}
