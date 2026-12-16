/* eslint-disable react-refresh/only-export-components */
/**
 * The billing problem banner on the sites page, and the one action that fixes it.
 *
 * Past due is a warning: everything still works until the grace date. Suspended or canceled is an
 * error: cloud sites are offline, but they can still be opened to read and download. Fix billing
 * prefers the Stripe portal; an account with no customer yet has no portal, so it starts checkout
 * instead.
 */
import { useCallback } from 'react';
import { AlertCircle, AlertTriangle } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/core/components/ui/button';
import type { BillingBanner as BillingBannerState } from '@/core/services/sync/accountStore';
import { ServiceError } from '@/core/services/sync/serviceClient';
import { reportTermsRefusal } from '@/core/services/sync/termsGate';
import { getServiceClient } from '@/features/sync/engineInstance';
import { buildCheckoutReturnUrl } from './checkoutReturn';

export const FIX_BILLING_FAILED = "We couldn't open billing. Try again.";
export const BILLING_MONTHS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

/** "14 Dec", as the banner copy asks for; null for a missing or unparseable date. */
export function formatGraceDate(value: string | null): string | null {
  if (!value) return null;

  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;

  return `${date.getDate()} ${BILLING_MONTHS[date.getMonth()]}`;
}

function defaultNavigate(url: string): void {
  window.location.assign(url);
}

/**
 * Open Stripe's billing portal, or start checkout when there is no customer yet. Never throws:
 * a failure becomes a toast.
 */
export function useFixBilling(navigate: (url: string) => void = defaultNavigate): () => Promise<void> {
  return useCallback(async () => {
    const client = getServiceClient();

    try {
      const { url } = await client.openPortal();
      navigate(url);
      return;
    } catch (error) {
      // The terms dialog explains this one; a billing toast on top of it would contradict it.
      if (reportTermsRefusal(error)) return;
      if (!(error instanceof ServiceError) || error.code !== 'not_found') {
        toast.error(FIX_BILLING_FAILED);
        return;
      }
    }

    try {
      const { url } = await client.startCheckout({
        returnTo: buildCheckoutReturnUrl(window.location.origin),
      });
      navigate(url);
    } catch (error) {
      if (!reportTermsRefusal(error)) toast.error(FIX_BILLING_FAILED);
    }
  }, [navigate]);
}

interface BillingBannerProps {
  billing: BillingBannerState;
  onFixBilling: () => void;
}

export function BillingBanner({ billing, onFixBilling }: BillingBannerProps) {
  if (!billing) return null;

  const action = (
    <Button type="button" onClick={onFixBilling} className="shrink-0 rounded-full">
      Fix billing
    </Button>
  );

  if (billing.kind === 'past-due') {
    const grace = formatGraceDate(billing.graceUntil);

    return (
      <section
        role="status"
        aria-label="Billing problem"
        className="flex flex-wrap items-center justify-between gap-3 border-b border-amber-300 bg-amber-50 px-4 py-2 text-sm text-amber-900 dark:border-amber-700/60 dark:bg-amber-950/40 dark:text-amber-100"
      >
        <span className="flex items-center gap-2">
          <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
          {grace
            ? `Your last payment failed. Update your card by ${grace} to keep your sites online.`
            : 'Your last payment failed. Update your card to keep your sites online.'}
        </span>
        {action}
      </section>
    );
  }

  return (
    <section
      role="alert"
      aria-label="Billing problem"
      className="flex flex-wrap items-center justify-between gap-3 border-b border-destructive/30 bg-destructive/5 px-4 py-2 text-sm text-foreground"
    >
      <span className="flex items-start gap-2">
        <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-destructive" aria-hidden="true" />
        <span>
          <strong className="block font-semibold">Your sites are offline.</strong>
          <span className="text-muted-foreground">
            Fix your billing to bring them back. You can still open them to read and download.
          </span>
        </span>
      </span>
      {action}
    </section>
  );
}
