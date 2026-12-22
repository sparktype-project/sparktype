/**
 * Sign in to Sparktype Cloud, create an account, or finish verifying an email.
 *
 * One dialog, several screens: password sign-in, account creation, the verification notice after
 * sign-up, the "verify your email" notice for an unverified sign-in (and for a cloud action the
 * service refused), the link-sent notice for a magic link or a forgotten password, and the
 * expired-link state a bad link returns to.
 *
 * `signInIntent`, `signInReturn` and `useSignInResume` work together: a magic link or a
 * verification link lands on the same return URL, and the intent stored before the dialog opened
 * is resumed once the session exists. The return parser also distinguishes a failed verification
 * link and carries a forgotten-password marker back into the expired screen. Signing in with a
 * password refreshes the account store so the action that opened the dialog can continue straight
 * away.
 */
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Mail } from 'lucide-react';
import { Button } from '@/core/components/ui/button';
import { Checkbox } from '@/core/components/ui/checkbox';
import { Input } from '@/core/components/ui/input';
import { Label } from '@/core/components/ui/label';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/core/components/ui/dialog';
import { useAccountStore } from '@/core/services/sync/accountStore';
import { usePublicConfig } from '@/core/services/sync/usePublicConfig';
import {
  AuthError,
  INVALID_CREDENTIALS_MESSAGE,
  TERMS_REQUIRED_MESSAGE,
  WEAK_PASSWORD_MESSAGE,
  getAuthClient,
} from '@/core/services/sync/authClient';
import { formatAccountDate } from './accountDates';
import {
  CloudComingSoon,
  INVITE_EMAIL_HELP,
  NEUTRAL_CHECK_EMAIL,
} from './CloudComingSoon';
import { buildAccountCallbackUrl, buildSignInErrorCallbackUrl } from './signInReturn';
import { MAGIC_LINK_COOLDOWN_SECONDS, VERIFICATION_COOLDOWN_SECONDS } from './authTiming';
import { TurnstileWidget } from './TurnstileWidget';
import { useCooldown } from './useCooldown';

export type SignInReason = 'default' | 'create-cloud' | 'move-to-cloud';

/** Ask Sparktype to email a sign-in link. Exported so it can be tested on its own. */
// The request helper belongs with the dialog; the file is not a component-only module.
// eslint-disable-next-line react-refresh/only-export-components
export async function requestMagicLink(
  email: string,
  callbackURL: string = window.location.origin,
  captchaToken?: string | null,
): Promise<void> {
  await getAuthClient().sendMagicLink({
    email,
    callbackURL,
    errorCallbackURL: buildSignInErrorCallbackUrl(callbackURL),
    captchaToken,
  });
}

type SignInScreen =
  | 'coming-soon'
  | 'sign-in'
  | 'create-account'
  | 'check-email'
  | 'verify-needed'
  | 'link-sent'
  | 'expired'
  | 'verification-expired'
  | 'pending-deletion';

export type SignInInitialState = 'expired' | 'expired-forgot' | 'verification-expired';

type Busy = 'sign-in' | 'create-account' | 'magic-link' | 'resend' | null;

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const INVALID_EMAIL_MESSAGE = "That doesn't look like an email address. Try name@example.com.";
const PASSWORD_REQUIRED_MESSAGE = 'Enter your password';
const LINK_FAILED_MESSAGE = "We couldn't send the link. Check your connection and try again.";
const GENERIC_FAILED_MESSAGE = "That didn't work. Check the details and try again.";
const EXPIRED_BODY =
  'Sign-in links only work for a short time, and once. We can send you a new one.';
const VERIFICATION_EXPIRED_BODY =
  'Verification links only work for a short time, and once. We can send you a new one.';
const FOOTNOTE = 'Protected by Cloudflare Turnstile';
const RESEND_SENT = 'Email sent';
const TERMS_URL = 'https://sparktype.org/terms';
const PRIVACY_URL = 'https://sparktype.org/privacy';
/** The sign-in screen keeps the recovery suggestion; other 429 notices stay neutral. */
export const THROTTLED_NOTICE =
  'Too many attempts. Try again in a few minutes, or email yourself a sign-in link.';
const SIGN_IN_CONFIRM_FAILED_MESSAGE =
  "We couldn't confirm your sign-in. Check your connection and try again.";

const REASON_CONTEXT: Record<SignInReason, string> = {
  default: 'Sign in to Sparktype',
  'create-cloud': "You'll come back to this step.",
  'move-to-cloud': "You'll come back to this step.",
};

function screenTitle(screen: SignInScreen): string {
  switch (screen) {
    case 'coming-soon':
      return 'Sparktype Cloud is coming soon';
    case 'sign-in':
      return 'Sign in';
    case 'create-account':
      return 'Create your account';
    case 'verify-needed':
      return 'Verify your email to continue';
    case 'check-email':
    case 'link-sent':
      return 'Check your email';
    case 'expired':
      return 'This link has expired';
    case 'verification-expired':
      return 'This verification link has expired';
    case 'pending-deletion':
      return 'Account scheduled for deletion';
    default:
      return 'Sign in';
  }
}

function screenDescription(screen: SignInScreen, reason: SignInReason): string {
  switch (screen) {
    case 'coming-soon':
      return 'Sign-in is available for people with an invite.';
    case 'sign-in':
      return REASON_CONTEXT[reason];
    case 'create-account':
      return 'Choose an email and a password.';
    case 'verify-needed':
      return 'Follow the link in your email to verify it.';
    case 'check-email':
      return 'Use the link in your email to verify your account.';
    case 'link-sent':
      return 'Use the link in your email to sign in.';
    case 'expired':
      return 'Ask for a new sign-in link.';
    case 'verification-expired':
      return 'Ask for a new verification email.';
    case 'pending-deletion':
      return 'Restore the account with the link we emailed.';
    default:
      return REASON_CONTEXT[reason];
  }
}

interface SignInDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  reason?: SignInReason;
  initialEmail?: string;
  initialState?: SignInInitialState;
  /** `verify-email` starts on the verify screen with "Not now" instead of "Back to sign in". */
  mode?: 'sign-in' | 'verify-email';
  /** Opened from an "I have an invite" action: go straight to the sign-in form in invite mode. */
  openToSignIn?: boolean;
  /** The invitation page admits a new account while sign-up is invite-only. */
  allowSignUp?: boolean;
  /** Which form to open on, when the caller has a preference. */
  initialScreen?: 'sign-in' | 'create-account';
  /** Where verification and magic-link emails return, when not this page's origin. */
  returnTo?: string;
  onSent?: (email: string, context?: { forgotPassword?: boolean }) => void;
  onSignedIn?: () => void;
  onClose?: () => void;
}

export function SignInDialog({
  open,
  onOpenChange,
  reason = 'default',
  initialEmail,
  initialState,
  mode = 'sign-in',
  openToSignIn = false,
  allowSignUp = false,
  initialScreen,
  returnTo,
  onSent,
  onSignedIn,
  onClose,
}: SignInDialogProps) {
  const { signUp } = usePublicConfig();
  const inviteMode = signUp === 'invite';
  const accountStatus = useAccountStore.getState().status;
  const signedIn = accountStatus === 'signed-in';

  const signUpAllowed = !inviteMode || allowSignUp;
  const startScreen = (): SignInScreen => {
    if (mode === 'verify-email') return 'verify-needed';
    if (initialState === 'verification-expired') return 'verification-expired';
    if (initialState === 'expired' || initialState === 'expired-forgot') return 'expired';
    if (inviteMode && !signedIn && !openToSignIn && !allowSignUp) return 'coming-soon';
    if (initialScreen === 'create-account' && signUpAllowed) return 'create-account';
    return 'sign-in';
  };

  const [screen, setScreen] = useState<SignInScreen>(startScreen);
  const [email, setEmail] = useState(initialEmail ?? '');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState<Busy>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [emailError, setEmailError] = useState<string | null>(null);
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [throttled, setThrottled] = useState(false);
  const [throttleCountdown, setThrottleCountdown] = useState(false);
  const [resent, setResent] = useState(false);
  const [captchaToken, setCaptchaToken] = useState<string | null>(null);
  const [captchaFailed, setCaptchaFailed] = useState(false);
  const [captchaResetKey, setCaptchaResetKey] = useState(0);
  const [emailLoading, setEmailLoading] = useState(false);
  /** The sign-in screen starts with the email alone; choosing a password reveals that field. */
  const [passwordStep, setPasswordStep] = useState(false);
  /** The required sign-up checkbox; the submit button waits for it. */
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  /** The optional marketing checkbox: always unticked until the person chooses. */
  const [marketing, setMarketing] = useState(false);
  /** The callback and purpose of the last magic link, so Resend keeps the same destination. */
  const [magicLinkCallback, setMagicLinkCallback] = useState(
    () => returnTo ?? window.location.origin,
  );
  const [magicLinkForgot, setMagicLinkForgot] = useState(false);
  /** The purge date from a pending-deletion refusal; the screen names the day. */
  const [purgeAt, setPurgeAt] = useState<string | null>(null);
  const forgotExpired = initialState === 'expired-forgot';

  const titleRef = useRef<HTMLHeadingElement>(null);
  const emailRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);
  const { remaining, start: startCooldown, reset: resetCooldown } = useCooldown(
    MAGIC_LINK_COOLDOWN_SECONDS,
  );
  const {
    remaining: throttleRemaining,
    start: startThrottle,
    reset: resetThrottle,
  } = useCooldown(0);

  /**
   * A throttle from an edit clears only when no Retry-After countdown is running; resetting or
   * reopening the dialog passes `force`.
   */
  const clearThrottle = (force = false) => {
    if (throttleCountdown && !force) return;
    setThrottled(false);
    setThrottleCountdown(false);
    resetThrottle();
  };

  const resetErrors = () => {
    setFormError(null);
    setEmailError(null);
    setPasswordError(null);
    setResent(false);
  };

  const resetAll = () => {
    setScreen(startScreen());
    setEmail(initialEmail ?? '');
    setPassword('');
    setBusy(null);
    resetErrors();
    clearThrottle(true);
    setCaptchaToken(null);
    setCaptchaFailed(false);
    setEmailLoading(false);
    setPasswordStep(false);
    setAcceptedTerms(false);
    setMarketing(false);
    setMagicLinkCallback(returnTo ?? window.location.origin);
    setMagicLinkForgot(false);
    setPurgeAt(null);
    resetCooldown();
  };

  // Every opening starts from the state the caller asked for, not from the last visit.
  useEffect(() => {
    if (!open) return;
    setScreen(startScreen());
    setEmail(initialEmail ?? '');
    setPassword('');
    setBusy(null);
    resetErrors();
    clearThrottle(true);
    setCaptchaToken(null);
    setCaptchaFailed(false);
    setEmailLoading(false);
    setPasswordStep(false);
    setAcceptedTerms(false);
    setMarketing(false);
    setMagicLinkCallback(returnTo ?? window.location.origin);
    setMagicLinkForgot(false);
    setPurgeAt(null);
    resetCooldown();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    open,
    initialState,
    initialEmail,
    mode,
    inviteMode,
    signedIn,
    openToSignIn,
    allowSignUp,
    initialScreen,
    returnTo,
  ]);

  // A throttle with a Retry-After ends when the countdown does; without one it stays until
  // the person changes the email or password.
  useEffect(() => {
    if (!throttled || !throttleCountdown) return;
    if (throttleRemaining > 0) return;
    setThrottled(false);
    setThrottleCountdown(false);
  }, [throttled, throttleCountdown, throttleRemaining]);

  // The verify screens can open without an address (a cloud action the service refused):
  // ask the account endpoint once so the copy and Resend have somewhere to send.
  useEffect(() => {
    if (!open) return;
    const needsEmail =
      (screen === 'verify-needed' && mode === 'verify-email') ||
      screen === 'verification-expired';
    if (!needsEmail || email.trim()) {
      setEmailLoading(false);
      return;
    }

    let cancelled = false;
    let client: ReturnType<typeof getAuthClient>;
    try {
      client = getAuthClient();
    } catch {
      // No usable auth client (an isolated screen): keep the input and hide Resend.
      setEmailLoading(false);
      return;
    }

    setEmailLoading(true);
    client
      .getAccount()
      .then((account) => {
        if (cancelled) return;
        if (account?.email) setEmail(account.email);
      })
      .catch(() => {
        // Without an account answer the screen keeps its input; Resend stays hidden.
      })
      .finally(() => {
        if (!cancelled) setEmailLoading(false);
      });

    return () => {
      cancelled = true;
      // The email may change (or the screen close) while the request is in flight; never leave
      // the Resend button disabled by a loading flag the request can no longer clear.
      setEmailLoading(false);
    };
  }, [open, screen, mode, email]);

  // Each screen announces itself: focus moves to its heading, not to whatever was last used.
  // The delay runs after Radix's own mount focus, so the heading wins.
  useEffect(() => {
    if (!open) return;
    const handle = window.setTimeout(() => titleRef.current?.focus(), 0);
    return () => window.clearTimeout(handle);
  }, [open, screen]);

  const resetCaptcha = () => {
    setCaptchaToken(null);
    setCaptchaResetKey((key) => key + 1);
  };

  const handleOpenChange = (next: boolean) => {
    if (!next) {
      resetAll();
      onClose?.();
    }
    onOpenChange(next);
  };

  const validatedEmail = (): string | null => {
    const trimmed = email.trim();
    if (!EMAIL_PATTERN.test(trimmed)) {
      setEmailError(INVALID_EMAIL_MESSAGE);
      emailRef.current?.focus();
      return null;
    }
    setEmailError(null);
    return trimmed;
  };

  const messageFor = (error: unknown, fallback: string): string => {
    if (error instanceof AuthError && error.message.trim()) return error.message;
    if (error instanceof Error && error.message.trim()) return error.message;
    return fallback;
  };

  const submitSignIn = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy) return;

    resetErrors();
    const address = validatedEmail();
    if (!address) return;
    if (!password) {
      setPasswordError(PASSWORD_REQUIRED_MESSAGE);
      passwordRef.current?.focus();
      return;
    }

    setBusy('sign-in');

    try {
      await getAuthClient().signIn({ email: address, password, captchaToken });
      setEmail(address);
      // A refresh may have started before the session cookie existed; wait for it, then ask
      // again so the signed-in state is never decided by the earlier unsigned-out answer.
      await useAccountStore.getState().refresh({ force: true });
      if (useAccountStore.getState().status !== 'signed-in') {
        setFormError(SIGN_IN_CONFIRM_FAILED_MESSAGE);
        return;
      }
      onSignedIn?.();
      handleOpenChange(false);
    } catch (error) {
      if (error instanceof AuthError) {
        if (error.kind === 'email_not_verified') {
          setEmail(address);
          setScreen('verify-needed');
          // The failed sign-in sent the verification email, and the service holds a repeat
          // for the same window as a resend.
          startCooldown(VERIFICATION_COOLDOWN_SECONDS);
          return;
        }
        if (error.kind === 'too_many_attempts') {
          setThrottled(true);
          if (typeof error.retryAfter === 'number' && error.retryAfter > 0) {
            setThrottleCountdown(true);
            startThrottle(error.retryAfter);
          }
          return;
        }
        if (error.kind === 'invalid_credentials') {
          setFormError(INVALID_CREDENTIALS_MESSAGE);
          passwordRef.current?.focus();
          return;
        }
        // Only a correct password reveals the pending state, so this screen is reached only by
        // the account's owner. The failed sign-in has already re-sent the restore link if one was
        // due; there is no separate button, because a second request would send nothing new.
        if (error.kind === 'account_pending_deletion') {
          setEmail(address);
          setPurgeAt(error.purgeAt ?? null);
          setScreen('pending-deletion');
          return;
        }
        setFormError(messageFor(error, GENERIC_FAILED_MESSAGE));
        return;
      }
      setFormError(messageFor(error, GENERIC_FAILED_MESSAGE));
    } finally {
      setBusy(null);
      resetCaptcha();
    }
  };

  const submitCreateAccount = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy) return;

    resetErrors();

    if (!acceptedTerms) {
      setFormError(TERMS_REQUIRED_MESSAGE);
      return;
    }

    const address = validatedEmail();
    if (!address) return;

    if (password.length < 10) {
      setPasswordError(WEAK_PASSWORD_MESSAGE);
      passwordRef.current?.focus();
      return;
    }

    setBusy('create-account');

    try {
      await getAuthClient().signUp({
        email: address,
        password,
        name: address.split('@')[0] || address,
        callbackURL: returnTo ?? window.location.origin,
        captchaToken,
        acceptTerms: true,
        marketing,
      });
      setEmail(address);
      setScreen('check-email');
      startCooldown(VERIFICATION_COOLDOWN_SECONDS);
      onSent?.(address);
    } catch (error) {
      if (error instanceof AuthError) {
        if (error.kind === 'password_breached' || error.kind === 'password_too_short') {
          setPasswordError(error.message);
          passwordRef.current?.focus();
          return;
        }
        if (error.kind === 'terms_required') {
          setFormError(TERMS_REQUIRED_MESSAGE);
          return;
        }
        if (error.kind === 'offline' || error.kind === 'server') {
          setFormError(messageFor(error, GENERIC_FAILED_MESSAGE));
          return;
        }
        setFormError(messageFor(error, GENERIC_FAILED_MESSAGE));
        return;
      }
      setFormError(messageFor(error, GENERIC_FAILED_MESSAGE));
    } finally {
      setBusy(null);
      resetCaptcha();
    }
  };

  const sendMagicLink = async (
    address: string,
    callbackURL: string,
    options: { forgotPassword?: boolean } = {},
  ) => {
    setBusy('magic-link');
    setFormError(null);

    try {
      await requestMagicLink(address, callbackURL, captchaToken);
      setEmail(address);
      setMagicLinkCallback(callbackURL);
      setMagicLinkForgot(options.forgotPassword === true);
      setScreen('link-sent');
      startCooldown(MAGIC_LINK_COOLDOWN_SECONDS);
      onSent?.(address, { forgotPassword: options.forgotPassword === true });
    } catch (error) {
      setFormError(messageFor(error, LINK_FAILED_MESSAGE));
    } finally {
      setBusy(null);
      resetCaptcha();
    }
  };

  const submitMagicLink = async (
    event?: FormEvent<HTMLFormElement>,
    options: { forgotPassword?: boolean } = {},
  ) => {
    event?.preventDefault();
    if (busy) return;
    setFormError(null);
    setPasswordError(null);
    const address = validatedEmail();
    if (!address) return;

    // "Forgot password?" returns to the account page with a marker that reveals the
    // new-password-only form once the session exists. A plain sign-in link keeps the
    // origin callback so the stored intent can resume.
    const callbackURL = options.forgotPassword
      ? buildAccountCallbackUrl(window.location.origin, { forgot: true })
      : (returnTo ?? window.location.origin);
    await sendMagicLink(address, callbackURL, options);
  };

  /** Step one of the sign-in screen: the person chose a password, so ask for it. */
  const choosePassword = (event?: FormEvent<HTMLFormElement>) => {
    event?.preventDefault();
    if (busy) return;
    resetErrors();
    clearThrottle();
    setPasswordStep(true);
    window.setTimeout(() => passwordRef.current?.focus(), 0);
  };

  const resendMagicLink = async () => {
    if (busy || remaining > 0 || (!captchaToken && !captchaFailed)) return;
    setFormError(null);
    await sendMagicLink(email.trim(), magicLinkCallback, {
      forgotPassword: magicLinkForgot,
    });
  };

  const resendVerification = async () => {
    const address = email.trim();
    if (busy || remaining > 0 || !address) return;
    setFormError(null);
    setBusy('resend');

    try {
      await getAuthClient().resendVerification({
        email: address,
        callbackURL: window.location.origin,
      });
      setResent(true);
      startCooldown(VERIFICATION_COOLDOWN_SECONDS);
      onSent?.(address);
    } catch (error) {
      setFormError(messageFor(error, LINK_FAILED_MESSAGE));
    } finally {
      setBusy(null);
    }
  };

  const submitExpired = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    await submitMagicLink(undefined, { forgotPassword: forgotExpired });
  };

  const useDifferentEmail = () => {
    resetErrors();
    setPasswordStep(false);
    setPassword('');
    resetCooldown();
    setScreen('sign-in');
  };

  const showSignIn = () => {
    resetErrors();
    setPasswordStep(false);
    setPassword('');
    resetCooldown();
    setScreen('sign-in');
  };

  const resendLabel = (label: string): string =>
    remaining > 0 ? `${label} (${remaining})` : label;
  const captchaReady = captchaToken !== null || captchaFailed;
  const emailMissing = email.trim() === '';

  const isSignIn = screen === 'sign-in';
  const isCreateAccount = screen === 'create-account';
  const busyMessage = busy === 'magic-link' || busy === 'resend';
  const description = screenDescription(screen, reason);

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent
        className="sm:max-w-[420px]"
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          titleRef.current?.focus();
        }}
      >
        <DialogHeader className="text-left">
          <DialogTitle ref={titleRef} tabIndex={-1} className="outline-none">
            {screenTitle(screen)}
          </DialogTitle>
          <DialogDescription className="sr-only">{description}</DialogDescription>
        </DialogHeader>

        {screen === 'coming-soon' && (
          <CloudComingSoon
            showHeading={false}
            onHaveInvite={() => {
              resetErrors();
              setPasswordStep(false);
              setPassword('');
              resetCooldown();
              setScreen('sign-in');
            }}
          />
        )}

        {isSignIn && (
          <form
            onSubmit={passwordStep ? submitSignIn : choosePassword}
            className="space-y-4"
            noValidate
          >
            {throttled && (
              <p
                role="alert"
                className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-amber-500/40 dark:bg-amber-500/10 dark:text-amber-200"
              >
                {THROTTLED_NOTICE}
              </p>
            )}

            {formError && (
              <p
                id="sign-in-form-error"
                role="alert"
                className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive"
              >
                {formError}
              </p>
            )}

            {inviteMode && (
              <p id="sign-in-invite-help" className="text-sm text-muted-foreground">
                {INVITE_EMAIL_HELP}
              </p>
            )}

            <div className="space-y-2">
              <Label htmlFor="sign-in-email">Email</Label>
              <Input
                ref={emailRef}
                id="sign-in-email"
                type="email"
                autoComplete="email"
                value={email}
                aria-invalid={emailError ? true : undefined}
                aria-describedby={
                  [inviteMode ? 'sign-in-invite-help' : null, emailError ? 'sign-in-email-error' : null]
                    .filter(Boolean)
                    .join(' ') || undefined
                }
                onChange={(event) => {
                  setEmail(event.target.value);
                  setEmailError(null);
                  setFormError(null);
                  clearThrottle();
                }}
              />
              {emailError && (
                <p id="sign-in-email-error" className="text-sm text-destructive">
                  {emailError}
                </p>
              )}
            </div>

            {passwordStep ? (
              <>
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <Label htmlFor="sign-in-password">Password</Label>
                    <button
                      type="button"
                      className="min-h-6 text-sm font-medium underline underline-offset-4 hover:text-foreground disabled:cursor-not-allowed disabled:opacity-50"
                      disabled={busy !== null || !captchaReady}
                      onClick={() => void submitMagicLink(undefined, { forgotPassword: true })}
                    >
                      Forgot password?
                    </button>
                  </div>
                  <Input
                    ref={passwordRef}
                    id="sign-in-password"
                    type="password"
                    autoComplete="current-password"
                    value={password}
                    aria-invalid={passwordError || formError ? true : undefined}
                    aria-describedby={
                      passwordError
                        ? 'sign-in-password-error'
                        : formError
                          ? 'sign-in-form-error'
                          : undefined
                    }
                    onChange={(event) => {
                      setPassword(event.target.value);
                      setPasswordError(null);
                      setFormError(null);
                      clearThrottle();
                    }}
                  />
                  {passwordError && (
                    <p id="sign-in-password-error" className="text-sm text-destructive">
                      {passwordError}
                    </p>
                  )}
                </div>

                <Button
                  type="submit"
                  className="w-full rounded-full"
                  disabled={busy !== null || throttled || !captchaReady}
                >
                  Sign in
                </Button>

                <div className="flex items-center gap-3 text-xs text-muted-foreground">
                  <span className="h-px flex-1 bg-border" aria-hidden="true" />
                  <span>or</span>
                  <span className="h-px flex-1 bg-border" aria-hidden="true" />
                </div>

                <Button
                  type="button"
                  variant={throttled ? 'default' : 'outline'}
                  className="w-full rounded-full"
                  disabled={busy !== null || !captchaReady}
                  onClick={() => void submitMagicLink()}
                >
                  Email me a sign-in link
                </Button>
              </>
            ) : (
              <>
                <Button type="submit" className="w-full rounded-full" disabled={busy !== null}>
                  Sign in with a password
                </Button>

                <div className="flex items-center gap-3 text-xs text-muted-foreground">
                  <span className="h-px flex-1 bg-border" aria-hidden="true" />
                  <span>or</span>
                  <span className="h-px flex-1 bg-border" aria-hidden="true" />
                </div>

                <Button
                  type="button"
                  variant={throttled ? 'default' : 'outline'}
                  className="w-full rounded-full"
                  disabled={busy !== null || !captchaReady}
                  onClick={() => void submitMagicLink()}
                >
                  Email me a sign-in link
                </Button>
              </>
            )}

            {signUpAllowed && (
              <p className="text-center text-sm text-muted-foreground">
                New to Sparktype?{' '}
                <button
                  type="button"
                  className="min-h-6 font-medium text-foreground underline underline-offset-4"
                  onClick={() => {
                    resetErrors();
                    setPassword('');
                    setScreen('create-account');
                  }}
                >
                  Create an account
                </button>
              </p>
            )}

            <TurnstileWidget
              onToken={setCaptchaToken}
              onFailure={() => setCaptchaFailed(true)}
              onReady={() => setCaptchaFailed(false)}
              resetKey={captchaResetKey}
            />
            <p className="text-center text-xs text-muted-foreground">{FOOTNOTE}</p>
          </form>
        )}

        {isCreateAccount && signUpAllowed && (
          <form onSubmit={submitCreateAccount} className="space-y-4" noValidate>
            {formError && (
              <p
                role="alert"
                className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive"
              >
                {formError}
              </p>
            )}

            <div className="space-y-2">
              <Label htmlFor="create-account-email">Email</Label>
              <Input
                ref={emailRef}
                id="create-account-email"
                type="email"
                autoComplete="email"
                value={email}
                aria-invalid={emailError ? true : undefined}
                aria-describedby={emailError ? 'create-account-email-error' : undefined}
                onChange={(event) => {
                  setEmail(event.target.value);
                  setEmailError(null);
                  setFormError(null);
                }}
              />
              {emailError && (
                <p id="create-account-email-error" className="text-sm text-destructive">
                  {emailError}
                </p>
              )}
            </div>

            <div className="space-y-2">
              <Label htmlFor="create-account-password">Password</Label>
              <Input
                ref={passwordRef}
                id="create-account-password"
                type="password"
                autoComplete="new-password"
                value={password}
                aria-invalid={passwordError ? true : undefined}
                aria-describedby={
                  passwordError ? 'create-account-password-error' : 'create-account-password-hint'
                }
                onChange={(event) => {
                  setPassword(event.target.value);
                  setPasswordError(null);
                }}
              />
              {passwordError ? (
                <p id="create-account-password-error" className="text-sm text-destructive">
                  {passwordError}
                </p>
              ) : (
                <p id="create-account-password-hint" className="text-sm text-muted-foreground">
                  At least 10 characters
                </p>
              )}
            </div>

            <div className="space-y-3">
              <div className="flex items-start gap-2">
                <Checkbox
                  id="create-account-terms"
                  checked={acceptedTerms}
                  onCheckedChange={(checked) => {
                    setAcceptedTerms(checked === true);
                    setFormError(null);
                  }}
                  aria-label="I agree to the terms and privacy policy"
                  aria-describedby="create-account-terms-description"
                  className="mt-0.5"
                />
                {/* The links sit outside the label: inside it, a click on "terms" would toggle
                    the checkbox as well as open the page. */}
                <p
                  id="create-account-terms-description"
                  className="text-xs leading-relaxed text-muted-foreground"
                >
                  I agree to the{' '}
                  <a
                    href={TERMS_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="font-medium text-foreground underline underline-offset-4"
                  >
                    terms
                  </a>{' '}
                  and{' '}
                  <a
                    href={PRIVACY_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="font-medium text-foreground underline underline-offset-4"
                  >
                    privacy policy
                  </a>
                </p>
              </div>

              <div className="flex items-start gap-2">
                <Checkbox
                  id="create-account-marketing"
                  checked={marketing}
                  onCheckedChange={(checked) => setMarketing(checked === true)}
                  aria-label="Email me product news and tips"
                  className="mt-0.5"
                />
                <label
                  htmlFor="create-account-marketing"
                  className="text-xs leading-relaxed text-muted-foreground"
                >
                  Email me product news and tips
                </label>
              </div>
            </div>

            <Button
              type="submit"
              className="w-full rounded-full"
              disabled={busy !== null || !captchaReady || !acceptedTerms}
            >
              Create account
            </Button>

            <p className="text-center text-sm text-muted-foreground">
              Already have an account?{' '}
              <button
                type="button"
                className="min-h-6 font-medium text-foreground underline underline-offset-4"
                onClick={showSignIn}
              >
                Sign in
              </button>
            </p>

            <TurnstileWidget
              onToken={setCaptchaToken}
              onFailure={() => setCaptchaFailed(true)}
              onReady={() => setCaptchaFailed(false)}
              resetKey={captchaResetKey}
            />
            <p className="text-center text-xs text-muted-foreground">{FOOTNOTE}</p>
          </form>
        )}

        {screen === 'check-email' && (
          <div className="space-y-4">
            <p className="text-sm text-foreground">
              {inviteMode
                ? NEUTRAL_CHECK_EMAIL
                : `We sent a link to ${email}. Open it to verify your account.`}
            </p>
            {resent && (
              <p role="status" className="text-sm text-muted-foreground">
                {RESEND_SENT}
              </p>
            )}
            {formError && (
              <p role="alert" className="text-sm text-destructive">
                {formError}
              </p>
            )}
            <div className="flex flex-col gap-2">
              <Button
                type="button"
                variant="outline"
                className="w-full rounded-full"
                disabled={busy !== null || remaining > 0}
                onClick={() => void resendVerification()}
              >
                {resendLabel('Resend email')}
              </Button>
              <Button
                type="button"
                variant="link"
                className="min-h-6"
                onClick={useDifferentEmail}
              >
                Use a different email
              </Button>
            </div>
          </div>
        )}

        {screen === 'verify-needed' && (
          <div className="space-y-4">
            <p className="text-sm text-foreground">
              {email
                ? `We sent a link to ${email} when you created your account.`
                : 'Check your email for the verification link we sent.'}
            </p>
            {resent && (
              <p role="status" className="text-sm text-muted-foreground">
                {RESEND_SENT}
              </p>
            )}
            {formError && (
              <p role="alert" className="text-sm text-destructive">
                {formError}
              </p>
            )}
            <div className="flex flex-col gap-2">
              {!emailMissing && (
                <Button
                  type="button"
                  className="w-full rounded-full"
                  disabled={busy !== null || remaining > 0 || emailLoading}
                  onClick={() => void resendVerification()}
                >
                  {resendLabel('Resend email')}
                </Button>
              )}
              {mode === 'verify-email' ? (
                <Button
                  type="button"
                  variant="link"
                  className="min-h-6"
                  onClick={() => handleOpenChange(false)}
                >
                  Not now
                </Button>
              ) : (
                <Button type="button" variant="link" className="min-h-6" onClick={showSignIn}>
                  Back to sign in
                </Button>
              )}
            </div>
          </div>
        )}

        {screen === 'link-sent' && (
          <div className="space-y-4">
            <p className="flex items-start gap-2 rounded-md bg-muted px-3 py-2 text-sm text-foreground">
              <Mail className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>
                {inviteMode
                  ? NEUTRAL_CHECK_EMAIL
                  : `We sent a sign-in link to ${email}. It works for 5 minutes.`}
              </span>
            </p>
            {formError && (
              <p role="alert" className="text-sm text-destructive">
                {formError}
              </p>
            )}
            <div className="flex flex-col gap-2">
              <Button
                type="button"
                variant="outline"
                className="w-full rounded-full"
                disabled={busyMessage || remaining > 0 || !captchaReady}
                onClick={() => void resendMagicLink()}
              >
                {resendLabel('Resend link')}
              </Button>
              <Button
                type="button"
                variant="link"
                className="min-h-6"
                onClick={useDifferentEmail}
              >
                Use a different email
              </Button>
            </div>
            <TurnstileWidget
              onToken={setCaptchaToken}
              onFailure={() => setCaptchaFailed(true)}
              onReady={() => setCaptchaFailed(false)}
              resetKey={captchaResetKey}
            />
            <p className="text-center text-xs text-muted-foreground">{FOOTNOTE}</p>
          </div>
        )}

        {screen === 'verification-expired' && (
          <form
            onSubmit={(event) => {
              event.preventDefault();
              if (!validatedEmail()) return;
              void resendVerification();
            }}
            className="space-y-4"
            noValidate
          >
            <p className="text-sm text-muted-foreground">{VERIFICATION_EXPIRED_BODY}</p>
            {resent && (
              <p role="status" className="text-sm text-muted-foreground">
                {RESEND_SENT}
              </p>
            )}
            {formError && (
              <p
                role="alert"
                className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive"
              >
                {formError}
              </p>
            )}
            <div className="space-y-2">
              <Label htmlFor="verification-expired-email">Email</Label>
              <Input
                ref={emailRef}
                id="verification-expired-email"
                type="email"
                autoComplete="email"
                value={email}
                aria-invalid={emailError ? true : undefined}
                aria-describedby={emailError ? 'verification-expired-email-error' : undefined}
                onChange={(event) => {
                  setEmail(event.target.value);
                  setEmailError(null);
                  setFormError(null);
                }}
              />
              {emailError && (
                <p id="verification-expired-email-error" className="text-sm text-destructive">
                  {emailError}
                </p>
              )}
            </div>

            <DialogFooter className="flex-col gap-2 sm:flex-col">
              <Button
                type="submit"
                className="w-full rounded-full"
                disabled={busy !== null || remaining > 0 || emailMissing}
              >
                {resendLabel('Resend email')}
              </Button>
              <Button type="button" variant="link" className="min-h-6" onClick={showSignIn}>
                Back to sign in
              </Button>
            </DialogFooter>
          </form>
        )}

        {screen === 'pending-deletion' && (
          <div className="space-y-4">
            <p className="text-base font-medium text-foreground">
              {purgeAt
                ? `Your account is scheduled for deletion on ${formatAccountDate(purgeAt)}`
                : 'Your account is scheduled for deletion'}
            </p>
            <p className="text-sm text-muted-foreground">
              Check your email for the link to restore it
            </p>
            <p className="text-sm text-muted-foreground">
              We have sent you a new restore link if one was due
            </p>
            <DialogFooter>
              <Button
                type="button"
                className="w-full rounded-full"
                onClick={() => handleOpenChange(false)}
              >
                Done
              </Button>
            </DialogFooter>
          </div>
        )}

        {screen === 'expired' && (
          <form onSubmit={submitExpired} className="space-y-4" noValidate>
            <p className="text-sm text-muted-foreground">{EXPIRED_BODY}</p>
            {formError && (
              <p
                role="alert"
                className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive"
              >
                {formError}
              </p>
            )}
            <div className="space-y-2">
              <Label htmlFor="expired-email">Email</Label>
              <Input
                ref={emailRef}
                id="expired-email"
                type="email"
                autoComplete="email"
                value={email}
                aria-invalid={emailError ? true : undefined}
                aria-describedby={emailError ? 'expired-email-error' : undefined}
                onChange={(event) => {
                  setEmail(event.target.value);
                  setEmailError(null);
                  setFormError(null);
                }}
              />
              {emailError && (
                <p id="expired-email-error" className="text-sm text-destructive">
                  {emailError}
                </p>
              )}
            </div>

            <DialogFooter>
              <Button
                type="submit"
                className="w-full rounded-full"
                disabled={busy !== null || !captchaReady}
              >
                Email me a new link
              </Button>
            </DialogFooter>

            <TurnstileWidget
              onToken={setCaptchaToken}
              onFailure={() => setCaptchaFailed(true)}
              onReady={() => setCaptchaFailed(false)}
              resetKey={captchaResetKey}
            />
            <p className="text-center text-xs text-muted-foreground">{FOOTNOTE}</p>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
