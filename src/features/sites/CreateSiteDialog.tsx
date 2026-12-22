/**
 * Create a site: choose where it lives, then name it.
 *
 * Local sites are created at once. Cloud sites need an address, a signed-in person and (when the
 * service enforces billing) a subscription. The dialog owns the whole flow short of the pages:
 * choosing, the address check, the sign-in gate, checkout and the return from checkout.
 */
import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowLeft,
  Cloud,
  CreditCard,
  Info,
  Laptop,
  Loader2,
} from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/core/components/ui/button';
import { Input } from '@/core/components/ui/input';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/core/components/ui/dialog';
import { useAppStore } from '@/core/state/useAppStore';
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
import { createLocalSite } from './createLocalSite';
import { CLOUD_DOMAIN, CLOUD_PRICE_LABEL, slugFromName } from './siteAddress';
import { beginCheckout, useCheckoutResume } from './useCheckoutResume';
import { rememberLastSignInEmail } from './useSignInResume';
import { useSlugAvailability, type SlugAvailability } from './useSlugAvailability';

export interface CreateSiteDialogInitial {
  step?: 1 | 2;
  kind?: 'local' | 'cloud';
  name?: string;
  slug?: string;
  resumeCheckout?: boolean;
}

interface CreateSiteDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initial?: CreateSiteDialogInitial;
  onManageCloudSites?(): void;
  onFixBilling?(): void;
  /**
   * Where checkout sends the browser. Injected by tests so they never navigate; the default
   * assigns the real location.
   */
  onNavigate?: (url: string) => void;
}

type SiteKind = 'local' | 'cloud';
type Step = 1 | 2;

const CLOUD_CREATE_ERROR = "We couldn't create your site. Check your connection and try again.";
const LOCAL_CREATE_ERROR = "We couldn't create your site. Try again.";
const ACCOUNT_UNREACHABLE = "We couldn't reach Sparktype Cloud. Check your connection and try again.";
const FORBIDDEN_ERROR = "You don't have permission to do that with this account.";

function defaultNavigate(url: string) {
  window.location.assign(url);
}

export function CreateSiteDialog({
  open,
  onOpenChange,
  initial,
  onManageCloudSites,
  onFixBilling,
  onNavigate = defaultNavigate,
}: CreateSiteDialogProps) {
  const navigate = useNavigate();
  const deleteSiteAndState = useAppStore((state) => state.deleteSiteAndState);

  const accountStatus = useAccountStore((state) => state.status);
  const accountEmail = useAccountStore((state) => state.email);
  const billing = useAccountStore((state) => state.billing);
  const remoteSites = useAccountStore((state) => state.remoteSites);
  const { signUp } = usePublicConfig();

  const [step, setStep] = useState<Step>(1);
  const [kind, setKind] = useState<SiteKind>('local');
  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [slugEdited, setSlugEdited] = useState(false);
  const [isSignInOpen, setIsSignInOpen] = useState(false);
  const [isVerifyOpen, setIsVerifyOpen] = useState(false);
  const [inlineError, setInlineError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [startingPayment, setStartingPayment] = useState(false);
  const [resumeCheckout, setResumeCheckout] = useState(false);
  const [forcedLimit, setForcedLimit] = useState(false);
  const [forcedSuspended, setForcedSuspended] = useState(false);
  const [forcedPayment, setForcedPayment] = useState(false);
  const [cloudNotAllowed, setCloudNotAllowed] = useState(false);
  const [availabilityOverride, setAvailabilityOverride] = useState<SlugAvailability | null>(null);

  const initialRef = useRef(initial);
  const localCardRef = useRef<HTMLDivElement>(null);
  const cloudCardRef = useRef<HTMLDivElement>(null);
  const nameInputRef = useRef<HTMLInputElement>(null);
  const creatingRef = useRef(false);
  const signInSentRef = useRef(false);

  useEffect(() => {
    initialRef.current = initial;
  }, [initial]);

  // Each opening starts from the caller's request; a parent re-render cannot reset the entries.
  useEffect(() => {
    if (!open) return;

    const start = initialRef.current;
    const resuming = Boolean(start?.resumeCheckout && start.name && start.slug);
    setStep(resuming ? 2 : (start?.step ?? 1));
    setKind(resuming ? 'cloud' : (start?.kind ?? 'local'));
    setName(start?.name ?? '');
    setSlug(start?.slug ?? (start?.name ? slugFromName(start.name) : ''));
    setSlugEdited(Boolean(start?.slug));
    setIsSignInOpen(false);
    setIsVerifyOpen(false);
    setInlineError(null);
    setCreating(false);
    setStartingPayment(false);
    setForcedLimit(false);
    setForcedSuspended(false);
    setForcedPayment(false);
    setCloudNotAllowed(false);
    setAvailabilityOverride(null);
    setResumeCheckout(Boolean(start?.resumeCheckout && start.name && start.slug));
    creatingRef.current = false;
  }, [open]);

  useEffect(() => {
    if (!open) return;
    if (step === 1) localCardRef.current?.focus();
    else if (step === 2) nameInputRef.current?.focus();
  }, [open, step]);

  const account = { status: accountStatus, billing, remoteSites };
  const refusal = canCreateCloudSite(account);
  const refusalReason = refusal.ok ? undefined : refusal.reason;
  const signedOut = accountStatus !== 'signed-in';
  const inviteOnly = signUp === 'invite' && signedOut;
  const limit = billing?.limits?.maxSites ?? 10;
  const limitReached = forcedLimit || refusalReason === 'site-limit';
  const lapsed = forcedSuspended || refusalReason === 'suspended';
  const cloudDisabled = limitReached || lapsed || cloudNotAllowed;
  const needsPayment =
    forcedPayment || (billing?.enforced === true && billing.state === 'none');

  const handleNameChange = (value: string) => {
    setName(value);
    if (!slugEdited) setSlug(slugFromName(value));
    setAvailabilityOverride(null);
    setInlineError(null);
  };

  const handleAddressChange = (value: string) => {
    setSlug(value);
    setSlugEdited(true);
    setAvailabilityOverride(null);
    setInlineError(null);
  };

  const handleOpenChange = (next: boolean) => {
    if (!next && creatingRef.current) return;
    if (!next) {
      resetCheckout();
      setIsSignInOpen(false);
      setIsVerifyOpen(false);
      // Nothing is left to resume: the person is done with this attempt.
      clearIntent();
    }
    onOpenChange(next);
  };

  // A dismissed sign-in dialog that never asked for a link leaves no intent behind, so a later
  // page load cannot reopen this step. Once a link is sent the record is marked as waiting on it.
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

  const openInviteSignIn = () => {
    if (step === 2 && kind === 'cloud' && name.trim() && slug) {
      rememberIntent({ type: 'create-cloud', name: name.trim(), slug });
    }
    setIsSignInOpen(true);
  };

  const handleBack = () => {
    if (creating || phase === 'confirming') return;
    setInlineError(null);
    setStep(1);
  };

  const handleContinue = () => {
    if (kind === 'cloud' && cloudDisabled) {
      setKind('local');
      return;
    }
    if (kind === 'cloud' && !slugEdited) setSlug(slugFromName(name));
    setInlineError(null);
    setStep(2);
  };

  const handleRadioKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    switch (event.key) {
      case 'ArrowRight':
      case 'ArrowDown':
        event.preventDefault();
        if (!cloudDisabled) {
          setKind('cloud');
          cloudCardRef.current?.focus();
        }
        break;
      case 'ArrowLeft':
      case 'ArrowUp':
        event.preventDefault();
        setKind('local');
        localCardRef.current?.focus();
        break;
      default:
        break;
    }
  };

  const handleLocalCreate = useCallback(async () => {
    const title = name.trim();
    if (!title || creatingRef.current) return;

    creatingRef.current = true;
    setCreating(true);

    try {
      const { siteId } = await createLocalSite({ title });
      onOpenChange(false);
      navigate(`/sites/${siteId}/edit`);
    } catch {
      toast.error(LOCAL_CREATE_ERROR);
    } finally {
      creatingRef.current = false;
      setCreating(false);
    }
  }, [name, navigate, onOpenChange]);

  const createCloudSite = useCallback(
    async (options: { skipSignInGate?: boolean } = {}) => {
      const title = name.trim();
      if (!title || !slug || creatingRef.current) return;

      if (!options.skipSignInGate) {
        // An account that has not been checked yet cannot be signed in or out; wait for it. An
        // unreachable service is never a reason to ask for a sign-in: the entries stay as they are.
        if (accountStatus === 'unknown') return;
        if (accountStatus === 'unreachable') {
          setInlineError(ACCOUNT_UNREACHABLE);
          return;
        }
        if (accountStatus === 'signed-out') {
          rememberIntent({ type: 'create-cloud', name: title, slug });
          setIsSignInOpen(true);
          return;
        }
      }

      creatingRef.current = true;
      setCreating(true);
      setInlineError(null);

      let siteId: string | null = null;

      try {
        ({ siteId } = await createLocalSite({ title }));
        await getSyncEngine().connect(siteId, { slug });
        // The sites page should show the new cloud site next time without a reload. Navigation
        // does not wait for it, and a failed list refresh changes nothing here.
        void useAccountStore.getState().refreshRemoteSites().catch(() => {});
        // A new cloud site starts Offline and empty: land on its pages, where the first one is a
        // single button away.
        onOpenChange(false);
        navigate(`/sites/${siteId}/pages`);
      } catch (error) {
        // The hook already left the confirming state, so a failed create never traps the person.

        // The local site was made for this attempt; never leave it behind if the cloud refused.
        if (siteId) {
          try {
            await deleteSiteAndState(siteId);
          } catch {
            // Best effort: reporting the creation failure matters more than the orphan cleanup.
          }
        }

        if (error instanceof ServiceError) {
          switch (error.code) {
            case 'slug_taken':
              setAvailabilityOverride({
                state: 'taken',
                ...(error.suggestion ? { suggestion: error.suggestion } : {}),
              });
              return;
            case 'slug_invalid':
              // The dialog stays on the cloud step so the address can be fixed in place.
              setAvailabilityOverride({ state: 'invalid', message: error.message });
              return;
            case 'forbidden':
              setInlineError(FORBIDDEN_ERROR);
              return;
            case 'email_not_verified':
              setIsVerifyOpen(true);
              return;
            case 'site_limit_reached':
              setForcedLimit(true);
              setKind('local');
              setStep(1);
              return;
            case 'payment_required':
              setForcedPayment(true);
              return;
            case 'suspended':
              setForcedSuspended(true);
              setKind('local');
              setStep(1);
              return;
            case 'cloud_sites_not_allowed':
              setCloudNotAllowed(true);
              setKind('local');
              setStep(1);
              return;
            case 'unauthorized':
              rememberIntent({ type: 'create-cloud', name: title, slug });
              setIsSignInOpen(true);
              return;
            default:
              break;
          }
        }

        setInlineError(CLOUD_CREATE_ERROR);
      } finally {
        creatingRef.current = false;
        setCreating(false);
      }
    },
    [accountStatus, deleteSiteAndState, name, navigate, onOpenChange, slug],
  );

  const completeCheckout = useCallback(async () => {
    setResumeCheckout(false);
    takeIntent();
    await createCloudSite({ skipSignInGate: true });
  }, [createCloudSite]);

  const {
    phase,
    checkAgain,
    reset: resetCheckout,
  } = useCheckoutResume({
    active: open && resumeCheckout,
    onActive: completeCheckout,
  });

  const checkedAvailability = useSlugAvailability(slug, {
    enabled:
      open && step === 2 && kind === 'cloud' && !signedOut && !inviteOnly && phase !== 'confirming',
  });
  const availability = availabilityOverride ?? checkedAvailability;

  const startPayment = useCallback(async () => {
    const title = name.trim();
    if (!title || !slug || startingPayment) return;

    setStartingPayment(true);
    setInlineError(null);
    resetCheckout();
    // Marked for checkout before the redirect: if the browser comes back before this tab can
    // tell, only a return marked this way may resume the step.
    rememberIntent({ type: 'create-cloud', name: title, slug }, { awaiting: 'checkout' });

    try {
      await beginCheckout({
        returnTo: window.location.origin,
        navigate: onNavigate,
      });
    } catch {
      setInlineError(CLOUD_CREATE_ERROR);
    } finally {
      setStartingPayment(false);
    }
  }, [name, onNavigate, resetCheckout, slug, startingPayment]);

  const handleCloudPrimary = () => {
    if (creating || phase === 'confirming') return;

    if (accountStatus === 'unknown') return;
    if (accountStatus === 'unreachable') {
      setInlineError(ACCOUNT_UNREACHABLE);
      return;
    }

    if (inviteOnly) {
      setIsSignInOpen(true);
      return;
    }

    if (signedOut) {
      rememberIntent({ type: 'create-cloud', name: name.trim(), slug });
      setIsSignInOpen(true);
      return;
    }

    if (needsPayment) {
      void startPayment();
      return;
    }

    void createCloudSite();
  };

  const availableForCreate = availability.state === 'available' || availability.state === 'error';
  const checkingAccount = accountStatus === 'unknown';
  const cloudPrimaryDisabled =
    creating ||
    startingPayment ||
    phase === 'confirming' ||
    checkingAccount ||
    !name.trim() ||
    !slug ||
    (!signedOut && !availableForCreate);

  const title =
    step === 1
      ? 'Create a site'
      : kind === 'local'
        ? 'Name your site'
        : inviteOnly
          ? 'Sparktype Cloud is coming soon'
          : 'Set up your cloud site';

  const primaryLabel = needsPayment ? 'Continue to payment' : 'Create site';

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-[560px]" showCloseButton={!creating}>
        <DialogHeader className="text-left">
          <div className="flex items-start gap-2">
            {step === 2 && (
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="-ml-2 h-8 w-8 shrink-0"
                aria-label="Back"
                disabled={creating || phase === 'confirming'}
                onClick={handleBack}
              >
                <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              </Button>
            )}
            <div className="space-y-2">
              <DialogTitle>{title}</DialogTitle>
              {step === 1 ? (
                <DialogDescription>Where should it live?</DialogDescription>
              ) : (
                <DialogDescription className="sr-only">
                  {kind === 'local'
                    ? 'Choose a name for your site.'
                    : 'Choose a name and an address for your cloud site.'}
                </DialogDescription>
              )}
            </div>
          </div>
        </DialogHeader>

        {step === 1 && (
          <div
            role="radiogroup"
            aria-label="Where should it live?"
            className="grid gap-3 pt-2 sm:grid-cols-2"
            onKeyDown={handleRadioKeyDown}
          >
            <div
              ref={localCardRef}
              role="radio"
              aria-checked={kind === 'local'}
              tabIndex={kind === 'local' ? 0 : -1}
              onClick={() => setKind('local')}
              onKeyDown={(event) => {
                if (event.key === ' ' || event.key === 'Enter') {
                  event.preventDefault();
                  setKind('local');
                }
              }}
              className={`cursor-pointer rounded-lg border p-4 transition-colors ${
                kind === 'local'
                  ? 'border-foreground ring-1 ring-foreground'
                  : 'border-border hover:border-foreground/40'
              }`}
            >
              <Laptop className="h-5 w-5" aria-hidden="true" />
              <p className="mt-3 font-medium">On this device</p>
              <p className="mt-1 text-sm font-medium">Free</p>
              <p className="mt-2 text-sm text-muted-foreground">
                Stays in this browser. Nothing is uploaded.
              </p>
            </div>

            <div
              ref={cloudCardRef}
              role="radio"
              aria-checked={kind === 'cloud'}
              aria-disabled={cloudDisabled || undefined}
              tabIndex={kind === 'cloud' ? 0 : -1}
              onClick={() => {
                if (!cloudDisabled) setKind('cloud');
              }}
              onKeyDown={(event) => {
                if ((event.key === ' ' || event.key === 'Enter') && !cloudDisabled) {
                  event.preventDefault();
                  setKind('cloud');
                }
              }}
              className={`rounded-lg border p-4 transition-colors ${
                cloudDisabled
                  ? 'border-border text-muted-foreground'
                  : kind === 'cloud'
                    ? 'cursor-pointer border-foreground ring-1 ring-foreground'
                    : 'cursor-pointer border-border hover:border-foreground/40'
              }`}
            >
              <Cloud className="h-5 w-5" aria-hidden="true" />
              <p className="mt-3 font-medium">On Sparktype Cloud</p>

              {inviteOnly ? (
                <div
                  onClick={(event) => event.stopPropagation()}
                  onKeyDown={(event) => event.stopPropagation()}
                >
                  <CloudComingSoon
                    className="mt-3"
                    onHaveInvite={openInviteSignIn}
                  />
                </div>
              ) : null}

              {!inviteOnly && cloudNotAllowed && (
                <>
                  <p className="mt-1 text-sm font-medium text-amber-600 dark:text-amber-400">
                    Cloud sites aren&apos;t available on this account yet.
                  </p>
                  <p className="mt-2 text-sm text-muted-foreground">
                    You can still make a site on this device.
                  </p>
                </>
              )}

              {!inviteOnly && !cloudNotAllowed && limitReached && (
                <>
                  <p className="mt-1 text-sm font-medium text-amber-600 dark:text-amber-400">
                    All {limit} cloud sites used
                  </p>
                  <p className="mt-2 text-sm">
                    Delete a cloud site you no longer need to make room for a new one.
                  </p>
                  <Button
                    type="button"
                    variant="link"
                    className="mt-1 h-auto px-0 text-sm"
                    onClick={(event) => {
                      event.stopPropagation();
                      onManageCloudSites?.();
                      onOpenChange(false);
                    }}
                  >
                    Manage cloud sites
                  </Button>
                </>
              )}

              {!inviteOnly && !cloudNotAllowed && !limitReached && lapsed && (
                <>
                  <p className="mt-1 text-sm font-medium text-amber-600 dark:text-amber-400">
                    Payment needed
                  </p>
                  <p className="mt-2 text-sm">
                    Your sites are offline. Fix your billing to create or move cloud sites.
                  </p>
                  <Button
                    type="button"
                    variant="link"
                    className="mt-1 h-auto px-0 text-sm"
                    onClick={(event) => {
                      event.stopPropagation();
                      onFixBilling?.();
                    }}
                  >
                    Fix billing
                  </Button>
                </>
              )}

              {!inviteOnly && !cloudNotAllowed && !limitReached && !lapsed && (
                <>
                  <p className="mt-1 text-sm font-medium">{CLOUD_PRICE_LABEL}</p>
                  <p className="mt-2 text-sm text-muted-foreground">
                    Syncs across your devices. Your address is name.{CLOUD_DOMAIN}, or use your
                    own domain.
                  </p>
                </>
              )}
            </div>
          </div>
        )}

        {step === 2 && kind === 'local' && (
          <div className="space-y-2 pt-2">
            <label htmlFor="create-site-name" className="text-sm font-medium">
              Site name
            </label>
            <Input
              ref={nameInputRef}
              id="create-site-name"
              value={name}
              onChange={(event) => handleNameChange(event.target.value)}
              disabled={creating}
            />
            <p className="text-sm text-muted-foreground">
              You can move it to Sparktype Cloud later.
            </p>
          </div>
        )}

        {step === 2 && kind === 'cloud' && inviteOnly && (
          <CloudComingSoon
            showHeading={false}
            className="pt-2"
            onHaveInvite={openInviteSignIn}
          />
        )}

        {step === 2 && kind === 'cloud' && !inviteOnly && (
          <div className="space-y-4 pt-2">
            <div className="space-y-2">
              <label htmlFor="create-cloud-name" className="text-sm font-medium">
                Site name
              </label>
              <Input
                ref={nameInputRef}
                id="create-cloud-name"
                value={name}
                onChange={(event) => handleNameChange(event.target.value)}
                disabled={creating || phase === 'confirming'}
              />
            </div>

            <AddressField
              value={slug}
              onChange={handleAddressChange}
              availability={availability}
              disabled={creating || phase === 'confirming'}
            />

            <p className="text-sm text-muted-foreground">
              You can add your own domain later in the site&apos;s settings.
            </p>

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
          </div>
        )}

        {inlineError && (
          <p role="alert" className="text-sm text-destructive">
            {inlineError}
          </p>
        )}

        <DialogFooter className="sm:items-center sm:justify-between">
          {(
            <>
              <p className="text-sm text-muted-foreground sm:mr-auto">Step {step} of 2</p>

              <div className="flex flex-col-reverse gap-2 sm:flex-row">
                <Button
                  type="button"
                  variant="outline"
                  disabled={creating}
                  onClick={() => handleOpenChange(false)}
                >
                  Cancel
                </Button>

                {step === 1 && (
                  <Button type="button" onClick={handleContinue}>
                    Continue
                  </Button>
                )}

                {step === 2 && kind === 'local' && (
                  <Button
                    type="button"
                    disabled={!name.trim() || creating}
                    onClick={() => void handleLocalCreate()}
                  >
                    {creating ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                        Creating...
                      </>
                    ) : (
                      'Create site'
                    )}
                  </Button>
                )}

                {step === 2 && kind === 'cloud' && !inviteOnly && (
                  <Button
                    type="button"
                    disabled={cloudPrimaryDisabled}
                    onClick={handleCloudPrimary}
                  >
                    {creating ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                        Creating...
                      </>
                    ) : checkingAccount ? (
                      'Checking your account'
                    ) : (
                      primaryLabel
                    )}
                  </Button>
                )}
              </div>
            </>
          )}
        </DialogFooter>

        <SignInDialog
          open={isSignInOpen}
          onOpenChange={handleSignInOpenChange}
          reason="create-cloud"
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
