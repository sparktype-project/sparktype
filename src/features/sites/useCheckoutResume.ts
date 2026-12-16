/**
 * The return from Stripe checkout, shared by the create and move dialogs.
 *
 * The service sends the browser back with one marker whether the person paid or cancelled, so
 * the only way to know is the billing state: poll it for a short window after the return, then
 * say nothing was charged if it never becomes active. A window in which every check failed is
 * not a cancellation: offline, a 401 or a server problem could hide a real payment, so it gets
 * its own `unconfirmed` phase. `checkAgain` lets someone who finished paying late retry without
 * reloading.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import type { BillingSummary, ServiceClient } from '@/core/services/sync/serviceClient';
import { useAccountStore } from '@/core/services/sync/accountStore';
import { reportTermsRefusal } from '@/core/services/sync/termsGate';
import { getServiceClient } from '@/features/sync/engineInstance';
import { buildCheckoutReturnUrl } from './checkoutReturn';

export type CheckoutResumePhase = 'idle' | 'confirming' | 'cancelled' | 'unconfirmed';

export const CHECKOUT_POLL_INTERVAL_MS = 2_000;
export const CHECKOUT_POLL_TIMEOUT_MS = 15_000;

/** The client the hook needs; tests inject a small fake. */
export type CheckoutResumeClient = Pick<ServiceClient, 'getBilling'>;
/** The client `beginCheckout` needs; tests inject a small fake. */
export type CheckoutStartClient = Pick<ServiceClient, 'startCheckout'>;

export interface UseCheckoutResumeOptions {
  /** Start polling when this becomes true, and stop when it becomes false. */
  active: boolean;
  /** Called once the billing state is active. Checkout no longer polls after it returns. */
  onActive(): void | Promise<void>;
  client?: CheckoutResumeClient;
}

export interface CheckoutResume {
  phase: CheckoutResumePhase;
  /** Retry after the polling window closed without an active subscription. */
  checkAgain(): void;
  /** Stop polling and return to idle, for example when the dialog closes or payment restarts. */
  reset(): void;
}

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

/**
 * Poll billing every two seconds for up to fifteen seconds. The first check runs immediately:
 * by the time the browser reaches the return URL the webhook has usually already landed.
 */
export function useCheckoutResume({
  active,
  onActive,
  client,
}: UseCheckoutResumeOptions): CheckoutResume {
  const [phase, setPhase] = useState<CheckoutResumePhase>('idle');
  const attempt = useRef(0);
  const onActiveRef = useRef(onActive);
  const clientRef = useRef(client);

  useEffect(() => {
    onActiveRef.current = onActive;
    clientRef.current = client;
  }, [onActive, client]);

  const reset = useCallback(() => {
    attempt.current += 1;
    setPhase('idle');
  }, []);

  const poll = useCallback(async () => {
    const token = ++attempt.current;
    setPhase('confirming');

    const startedAt = Date.now();
    // One clean answer is enough to trust a non-active state; a window of nothing but failures
    // cannot tell a cancellation from a lost connection.
    let heardFromService = false;

    for (let first = true; ; first = false) {
      if (!first && Date.now() - startedAt >= CHECKOUT_POLL_TIMEOUT_MS) break;

      let summary: BillingSummary | null = null;
      try {
        summary = await (clientRef.current ?? getServiceClient()).getBilling();
        heardFromService = true;
      } catch {
        // A failed check is not proof of cancellation; keep trying inside the window.
        summary = null;
      }

      if (token !== attempt.current) return;

      if (summary?.state === 'active') {
        setPhase('idle');
        // Before the caller decides what to do next, make the account store agree that the
        // person is paid up: `canCreateCloudSite` and `needsPayment` read it.
        try {
          await useAccountStore.getState().refresh();
        } catch {
          // The payment is confirmed either way; a failed refresh just leaves older data.
        }
        try {
          await onActiveRef.current();
        } catch {
          // The caller reports its own failure; the checkout itself is done polling.
        }
        return;
      }

      await wait(CHECKOUT_POLL_INTERVAL_MS);
      if (token !== attempt.current) return;
    }

    setPhase(heardFromService ? 'cancelled' : 'unconfirmed');
  }, []);

  useEffect(() => {
    if (!active) {
      reset();
      return;
    }

    void poll();

    return () => {
      attempt.current += 1;
    };
  }, [active, poll, reset]);

  const checkAgain = useCallback(() => {
    void poll();
  }, [poll]);

  return { phase, checkAgain, reset };
}

/**
 * Remember the return address, ask the service for a checkout session and send the browser to
 * it. The caller stores its own intent before calling so a sign-in or reload can resume.
 */
export async function beginCheckout(options: {
  returnTo: string;
  navigate(url: string): void;
  client?: CheckoutStartClient;
}): Promise<void> {
  try {
    const { url } = await (options.client ?? getServiceClient()).startCheckout({
      returnTo: buildCheckoutReturnUrl(options.returnTo),
    });
    options.navigate(url);
  } catch (error) {
    // Checkout is the person's own action, so a terms refusal may open the dialog.
    reportTermsRefusal(error);
    throw error;
  }
}
