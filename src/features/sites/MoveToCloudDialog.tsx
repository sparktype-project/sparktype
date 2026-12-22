/**
 * Move a local site to Sparktype Cloud.
 *
 * The site never leaves this device: the dialog asks for an address, checks the same account
 * gates as the create dialog (sign-in, payment, site limit, suspension), then uploads the first
 * version and shows where the site now lives. A failed move leaves the local site untouched and
 * offers another try; the engine removes the empty remote site.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  CreditCard,
  Info,
  Loader2,
} from 'lucide-react';
import { Button } from '@/core/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/core/components/ui/dialog';
import { canCreateCloudSite, useAccountStore } from '@/core/services/sync/accountStore';
import { ServiceError } from '@/core/services/sync/serviceClient';
import { usePublicConfig } from '@/core/services/sync/usePublicConfig';
import { getSyncEngine } from '@/features/sync/engineInstance';
import { CloudComingSoon } from '@/features/sync/CloudComingSoon';
import {
  clearIntent,
  markIntentAwaiting,
  rememberIntent,
  takeIntent,
} from '@/features/sync/signInIntent';
import { SignInDialog } from '@/features/sync/SignInDialog';
import { AddressField } from './AddressField';
import { CLOUD_PRICE_LABEL, slugFromName } from './siteAddress';
import { beginCheckout, useCheckoutResume } from './useCheckoutResume';
import { rememberLastSignInEmail } from './useSignInResume';
import { useSlugAvailability, type SlugAvailability } from './useSlugAvailability';

export interface MoveToCloudSite {
  id: string;
  name: string;
}

export interface MoveToCloudDialogInitial {
  slug?: string;
  resumeCheckout?: boolean;
}

interface MoveToCloudDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  site: MoveToCloudSite | null;
  initial?: MoveToCloudDialogInitial;
  onOpenSite?(siteId: string): void;
  /** Opens the flow that takes the site online. */
  onTakeOnline?(siteId: string): void;
  onFixBilling?(): void;
  /** Where checkout sends the browser. Injected by tests so they never navigate. */
  onNavigate?(url: string): void;
}

type MoveView = 'choose' | 'uploading' | 'done' | 'failed';

interface Progress {
  done: number;
  total: number;
}

const ALREADY_CONNECTED = 'Site is already connected';
const PAYMENT_START_ERROR = "We couldn't start the checkout. Check your connection and try again.";
const ACCOUNT_UNREACHABLE = "We couldn't reach Sparktype Cloud. Check your connection and try again.";
const FORBIDDEN_ERROR = "You don't have permission to do that with this account.";

function defaultNavigate(url: string) {
  window.location.assign(url);
}

export function MoveToCloudDialog({
  open,
  onOpenChange,
  site,
  initial,
  onOpenSite,
  onTakeOnline,
  onFixBilling,
  onNavigate = defaultNavigate,
}: MoveToCloudDialogProps) {
  const accountStatus = useAccountStore((state) => state.status);
  const accountEmail = useAccountStore((state) => state.email);
  const billing = useAccountStore((state) => state.billing);
  const remoteSites = useAccountStore((state) => state.remoteSites);
  const { signUp } = usePublicConfig();

  const [view, setView] = useState<MoveView>('choose');
  const [slug, setSlug] = useState('');
  const [progress, setProgress] = useState<Progress>({ done: 0, total: 0 });
  const [availabilityOverride, setAvailabilityOverride] = useState<SlugAvailability | null>(null);
  const [forcedLimit, setForcedLimit] = useState(false);
  const [forcedSuspended, setForcedSuspended] = useState(false);
  const [forcedPayment, setForcedPayment] = useState(false);
  const [cloudNotAllowed, setCloudNotAllowed] = useState(false);
  const [isSignInOpen, setIsSignInOpen] = useState(false);
  const [isVerifyOpen, setIsVerifyOpen] = useState(false);
  const [startingPayment, setStartingPayment] = useState(false);
  const [inlineError, setInlineError] = useState<string | null>(null);
  const [resumeCheckout, setResumeCheckout] = useState(false);

  const initialRef = useRef(initial);
  const attemptRef = useRef(0);
  const signInSentRef = useRef(false);
  const siteId = site?.id ?? null;
  const siteName = site?.name ?? '';

  useEffect(() => {
    initialRef.current = initial;
  }, [initial]);

  // Each opening starts from the caller's request; a parent re-render cannot reset entries.
  useEffect(() => {
    if (!open) {
      attemptRef.current += 1;
      return;
    }

    const start = initialRef.current;
    setView('choose');
    setSlug(start?.slug ?? slugFromName(siteName));
    setProgress({ done: 0, total: 0 });
    setAvailabilityOverride(null);
    setForcedLimit(false);
    setForcedSuspended(false);
    setForcedPayment(false);
    setCloudNotAllowed(false);
    setIsSignInOpen(false);
    setIsVerifyOpen(false);
    setStartingPayment(false);
    setInlineError(null);
    setResumeCheckout(Boolean(start?.resumeCheckout));
  }, [open, siteId, siteName]);

  const account = { status: accountStatus, billing, remoteSites };
  const refusal = canCreateCloudSite(account);
  const refusalReason = refusal.ok ? undefined : refusal.reason;
  const signedOut = accountStatus !== 'signed-in';
  const inviteOnly = signUp === 'invite' && signedOut;
  const limit = billing?.limits?.maxSites ?? 10;
  const limitReached = forcedLimit || refusalReason === 'site-limit';
  const lapsed = forcedSuspended || refusalReason === 'suspended';
  const needsPayment = forcedPayment || (billing?.enforced === true && billing.state === 'none');

  const checkedAvailability = useSlugAvailability(slug, {
    enabled: open && view === 'choose' && !signedOut && !inviteOnly && !cloudNotAllowed && !limitReached && !lapsed,
  });
  const availability = availabilityOverride ?? checkedAvailability;

  const startUpload = useCallback(async () => {
    if (!siteId || !slug) return;

    // An unchecked or unreachable account cannot be signed in or out; asking the engine would
    // only turn a connection problem into the upload's own failure view.
    if (accountStatus === 'unknown') return;
    if (accountStatus === 'unreachable') {
      setInlineError(ACCOUNT_UNREACHABLE);
      return;
    }

    const attempt = ++attemptRef.current;
    const isCurrent = () => attempt === attemptRef.current;

    setView('uploading');
    setProgress({ done: 0, total: 0 });
    setInlineError(null);

    try {
      await getSyncEngine().connect(siteId, {
        slug,
        onProgress: (next) => {
          if (isCurrent()) setProgress(next);
        },
      });
      if (!isCurrent()) return;
      // The sites page should show this site as a cloud row without a reload. The done state
      // does not wait for the list, and a failed refresh changes nothing about the move.
      void useAccountStore.getState().refreshRemoteSites().catch(() => {});
      setView('done');
    } catch (error) {
      if (!isCurrent()) return;

      // The engine refuses to connect a site that already has sync state. It is already done.
      if (error instanceof Error && error.message === ALREADY_CONNECTED) {
        setView('done');
        return;
      }

      if (error instanceof ServiceError) {
        switch (error.code) {
          case 'slug_taken':
            setAvailabilityOverride({
              state: 'taken',
              ...(error.suggestion ? { suggestion: error.suggestion } : {}),
            });
            setView('choose');
            return;
          case 'slug_invalid':
            // Back to the address step with the service's own wording, not an upload failure.
            setAvailabilityOverride({ state: 'invalid', message: error.message });
            setView('choose');
            return;
          case 'forbidden':
            setInlineError(FORBIDDEN_ERROR);
            setView('choose');
            return;
          case 'email_not_verified':
            setIsVerifyOpen(true);
            setView('choose');
            return;
          case 'site_limit_reached':
            setForcedLimit(true);
            setView('choose');
            return;
          case 'payment_required':
            setForcedPayment(true);
            setView('choose');
            return;
          case 'suspended':
            setForcedSuspended(true);
            setView('choose');
            return;
          case 'cloud_sites_not_allowed':
            setCloudNotAllowed(true);
            setView('choose');
            return;
          case 'unauthorized':
            rememberIntent({ type: 'move-to-cloud', localSiteId: siteId, slug });
            setView('choose');
            setIsSignInOpen(true);
            return;
          default:
            break;
        }
      }

      setView('failed');
    }
  }, [accountStatus, siteId, slug]);

  const completeCheckout = useCallback(async () => {
    setResumeCheckout(false);
    takeIntent();
    await startUpload();
  }, [startUpload]);

  const {
    phase,
    checkAgain,
    reset: resetCheckout,
  } = useCheckoutResume({
    active: open && resumeCheckout && view === 'choose',
    onActive: completeCheckout,
  });

  const startPayment = useCallback(async () => {
    if (!siteId || !slug || startingPayment) return;

    setStartingPayment(true);
    setInlineError(null);
    resetCheckout();
    rememberIntent({ type: 'move-to-cloud', localSiteId: siteId, slug }, { awaiting: 'checkout' });

    try {
      await beginCheckout({
        returnTo: window.location.origin,
        navigate: onNavigate,
      });
    } catch {
      setInlineError(PAYMENT_START_ERROR);
    } finally {
      setStartingPayment(false);
    }
  }, [onNavigate, resetCheckout, siteId, slug, startingPayment]);

  const handleOpenChange = (next: boolean) => {
    // A first upload cannot be resumed by reopening: the engine would say it is already connected.
    if (!next && view === 'uploading') return;

    if (!next) {
      attemptRef.current += 1;
      resetCheckout();
      setIsSignInOpen(false);
      setIsVerifyOpen(false);
      // Nothing is left to resume: the person is done with this attempt.
      clearIntent();
    }

    onOpenChange(next);
  };

  // A dismissed sign-in dialog that never asked for a link leaves no intent behind.
  const handleSignInOpenChange = useCallback((next: boolean) => {
    if (next) {
      signInSentRef.current = false;
    } else if (!signInSentRef.current) {
      clearIntent();
    }
    setIsSignInOpen(next);
  }, []);

  const handleSignInSent = useCallback(
    (email: string, context?: { forgotPassword?: boolean }) => {
      signInSentRef.current = true;
      rememberLastSignInEmail(email);
      // A forgotten-password link goes to the account page, not back into this flow.
      if (!context?.forgotPassword) markIntentAwaiting('magic-link');
    },
    [],
  );

  const handlePrimary = () => {
    if (view !== 'choose' || startingPayment || phase === 'confirming') return;

    if (accountStatus === 'unknown') return;
    if (accountStatus === 'unreachable') {
      setInlineError(ACCOUNT_UNREACHABLE);
      return;
    }

    if (signedOut) {
      if (!siteId) return;
      rememberIntent({ type: 'move-to-cloud', localSiteId: siteId, slug });
      setIsSignInOpen(true);
      return;
    }

    if (needsPayment) {
      void startPayment();
      return;
    }

    void startUpload();
  };

  const handleAddressChange = (value: string) => {
    setSlug(value);
    setAvailabilityOverride(null);
    setInlineError(null);
  };

  const openInviteSignIn = () => {
    if (!siteId) return;
    rememberIntent({ type: 'move-to-cloud', localSiteId: siteId, slug });
    setIsSignInOpen(true);
  };

  if (!site) return null;

  const availableForMove = availability.state === 'available' || availability.state === 'error';
  const checkingAccount = accountStatus === 'unknown';
  const primaryDisabled =
    startingPayment ||
    phase === 'confirming' ||
    checkingAccount ||
    !slug ||
    (!signedOut && !availableForMove);

  // The notice states end with their own Close; two controls with that name would confuse.
  const noticeOnly = view === 'choose' && (limitReached || lapsed || cloudNotAllowed);

  const title =
    view === 'done'
      ? `${site.name} is on Sparktype Cloud`
      : view === 'failed'
        ? `Couldn't move ${site.name}`
        : view === 'uploading'
          ? `Moving ${site.name}`
          : cloudNotAllowed
            ? "Cloud sites aren't available on this account yet"
            : lapsed
              ? 'Payment needed'
              : `Move ${site.name} to Sparktype Cloud`;

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent
        className="sm:max-w-[520px]"
        showCloseButton={view !== 'uploading' && !noticeOnly}
      >
        <DialogHeader className="text-left">
          <DialogTitle className="flex items-center gap-2">
            {view === 'done' && (
              <CheckCircle2 className="h-5 w-5 shrink-0 text-green-600 dark:text-green-400" aria-hidden="true" />
            )}
            {view === 'failed' && (
              <AlertTriangle className="h-5 w-5 shrink-0 text-destructive" aria-hidden="true" />
            )}
            {title}
          </DialogTitle>
          {view === 'choose' && !inviteOnly && !cloudNotAllowed && !limitReached && !lapsed && (
            <DialogDescription>
              It stays on this device and starts syncing.
            </DialogDescription>
          )}
        </DialogHeader>

        {view === 'choose' && cloudNotAllowed && (
          <p className="text-sm text-muted-foreground">
            This site stays on this device. You can keep working on it here.
          </p>
        )}

        {view === 'choose' && !cloudNotAllowed && limitReached && (
          <div className="space-y-2">
            <p className="text-sm font-medium text-amber-600 dark:text-amber-400">
              All {limit} cloud sites used.
            </p>
            <p className="text-sm text-muted-foreground">
              Delete a cloud site you no longer need to make room for a new one.
            </p>
          </div>
        )}

        {view === 'choose' && !cloudNotAllowed && !limitReached && lapsed && (
          <p className="text-sm text-muted-foreground">
            Your sites are offline. Fix your billing to create or move cloud sites.
          </p>
        )}

        {view === 'choose' && inviteOnly && (
          <CloudComingSoon onHaveInvite={openInviteSignIn} />
        )}

        {view === 'choose' && !inviteOnly && !cloudNotAllowed && !limitReached && !lapsed && (
          <div className="space-y-4 pt-2">
            <AddressField
              value={slug}
              onChange={handleAddressChange}
              availability={availability}
              disabled={startingPayment || phase === 'confirming'}
            />

            {phase === 'confirming' && (
              <p
                role="status"
                className="flex items-center gap-2 rounded-md bg-muted px-3 py-2 text-sm text-foreground"
              >
                <Loader2 className="h-4 w-4 shrink-0 animate-spin" aria-hidden="true" />
                Confirming your payment
              </p>
            )}

            {phase === 'cancelled' && (
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-md bg-muted px-3 py-2 text-sm text-foreground">
                <Info className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>Payment cancelled. You weren&apos;t charged.</span>
                <button
                  type="button"
                  className="font-medium underline underline-offset-4"
                  onClick={checkAgain}
                >
                  Already paid? Check again
                </button>
              </div>
            )}

            {phase === 'unconfirmed' && (
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-md bg-muted px-3 py-2 text-sm text-foreground">
                <Info className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>We couldn&apos;t confirm your payment. If you paid, try again in a moment.</span>
                <button
                  type="button"
                  className="font-medium underline underline-offset-4"
                  onClick={checkAgain}
                >
                  Check again
                </button>
              </div>
            )}

            {needsPayment && phase === 'idle' && (
              <div className="flex items-start gap-2 rounded-md bg-muted px-3 py-2 text-sm text-foreground">
                <CreditCard className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <p>
                  {CLOUD_PRICE_LABEL}. You&apos;ll pay on the next screen, and you can cancel at
                  any time.
                </p>
              </div>
            )}

            {inlineError && (
              <p role="alert" className="text-sm text-destructive">
                {inlineError}
              </p>
            )}
          </div>
        )}

        {view === 'uploading' && (
          <div className="space-y-3">
            <div
              role="progressbar"
              aria-label={`Uploading ${site.name}`}
              aria-valuemin={0}
              aria-valuemax={progress.total || 1}
              aria-valuenow={progress.done}
              aria-valuetext={`${progress.done} of ${progress.total} files`}
              className="h-2 w-full overflow-hidden rounded-full bg-muted"
            >
              <div
                className="h-full rounded-full bg-primary transition-[width]"
                style={{
                  width: `${progress.total > 0 ? Math.round((progress.done / progress.total) * 100) : 0}%`,
                }}
              />
            </div>
            <p className="text-sm text-muted-foreground" role="status">
              Uploading your site. Keep this tab open until it&apos;s done.
            </p>
          </div>
        )}

        {view === 'failed' && (
          <p role="alert" className="text-sm text-destructive">
            The upload stopped at {progress.done} of {progress.total} files. {site.name} is still
            on this device and nothing was lost. Check your connection and try again.
          </p>
        )}

        <DialogFooter className="sm:justify-end">
          {view === 'choose' && cloudNotAllowed && (
            <Button type="button" onClick={() => handleOpenChange(false)}>
              Close
            </Button>
          )}

          {view === 'choose' && !cloudNotAllowed && limitReached && (
            <Button type="button" onClick={() => handleOpenChange(false)}>
              Close
            </Button>
          )}

          {view === 'choose' && !cloudNotAllowed && !limitReached && lapsed && (
            <>
              <Button type="button" variant="outline" onClick={() => handleOpenChange(false)}>
                Close
              </Button>
              <Button type="button" onClick={onFixBilling}>
                Fix billing
              </Button>
            </>
          )}

          {view === 'choose' && inviteOnly && (
            <Button type="button" variant="outline" onClick={() => handleOpenChange(false)}>
              Cancel
            </Button>
          )}

          {view === 'choose' && !inviteOnly && !cloudNotAllowed && !limitReached && !lapsed && (
            <>
              <Button type="button" variant="outline" onClick={() => handleOpenChange(false)}>
                Cancel
              </Button>
              <Button type="button" disabled={primaryDisabled} onClick={handlePrimary}>
                {startingPayment ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                    Starting payment...
                  </>
                ) : checkingAccount ? (
                  'Checking your account'
                ) : needsPayment ? (
                  'Continue to payment'
                ) : (
                  'Move to Sparktype Cloud'
                )}
              </Button>
            </>
          )}

          {view === 'done' && (
            <>
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  onOpenSite?.(site.id);
                  handleOpenChange(false);
                }}
              >
                Edit site
              </Button>
              <Button
                type="button"
                onClick={() => {
                  onTakeOnline?.(site.id);
                  handleOpenChange(false);
                }}
              >
                Go live
              </Button>
            </>
          )}

          {view === 'failed' && (
            <>
              <Button type="button" variant="outline" onClick={() => handleOpenChange(false)}>
                Cancel
              </Button>
              <Button type="button" onClick={() => void startUpload()}>
                Try again
              </Button>
            </>
          )}
        </DialogFooter>

        <SignInDialog
          open={isSignInOpen}
          onOpenChange={handleSignInOpenChange}
          reason="move-to-cloud"
          openToSignIn
          onSent={handleSignInSent}
        />

        <SignInDialog
          open={isVerifyOpen}
          onOpenChange={setIsVerifyOpen}
          mode="verify-email"
          initialEmail={accountEmail ?? undefined}
        />
      </DialogContent>
    </Dialog>
  );
}
