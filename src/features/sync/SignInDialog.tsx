/**
 * Sign-in for Sparktype Cloud: the person enters an email and the service sends a magic
 * link. The link opens on the service origin and sets the session cookie the client already
 * sends with every request.
 *
 * The dialog is a small state machine: enter, sending, sent, invalid, failed and expired.
 * The email is never logged. Failures explain the next step in plain language.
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
import { getServiceBaseUrl } from './engineInstance';
import { buildSignInErrorCallbackUrl } from './signInReturn';
import { useCooldown } from './useCooldown';

export type SignInReason = 'default' | 'create-cloud' | 'move-to-cloud';

/** Ask Sparktype Services to email a sign-in link. Exported so it can be tested on its own. */
// The request helper belongs with the dialog; the file is not a component-only module.
// eslint-disable-next-line react-refresh/only-export-components
export async function requestMagicLink(
  email: string,
  callbackURL: string = window.location.origin,
): Promise<void> {
  let response: Response;

  try {
    response = await fetch(`${getServiceBaseUrl()}/api/auth/sign-in/magic-link`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email,
        callbackURL,
        // A failed link (expired, or already used) comes back to the editor's home route.
        errorCallbackURL: buildSignInErrorCallbackUrl(callbackURL),
      }),
    });
  } catch {
    throw new Error("We couldn't reach Sparktype Services. Check your connection and try again.");
  }

  if (!response.ok) {
    throw new Error("We couldn't send the link. Check your connection and try again.");
  }
}

type SignInState = 'enter' | 'sending' | 'sent' | 'invalid' | 'failed' | 'expired';

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const INVALID_EMAIL_MESSAGE = "That doesn't look like an email address. Try name@example.com.";
const SEND_FAILED_MESSAGE = "We couldn't send the link. Check your connection and try again.";
const SIGN_IN_BODY = "We'll email you a link to sign in. If you're new, it creates your account.";
const RETURN_BODY = "You'll come back to this step.";
const EXPIRED_BODY =
  'Sign-in links only work for a short time, and once. We can send you a new one.';
const FOOTNOTE = "You don't need an account to use Sparktype on this device.";
const RESEND_HELP =
  'Nothing there? Check your spam folder. You can ask for another link in 30 seconds.';
const COOLDOWN_SECONDS = 30;

const REASON_COPY: Record<SignInReason, { title: string; body: string }> = {
  default: {
    title: 'Sign in to Sparktype',
    body: SIGN_IN_BODY,
  },
  'create-cloud': {
    title: 'Sign in to create a cloud site',
    body: `${SIGN_IN_BODY} ${RETURN_BODY}`,
  },
  'move-to-cloud': {
    title: 'Sign in to move your site to Sparktype Cloud',
    body: `${SIGN_IN_BODY} ${RETURN_BODY}`,
  },
};

interface SignInDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  reason?: SignInReason;
  initialEmail?: string;
  initialState?: 'expired';
  onSent?: (email: string) => void;
  onClose?: () => void;
}

export function SignInDialog({
  open,
  onOpenChange,
  reason = 'default',
  initialEmail,
  initialState,
  onSent,
  onClose,
}: SignInDialogProps) {
  const [state, setState] = useState<SignInState>(initialState === 'expired' ? 'expired' : 'enter');
  const [email, setEmail] = useState(initialEmail ?? '');
  const emailRef = useRef<HTMLInputElement>(null);
  const { remaining, start: startCooldown } = useCooldown(COOLDOWN_SECONDS);

  // Every opening starts from the state the caller asked for, not from the last visit.
  useEffect(() => {
    if (!open) return;
    setState(initialState === 'expired' ? 'expired' : 'enter');
    setEmail(initialEmail ?? '');
  }, [open, initialState, initialEmail]);

  // The email field takes focus whenever the form is on screen, including after a failed
  // validation or a failed request.
  useEffect(() => {
    if (!open || state === 'sent' || state === 'sending') return;
    emailRef.current?.focus();
  }, [open, state]);

  const handleOpenChange = (next: boolean) => {
    if (!next) {
      setState(initialState === 'expired' ? 'expired' : 'enter');
      setEmail(initialEmail ?? '');
      onClose?.();
    }
    onOpenChange(next);
  };

  const sendLink = async (address: string) => {
    setState('sending');

    try {
      await requestMagicLink(address);
      setEmail(address);
      setState('sent');
      startCooldown();
      onSent?.(address);
    } catch {
      setState('failed');
    }
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmed = email.trim();

    if (!EMAIL_PATTERN.test(trimmed)) {
      setState('invalid');
      emailRef.current?.focus();
      return;
    }

    void sendLink(trimmed);
  };

  const handleResend = () => {
    const trimmed = email.trim();

    if (!EMAIL_PATTERN.test(trimmed)) {
      setState('invalid');
      emailRef.current?.focus();
      return;
    }

    void sendLink(trimmed);
  };

  const handleUseDifferentEmail = () => {
    setState('enter');
  };

  const copy = REASON_COPY[reason];
  const title =
    state === 'sent'
      ? 'Check your email'
      : state === 'expired'
        ? 'This link has expired'
        : copy.title;
  const submitLabel =
    state === 'expired' ? 'Email me a new link' : state === 'failed' ? 'Try again' : 'Email me a link';
  const isInvalid = state === 'invalid';
  const isFailed = state === 'failed';

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>

          {state === 'sent' ? (
            <DialogDescription className="flex items-center gap-2 rounded-md bg-muted px-3 py-2 text-foreground">
              <Mail className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>We sent a link to {email}.</span>
            </DialogDescription>
          ) : state === 'expired' ? (
            <DialogDescription>{EXPIRED_BODY}</DialogDescription>
          ) : (
            <DialogDescription>{copy.body}</DialogDescription>
          )}
        </DialogHeader>

        {state === 'sent' ? (
          <div className="space-y-4">
            <p className="text-sm text-muted-foreground">{RESEND_HELP}</p>

            <DialogFooter>
              <Button
                type="button"
                variant="secondary"
                disabled={remaining > 0}
                onClick={handleResend}
              >
                {remaining > 0 ? `Send another link (${remaining})` : 'Send another link'}
              </Button>
              <Button type="button" variant="link" onClick={handleUseDifferentEmail}>
                Use a different email
              </Button>
            </DialogFooter>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4" noValidate>
            {isFailed && (
              <p
                role="alert"
                className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive"
              >
                {SEND_FAILED_MESSAGE}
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
                aria-invalid={isInvalid}
                aria-describedby={isInvalid ? 'sign-in-email-error' : undefined}
                onChange={(event) => {
                  setEmail(event.target.value);
                  if (isInvalid || isFailed) setState('enter');
                }}
              />
              {isInvalid && (
                <p id="sign-in-email-error" className="text-sm text-destructive">
                  {INVALID_EMAIL_MESSAGE}
                </p>
              )}
            </div>

            {state !== 'expired' && <p className="text-sm text-muted-foreground">{FOOTNOTE}</p>}

            <DialogFooter>
              <Button type="submit" disabled={state === 'sending'}>
                {submitLabel}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
