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
import type { BillingSummary } from '@/core/services/sync/serviceClient';
import { getServiceClient, getSyncEngine } from '@/features/sync/engineInstance';
import { rememberIntent, takeIntent } from '@/features/sync/signInIntent';
import { SignInDialog } from '@/features/sync/SignInDialog';
import { AddressField } from './AddressField';
import { buildCheckoutReturnUrl } from './checkoutReturn';
import { createLocalSite } from './createLocalSite';
import { CLOUD_DOMAIN, CLOUD_PRICE_LABEL, slugFromName } from './siteAddress';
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
type CheckoutPhase = 'editing' | 'confirming' | 'cancelled';

const CLOUD_CREATE_ERROR = "We couldn't create your site. Check your connection and try again.";
const LOCAL_CREATE_ERROR = "We couldn't create your site. Try again.";
const CHECKOUT_POLL_INTERVAL_MS = 2_000;
const CHECKOUT_POLL_TIMEOUT_MS = 15_000;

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
  const billing = useAccountStore((state) => state.billing);
  const remoteSites = useAccountStore((state) => state.remoteSites);

  const [step, setStep] = useState<Step>(1);
  const [kind, setKind] = useState<SiteKind>('local');
  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [slugEdited, setSlugEdited] = useState(false);
  const [isSignInOpen, setIsSignInOpen] = useState(false);
  const [inlineError, setInlineError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [startingPayment, setStartingPayment] = useState(false);
  const [phase, setPhase] = useState<CheckoutPhase>('editing');
  const [resumeCheckout, setResumeCheckout] = useState(false);
  const [forcedLimit, setForcedLimit] = useState(false);
  const [forcedSuspended, setForcedSuspended] = useState(false);
  const [forcedPayment, setForcedPayment] = useState(false);
  const [availabilityOverride, setAvailabilityOverride] = useState<SlugAvailability | null>(null);

  const initialRef = useRef(initial);
  const localCardRef = useRef<HTMLDivElement>(null);
  const cloudCardRef = useRef<HTMLDivElement>(null);
  const nameInputRef = useRef<HTMLInputElement>(null);
  const creatingRef = useRef(false);
  const resumeStarted = useRef(false);
  const pollToken = useRef(0);

  useEffect(() => {
    initialRef.current = initial;
  }, [initial]);

  // Each opening starts from the caller's request; a parent re-render cannot reset the entries.
  useEffect(() => {
    if (!open) {
      pollToken.current += 1;
      return;
    }

    const start = initialRef.current;
    const resuming = Boolean(start?.resumeCheckout && start.name && start.slug);
    setStep(resuming ? 2 : (start?.step ?? 1));
    setKind(resuming ? 'cloud' : (start?.kind ?? 'local'));
    setName(start?.name ?? '');
    setSlug(start?.slug ?? (start?.name ? slugFromName(start.name) : ''));
    setSlugEdited(Boolean(start?.slug));
    setIsSignInOpen(false);
    setInlineError(null);
    setCreating(false);
    setStartingPayment(false);
    setPhase('editing');
    setForcedLimit(false);
    setForcedSuspended(false);
    setForcedPayment(false);
    setAvailabilityOverride(null);
    setResumeCheckout(Boolean(start?.resumeCheckout && start.name && start.slug));
    resumeStarted.current = false;
    creatingRef.current = false;
  }, [open]);

  useEffect(() => {
    if (!open) return;
    if (step === 1) localCardRef.current?.focus();
    else nameInputRef.current?.focus();
  }, [open, step]);

  useEffect(() => {
    return () => {
      pollToken.current += 1;
    };
  }, []);

  const account = { status: accountStatus, billing, remoteSites };
  const refusal = canCreateCloudSite(account);
  const refusalReason = refusal.ok ? undefined : refusal.reason;
  const signedOut = accountStatus !== 'signed-in';
  const limit = billing?.limits?.maxSites ?? 10;
  const limitReached = forcedLimit || refusalReason === 'site-limit';
  const lapsed = forcedSuspended || refusalReason === 'suspended';
  const cloudDisabled = limitReached || lapsed;
  const needsPayment =
    forcedPayment || (billing?.enforced === true && billing.state === 'none');

  const checkedAvailability = useSlugAvailability(slug, {
    enabled: open && step === 2 && kind === 'cloud' && !signedOut && phase !== 'confirming',
  });
  const availability = availabilityOverride ?? checkedAvailability;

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
      pollToken.current += 1;
      setIsSignInOpen(false);
    }
    onOpenChange(next);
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

      if (!options.skipSignInGate && accountStatus !== 'signed-in') {
        rememberIntent({ type: 'create-cloud', name: title, slug });
        setIsSignInOpen(true);
        return;
      }

      creatingRef.current = true;
      setCreating(true);
      setInlineError(null);

      let siteId: string | null = null;

      try {
        ({ siteId } = await createLocalSite({ title }));
        await getSyncEngine().connect(siteId, { slug });
        onOpenChange(false);
        navigate(`/sites/${siteId}/edit`);
      } catch (error) {
        // Leave the confirming state so a failed create never traps the person in a busy step.
        setPhase('editing');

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

  const startPayment = useCallback(async () => {
    const title = name.trim();
    if (!title || !slug || startingPayment) return;

    setStartingPayment(true);
    setInlineError(null);
    setPhase('editing');
    rememberIntent({ type: 'create-cloud', name: title, slug });

    try {
      const { url } = await getServiceClient().startCheckout({
        returnTo: buildCheckoutReturnUrl(window.location.origin),
      });
      onNavigate(url);
    } catch {
      setInlineError(CLOUD_CREATE_ERROR);
    } finally {
      setStartingPayment(false);
    }
  }, [name, onNavigate, slug, startingPayment]);

  const pollBilling = useCallback(async () => {
    const token = ++pollToken.current;
    resumeStarted.current = true;
    setPhase('confirming');
    setInlineError(null);

    const startedAt = Date.now();
    let first = true;

    for (;;) {
      if (!first && Date.now() - startedAt >= CHECKOUT_POLL_TIMEOUT_MS) break;
      first = false;

      try {
        const summary: BillingSummary = await getServiceClient().getBilling();
        if (token !== pollToken.current) return;

        if (summary.state === 'active') {
          takeIntent();
          await createCloudSite({ skipSignInGate: true });
          return;
        }
      } catch {
        if (token !== pollToken.current) return;
      }

      if (token !== pollToken.current) return;
      await new Promise<void>((resolve) => {
        setTimeout(resolve, CHECKOUT_POLL_INTERVAL_MS);
      });
      if (token !== pollToken.current) return;
    }

    setPhase('cancelled');
  }, [createCloudSite]);

  useEffect(() => {
    if (!open || !resumeCheckout || resumeStarted.current) return;
    void pollBilling();
  }, [open, resumeCheckout, pollBilling]);

  const handleCloudPrimary = () => {
    if (creating || phase === 'confirming') return;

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
  const cloudPrimaryDisabled =
    creating ||
    startingPayment ||
    phase === 'confirming' ||
    !name.trim() ||
    !slug ||
    (!signedOut && !availableForCreate);

  const title =
    step === 1
      ? 'Create a site'
      : kind === 'local'
        ? 'Name your site'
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

              {limitReached && (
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

              {!limitReached && lapsed && (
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

              {!limitReached && !lapsed && (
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

        {step === 2 && kind === 'cloud' && (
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
                  onClick={() => {
                    resumeStarted.current = false;
                    void pollBilling();
                  }}
                >
                  Already paid? Check again
                </button>
              </div>
            )}

            {needsPayment && phase === 'editing' && (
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

            {step === 2 && kind === 'cloud' && (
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
                ) : (
                  primaryLabel
                )}
              </Button>
            )}
          </div>
        </DialogFooter>

        <SignInDialog
          open={isSignInOpen}
          onOpenChange={setIsSignInOpen}
          reason="create-cloud"
        />
      </DialogContent>
    </Dialog>
  );
}
