/**
 * The restore link's landing page, at `/#/restore?token=...`.
 *
 * The service emails a link to this page; the page posts the token back once and says what
 * happened. The page is public on purpose: a pending deletion refuses every session creation, so
 * the person cannot be signed in while they may need to restore. The token in the mail is the only
 * credential.
 *
 * The service builds the link as a plain path (`/restore?token=`) rather than a hash route, so
 * `restoreHashUrl` moves it into the hash before the router mounts; the page also reads the
 * before-hash query in case it is opened where that has not happened.
 */
import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Loader2 } from 'lucide-react';
import { Button } from '@/core/components/ui/button';
import {
  AuthError,
  RATE_LIMITED_MESSAGE,
  getAuthClient,
} from '@/core/services/sync/authClient';

type RestoreState = 'restoring' | 'restored' | 'gone' | 'missing' | 'failed' | 'throttled';

export const RESTORE_FAILED_MESSAGE =
  "We couldn't restore your account. Check your connection and try again.";

/** A token from before the hash, for a link opened without `restoreHashUrl` running first. */
function preHashToken(): string | null {
  if (typeof window === 'undefined') return null;
  return new URLSearchParams(window.location.search).get('token');
}

/**
 * Take the token out of the address bar and the history entry. It is a credential: leaving it in
 * the URL keeps it in history for the next person at this browser, and a reload would post it
 * again and be told the link was already used.
 */
function clearTokenFromAddress(): void {
  if (typeof window === 'undefined') return;
  const clean = `${window.location.origin}/#/restore`;
  if (window.location.href === clean) return;
  window.history.replaceState({}, '', clean);
}

export default function RestoreAccountPage() {
  const [searchParams] = useSearchParams();
  const token = searchParams.get('token') ?? preHashToken();
  const [state, setState] = useState<RestoreState>('restoring');
  /** The token already sent, so a re-render or a StrictMode double effect posts nothing twice. */
  const postedRef = useRef<string | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const redeem = async (value: string) => {
    setState('restoring');

    try {
      await getAuthClient().restoreAccount(value);
      if (mountedRef.current) setState('restored');
    } catch (failure) {
      if (!mountedRef.current) return;
      if (failure instanceof AuthError) {
        if (failure.kind === 'restore_gone') {
          setState('gone');
          return;
        }
        if (failure.kind === 'rate_limited') {
          setState('throttled');
          return;
        }
      }
      setState('failed');
    }
  };

  useEffect(() => {
    if (!token) {
      setState('missing');
      return;
    }
    if (postedRef.current === token) return;
    postedRef.current = token;
    // The token is in component state now; the address bar has no reason to keep it.
    clearTokenFromAddress();
    void redeem(token);
    // The token is the only input; `redeem` is recreated each render and must not restart it.
  }, [token]);

  return (
    <>
      <title>Restore your account | Sparktype</title>
      <main className="mx-auto flex min-h-screen w-full max-w-[520px] flex-col justify-center px-4 py-10">
        <h1 className="font-serif text-3xl text-foreground">Restore your account</h1>

        {state === 'restoring' ? (
          <p role="status" className="mt-6 flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            Restoring your account
          </p>
        ) : null}

        {state === 'restored' ? (
          <div role="status" className="mt-6 space-y-4">
            <p className="text-sm text-foreground">Your account is restored</p>
            <p className="text-sm text-muted-foreground">
              Sign in to carry on where you left off.
            </p>
            <Button asChild className="rounded-full">
              <Link to="/account">Sign in</Link>
            </Button>
          </div>
        ) : null}

        {state === 'gone' ? (
          <div className="mt-6 space-y-3">
            <p role="alert" className="text-sm text-foreground">
              This link has expired or was already used
            </p>
            <p className="text-sm text-muted-foreground">
              If your account was deleted, it cannot be restored now. Contact support if you think
              this is wrong.
            </p>
          </div>
        ) : null}

        {state === 'missing' ? (
          <div className="mt-6 space-y-3">
            <p role="alert" className="text-sm text-foreground">
              This link has no restore token
            </p>
            <p className="text-sm text-muted-foreground">
              Open the link in your email again, or contact support.
            </p>
          </div>
        ) : null}

        {state === 'throttled' ? (
          <div className="mt-6 space-y-3">
            <p role="alert" className="text-sm text-foreground">
              {RATE_LIMITED_MESSAGE}
            </p>
            {token ? (
              <Button type="button" className="rounded-full" onClick={() => void redeem(token)}>
                Try again
              </Button>
            ) : null}
          </div>
        ) : null}

        {state === 'failed' ? (
          <div className="mt-6 space-y-3">
            <p role="alert" className="text-sm text-destructive">
              {RESTORE_FAILED_MESSAGE}
            </p>
            {token ? (
              <Button
                type="button"
                className="rounded-full"
                onClick={() => void redeem(token)}
              >
                Try again
              </Button>
            ) : null}
          </div>
        ) : null}
      </main>
    </>
  );
}
