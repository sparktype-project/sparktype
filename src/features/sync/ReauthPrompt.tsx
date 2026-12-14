/**
 * The "sign in again" prompt the account page shows when the service refuses a write for an old
 * session. The service wants a session under 15 minutes old for a password change, a data export
 * and a deletion; rather than a dead end, the prompt emails a fresh sign-in link.
 *
 * One component for all three so the wording, the captcha and the sent/failed notices stay the
 * same wherever the refusal came from. The leading sentence changes with the action.
 */
import { useState } from 'react';
import { Button } from '@/core/components/ui/button';
import { AuthError, getAuthClient } from '@/core/services/sync/authClient';
import { buildAccountCallbackUrl, buildSignInErrorCallbackUrl } from './signInReturn';
import { TurnstileWidget } from './TurnstileWidget';

export const MAGIC_LINK_SENT = 'We sent a sign-in link. It works for 5 minutes.';
export const LINK_ERROR = "We couldn't send the link. Check your connection and try again.";

interface ReauthPromptProps {
  /** What the person has to sign in again to do, e.g. `Sign in again to export your data`. */
  message: string;
  /** Where the sign-in link is sent. */
  email: string;
  /** A forgotten-password sign-in returns to the new-password form rather than the page. */
  forgot?: boolean;
}

export function ReauthPrompt({ message, email, forgot = false }: ReauthPromptProps) {
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [captchaToken, setCaptchaToken] = useState<string | null>(null);
  const [captchaFailed, setCaptchaFailed] = useState(false);
  const [captchaResetKey, setCaptchaResetKey] = useState(0);

  const sendLink = async () => {
    if (busy) return;

    setBusy(true);
    setError(null);
    setStatus(null);

    try {
      const callbackURL = buildAccountCallbackUrl(window.location.origin, { forgot });
      await getAuthClient().sendMagicLink({
        email,
        callbackURL,
        errorCallbackURL: buildSignInErrorCallbackUrl(callbackURL),
        captchaToken,
      });
      setStatus(MAGIC_LINK_SENT);
    } catch (failure) {
      setError(
        failure instanceof AuthError && failure.message.trim() ? failure.message : LINK_ERROR,
      );
    } finally {
      setBusy(false);
      setCaptchaToken(null);
      setCaptchaResetKey((key) => key + 1);
    }
  };

  return (
    <div className="space-y-3">
      <p
        role="alert"
        className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-amber-500/40 dark:bg-amber-500/10 dark:text-amber-200"
      >
        {message}
      </p>
      <Button
        type="button"
        className="rounded-full"
        disabled={busy || (!captchaToken && !captchaFailed)}
        onClick={() => void sendLink()}
      >
        Email me a sign-in link
      </Button>
      <TurnstileWidget
        onToken={setCaptchaToken}
        onFailure={() => setCaptchaFailed(true)}
        onReady={() => setCaptchaFailed(false)}
        resetKey={captchaResetKey}
      />
      {status && (
        <p role="status" className="text-sm text-muted-foreground">
          {status}
        </p>
      )}
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}
