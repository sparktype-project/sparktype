/**
 * Resume whatever the person was doing before they left for a magic link or checkout.
 *
 * The markers live in the URL and the intent lives in `localStorage`. Both are read once on
 * mount (and again when a late account refresh settles on "signed in") so a returning tab opens
 * the dialog it was using. Only an intent that says what it is waiting on is resumed: a
 * magic-link return needs `awaiting: 'magic-link'` and a signed-in account, a checkout return
 * needs `awaiting: 'checkout'`. Plain dialog state is left for its dialog to clear. A checkout
 * marker is always consumed on a return, and with no intent to resume the account is refreshed
 * so a return from the billing portal clears the banner.
 */
import { useEffect, useRef } from 'react';
import type { CreateSiteDialogInitial } from './CreateSiteDialog';
import { parseCheckoutReturn, CHECKOUT_RETURN_PARAM } from './checkoutReturn';
import {
  FORGOT_PASSWORD_PARAM,
  parseSignInReturn,
  SIGN_IN_EXPIRED_PARAM,
} from '@/features/sync/signInReturn';
import { peekPendingIntent, takeIntent } from '@/features/sync/signInIntent';
import { useAccountStore } from '@/core/services/sync/accountStore';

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
  onExpired(email: string | null, options: { forgotPassword: boolean }): void;
  onVerificationExpired(email: string | null): void;
}

export function useSignInResume({
  signedIn,
  onCreateCloud,
  onMoveToCloud,
  onExpired,
  onVerificationExpired,
}: UseSignInResumeOptions): void {
  const handled = useRef(false);

  useEffect(() => {
    if (handled.current) return;

    // (a) Back from Stripe: rebuild the cloud step and let it confirm the payment. The marker
    // goes whether or not an intent matches; a return from the billing portal has no intent,
    // and the account has to be asked again so its banner reflects the new billing state.
    if (parseCheckoutReturn(window.location).returning) {
      removeUrlMarkers([CHECKOUT_RETURN_PARAM]);

      const pending = peekPendingIntent();
      const intent = pending?.awaiting === 'checkout' ? pending.intent : null;

      if (intent?.type === 'create-cloud') {
        handled.current = true;
        onCreateCloud({
          step: 2,
          kind: 'cloud',
          ...(intent.name ? { name: intent.name } : {}),
          ...(intent.slug ? { slug: intent.slug } : {}),
          resumeCheckout: true,
        });
      } else if (intent?.type === 'move-to-cloud') {
        handled.current = true;
        takeIntent();
        onMoveToCloud({
          localSiteId: intent.localSiteId,
          ...(intent.slug ? { slug: intent.slug } : {}),
          resumeCheckout: true,
        });
      } else {
        handled.current = true;
        void useAccountStore.getState().refresh();
      }
      return;
    }

    // (b) A link that could not be used opens the matching expired state with the same
    // address. A verification link has no magic-link marker, so it gets the resend state.
    const linkReturn = parseSignInReturn(window.location);
    if (linkReturn.expired) {
      handled.current = true;
      const email = readLastSignInEmail();
      if (linkReturn.verificationExpired) onVerificationExpired(email);
      else onExpired(email, { forgotPassword: linkReturn.forgotPassword });
      removeUrlMarkers([
        SIGN_IN_EXPIRED_PARAM,
        FORGOT_PASSWORD_PARAM,
        'error',
        'error_description',
      ]);
      return;
    }

    // (c) Back from the magic link on the way to creating or moving a cloud site. Only a record
    // that was marked as waiting on a link can be a return; plain dialog state must never be
    // replayed. The dialog waits for the confirmed session too, otherwise it would ask to sign
    // in again.
    const pending = peekPendingIntent();
    if (pending?.awaiting !== 'magic-link' || !signedIn) return;

    const intent = pending.intent;
    handled.current = true;
    takeIntent();

    if (intent.type === 'move-to-cloud') {
      onMoveToCloud({
        localSiteId: intent.localSiteId,
        ...(intent.slug ? { slug: intent.slug } : {}),
      });
      return;
    }

    onCreateCloud({
      step: 2,
      kind: 'cloud',
      ...(intent.name ? { name: intent.name } : {}),
      ...(intent.slug ? { slug: intent.slug } : {}),
    });
  }, [signedIn, onCreateCloud, onExpired, onVerificationExpired, onMoveToCloud]);
}
