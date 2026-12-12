/**
 * Sign in to Sparktype Cloud, create an account, or finish verifying an email.
 *
 * One dialog, several screens: password sign-in, account creation, the verification notice after
 * sign-up, the "verify your email" notice for an unverified sign-in (and for a cloud action the
 * service refused), the link-sent notice for a magic link or a forgotten password, and the
 * expired-link state a bad link returns to.
 *
 * `signInIntent`, `signInReturn` and `useSignInResume` are unchanged: a magic link or a
 * verification link lands on the same return URL, and the intent stored before the dialog opened
 * is resumed once the session exists. Signing in with a password refreshes the account store so
 * the action that opened the dialog can continue straight away.
 */
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Mail } from 'lucide-react';
import { Button } from '@/core/components/ui/button';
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
import {
  AuthError,
  INVALID_CREDENTIALS_MESSAGE,
  TOO_MANY_ATTEMPTS_MESSAGE,
  WEAK_PASSWORD_MESSAGE,
  getAuthClient,
} from '@/core/services/sync/authClient';
import { buildSignInErrorCallbackUrl } from './signInReturn';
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
  | 'sign-in'
  | 'create-account'
  | 'check-email'
  | 'verify-needed'
  | 'link-sent'
  | 'expired';

type Busy = 'sign-in' | 'create-account' | 'magic-link' | 'resend' | null;

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const INVALID_EMAIL_MESSAGE = "That doesn't look like an email address. Try name@example.com.";
const PASSWORD_REQUIRED_MESSAGE = 'Enter your password';
const LINK_FAILED_MESSAGE = "We couldn't send the link. Check your connection and try again.";
const GENERIC_FAILED_MESSAGE = "That didn't work. Check the details and try again.";
const EXPIRED_BODY =
  'Sign-in links only work for a short time, and once. We can send you a new one.';
const FOOTNOTE = 'Protected by Cloudflare Turnstile';
const RESEND_SENT = 'Email sent';
const COOLDOWN_SECONDS = 30;

const REASON_CONTEXT: Record<SignInReason, string> = {
  default: 'Sign in to Sparktype',
  'create-cloud': "You'll come back to this step.",
  'move-to-cloud': "You'll come back to this step.",
};

function screenTitle(screen: SignInScreen): string {
  switch (screen) {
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
    default:
      return 'Sign in';
  }
}

function screenDescription(screen: SignInScreen, reason: SignInReason): string {
  switch (screen) {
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
    default:
      return REASON_CONTEXT[reason];
  }
}

interface SignInDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  reason?: SignInReason;
  initialEmail?: string;
  initialState?: 'expired';
  /** `verify-email` starts on the verify screen with "Not now" instead of "Back to sign in". */
  mode?: 'sign-in' | 'verify-email';
  onSent?: (email: string) => void;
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
  onSent,
  onSignedIn,
  onClose,
}: SignInDialogProps) {
  const startScreen = (): SignInScreen =>
    mode === 'verify-email' ? 'verify-needed' : initialState === 'expired' ? 'expired' : 'sign-in';

  const [screen, setScreen] = useState<SignInScreen>(startScreen);
  const [email, setEmail] = useState(initialEmail ?? '');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState<Busy>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [emailError, setEmailError] = useState<string | null>(null);
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [throttled, setThrottled] = useState(false);
  const [resent, setResent] = useState(false);
  const [captchaToken, setCaptchaToken] = useState<string | null>(null);
  const [captchaResetKey, setCaptchaResetKey] = useState(0);

  const titleRef = useRef<HTMLHeadingElement>(null);
  const emailRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);
  const { remaining, start: startCooldown } = useCooldown(COOLDOWN_SECONDS);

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
    setThrottled(false);
    setCaptchaToken(null);
  };

  // Every opening starts from the state the caller asked for, not from the last visit.
  useEffect(() => {
    if (!open) return;
    setScreen(startScreen());
    setEmail(initialEmail ?? '');
    setPassword('');
    setBusy(null);
    resetErrors();
    setThrottled(false);
    setCaptchaToken(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, initialState, initialEmail, mode]);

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
      await useAccountStore.getState().refresh();
      onSignedIn?.();
      handleOpenChange(false);
    } catch (error) {
      if (error instanceof AuthError) {
        if (error.kind === 'email_not_verified') {
          setEmail(address);
          setScreen('verify-needed');
          return;
        }
        if (error.kind === 'too_many_attempts') {
          setThrottled(true);
          return;
        }
        if (error.kind === 'invalid_credentials') {
          setFormError(INVALID_CREDENTIALS_MESSAGE);
          passwordRef.current?.focus();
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
        callbackURL: window.location.origin,
        captchaToken,
      });
      setEmail(address);
      setScreen('check-email');
      onSent?.(address);
    } catch (error) {
      if (error instanceof AuthError) {
        if (error.kind === 'password_breached' || error.kind === 'password_too_short') {
          setPasswordError(error.message);
          passwordRef.current?.focus();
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

  const sendMagicLink = async (address: string) => {
    setBusy('magic-link');
    setFormError(null);

    try {
      await requestMagicLink(address, window.location.origin, captchaToken);
      setEmail(address);
      setScreen('link-sent');
      startCooldown();
      onSent?.(address);
    } catch (error) {
      setFormError(messageFor(error, LINK_FAILED_MESSAGE));
    } finally {
      setBusy(null);
      resetCaptcha();
    }
  };

  const submitMagicLink = async (event?: FormEvent<HTMLFormElement>) => {
    event?.preventDefault();
    if (busy) return;
    setFormError(null);
    setPasswordError(null);
    const address = validatedEmail();
    if (!address) return;
    await sendMagicLink(address);
  };

  const resendMagicLink = async () => {
    if (busy || remaining > 0) return;
    setFormError(null);
    await sendMagicLink(email.trim());
  };

  const resendVerification = async () => {
    if (busy) return;
    setFormError(null);
    setBusy('resend');

    try {
      await getAuthClient().resendVerification({
        email: email.trim(),
        callbackURL: window.location.origin,
      });
      setResent(true);
      startCooldown();
      onSent?.(email.trim());
    } catch (error) {
      setFormError(messageFor(error, LINK_FAILED_MESSAGE));
    } finally {
      setBusy(null);
    }
  };

  const submitExpired = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    await submitMagicLink();
  };

  const useDifferentEmail = () => {
    resetErrors();
    setPassword('');
    setScreen('sign-in');
  };

  const showSignIn = () => {
    resetErrors();
    setPassword('');
    setScreen('sign-in');
  };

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

        {isSignIn && (
          <form onSubmit={submitSignIn} className="space-y-4" noValidate>
            {throttled && (
              <p
                role="alert"
                className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-amber-500/40 dark:bg-amber-500/10 dark:text-amber-200"
              >
                {TOO_MANY_ATTEMPTS_MESSAGE}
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

            <div className="space-y-2">
              <Label htmlFor="sign-in-email">Email</Label>
              <Input
                ref={emailRef}
                id="sign-in-email"
                type="email"
                autoComplete="email"
                value={email}
                aria-invalid={emailError ? true : undefined}
                aria-describedby={emailError ? 'sign-in-email-error' : undefined}
                onChange={(event) => {
                  setEmail(event.target.value);
                  setEmailError(null);
                  setFormError(null);
                }}
              />
              {emailError && (
                <p id="sign-in-email-error" className="text-sm text-destructive">
                  {emailError}
                </p>
              )}
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <Label htmlFor="sign-in-password">Password</Label>
                <button
                  type="button"
                  className="min-h-6 text-sm font-medium underline underline-offset-4 hover:text-foreground"
                  onClick={() => void submitMagicLink()}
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
              disabled={busy !== null || throttled}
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
              disabled={busy !== null}
              onClick={() => void submitMagicLink()}
            >
              Email me a sign-in link
            </Button>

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

            <TurnstileWidget onToken={setCaptchaToken} resetKey={captchaResetKey} />
            <p className="text-center text-xs text-muted-foreground">{FOOTNOTE}</p>
          </form>
        )}

        {isCreateAccount && (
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

            <Button
              type="submit"
              className="w-full rounded-full"
              disabled={busy !== null}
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

            <TurnstileWidget onToken={setCaptchaToken} resetKey={captchaResetKey} />
            <p className="text-center text-xs text-muted-foreground">{FOOTNOTE}</p>
          </form>
        )}

        {screen === 'check-email' && (
          <div className="space-y-4">
            <p className="text-sm text-foreground">
              We sent a link to {email}. Open it to verify your account.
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
                Resend email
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
              We sent a link to {email} when you created your account.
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
                className="w-full rounded-full"
                disabled={busy !== null}
                onClick={() => void resendVerification()}
              >
                Resend email
              </Button>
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
              <span>We sent a sign-in link to {email}. It works for 5 minutes.</span>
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
                disabled={busyMessage || remaining > 0}
                onClick={() => void resendMagicLink()}
              >
                Resend link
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
                disabled={busy !== null}
              >
                Email me a new link
              </Button>
            </DialogFooter>

            <TurnstileWidget onToken={setCaptchaToken} resetKey={captchaResetKey} />
            <p className="text-center text-xs text-muted-foreground">{FOOTNOTE}</p>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
