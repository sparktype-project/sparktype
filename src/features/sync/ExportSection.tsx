/**
 * "Your data" on the account page: ask for an export of everything Sparktype holds, then follow
 * the job and offer the download.
 *
 * The service builds the zip in the background and reports one of four states through
 * `GET /v1/account/export`. The section polls only while an export is `requested` and stops on
 * unmount, so nothing keeps asking after the person leaves. An export that failed for size is not
 * retryable from here: no amount of trying makes it smaller, so the copy points at support. The
 * download is the service route rather than a signed URL, so opening it sends the cookie session
 * and a forwarded link downloads nothing.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { Button } from '@/core/components/ui/button';
import {
  AuthError,
  EXPORT_RATE_LIMITED_MESSAGE,
  exportDownloadUrl,
  getAuthClient,
  type AccountExport,
} from '@/core/services/sync/authClient';
import { formatAccountDate } from './accountDates';
import { ReauthPrompt } from './ReauthPrompt';

/** How often a `requested` export is re-read. */
export const EXPORT_POLL_MS = 5_000;

export const EXPORT_LOAD_ERROR = "We couldn't check your exports. Check your connection and try again.";
export const EXPORT_REQUEST_ERROR =
  "We couldn't start your export. Check your connection and try again.";
export const SIGNED_OUT_MESSAGE = 'Sign in again to see your exports';

function messageFor(failure: unknown, fallback: string): string {
  return failure instanceof AuthError && failure.message.trim() ? failure.message : fallback;
}

interface ExportSectionProps {
  /** Where a sign-in-again link is sent. */
  email: string;
}

export function ExportSection({ email }: ExportSectionProps) {
  const [current, setCurrent] = useState<AccountExport | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [requesting, setRequesting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reauthRequired, setReauthRequired] = useState(false);
  const mountedRef = useRef(true);
  /**
   * Only the newest request may write. A slow answer for an older state must never replace a
   * newer one, or the section would go back to polling a job that has already finished.
   */
  const requestIdRef = useRef(0);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  /** Read the latest state. `stop` ends polling: the session is gone and asking again is noise. */
  const read = useCallback(async (options: { silent?: boolean } = {}): Promise<'ok' | 'stop'> => {
    const requestId = requestIdRef.current + 1;
    requestIdRef.current = requestId;

    if (!options.silent) {
      setLoading(true);
      setLoadError(null);
    }

    try {
      const latest = await getAuthClient().getExport();
      if (!mountedRef.current || requestId !== requestIdRef.current) return 'ok';
      setCurrent(latest);
      setLoadError(null);
      return 'ok';
    } catch (failure) {
      if (!mountedRef.current || requestId !== requestIdRef.current) return 'ok';
      if (failure instanceof AuthError && failure.kind === 'unauthorized') {
        setLoadError(SIGNED_OUT_MESSAGE);
        return 'stop';
      }
      // A poll that fails keeps the state it already has: the next poll tries again.
      if (options.silent) return 'ok';
      // The account page has already handled a signed-out answer; here the useful thing to say is
      // that the export state could not be read.
      setLoadError(messageFor(failure, EXPORT_LOAD_ERROR));
      return 'ok';
    } finally {
      if (mountedRef.current && !options.silent && requestId === requestIdRef.current) {
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    void read();
  }, [read]);

  const state = current?.state ?? null;

  // Poll only while the job is running, one request at a time: the next one starts five seconds
  // after the last answer, so a slow connection never stacks requests. The effect tears down on
  // unmount and on the first answer that is not `requested`.
  useEffect(() => {
    if (state !== 'requested') return;

    let cancelled = false;
    let timer: number | undefined;

    const poll = async () => {
      const outcome = await read({ silent: true });
      if (cancelled || outcome === 'stop') return;
      timer = window.setTimeout(() => {
        void poll();
      }, EXPORT_POLL_MS);
    };

    timer = window.setTimeout(() => {
      void poll();
    }, EXPORT_POLL_MS);

    return () => {
      cancelled = true;
      if (timer !== undefined) window.clearTimeout(timer);
    };
  }, [state, read]);

  const startExport = async () => {
    if (requesting) return;

    setRequesting(true);
    setError(null);
    setReauthRequired(false);

    try {
      const started = await getAuthClient().requestExport();
      if (!mountedRef.current) return;
      // A read started before this request must not put the older state back.
      requestIdRef.current += 1;
      setCurrent(started);
    } catch (failure) {
      if (!mountedRef.current) return;
      if (failure instanceof AuthError) {
        if (failure.kind === 'reauth_required') {
          setReauthRequired(true);
          return;
        }
        if (failure.kind === 'rate_limited') {
          setError(EXPORT_RATE_LIMITED_MESSAGE);
          return;
        }
        if (failure.kind === 'active_export') {
          // Something is already running; the poll will report it.
          setError(failure.message);
          await read({ silent: true });
          return;
        }
      }
      setError(messageFor(failure, EXPORT_REQUEST_ERROR));
    } finally {
      if (mountedRef.current) setRequesting(false);
    }
  };

  const exportButton = (label: string) => (
    <Button
      type="button"
      className="rounded-full"
      disabled={requesting}
      onClick={() => void startExport()}
    >
      {requesting ? 'Starting your export' : label}
    </Button>
  );

  return (
    <section aria-labelledby="account-data-heading" className="space-y-3">
      <h2 id="account-data-heading" className="text-base font-semibold">
        Your data
      </h2>
      <p className="text-sm text-muted-foreground">
        Download a copy of your account and your sites. It comes as a zip file.
      </p>

      {reauthRequired ? <ReauthPrompt message="Sign in again to export your data" email={email} /> : null}

      {loading ? (
        <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          Checking your exports
        </p>
      ) : null}

      {!loading && loadError ? (
        <div className="space-y-2">
          <p role="alert" className="text-sm text-destructive">
            {loadError}
          </p>
          <Button type="button" variant="outline" className="rounded-full" onClick={() => void read()}>
            Try again
          </Button>
        </div>
      ) : null}

      {!loading && !loadError && state === 'requested' ? (
        <p role="status" className="flex items-center gap-2 text-sm text-foreground">
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          Preparing your export
        </p>
      ) : null}

      {!loading && !loadError && state === 'ready' && current ? (
        <div className="space-y-2">
          <p className="text-sm text-foreground">Your export is ready</p>
          <p className="text-sm text-muted-foreground">
            {current.expiresAt
              ? `Download it before ${formatAccountDate(current.expiresAt)}`
              : 'Download it while the link lasts'}
          </p>
          <a
            href={exportDownloadUrl(current.id)}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-6 items-center text-sm font-medium text-foreground underline underline-offset-4"
          >
            Download your export
          </a>
        </div>
      ) : null}

      {!loading && !loadError && state === 'expired' ? (
        <div className="space-y-2">
          <p className="text-sm text-foreground">Export expired</p>
          <p className="text-sm text-muted-foreground">
            Download links last 7 days. You can make another export.
          </p>
          {exportButton('Export my data')}
        </div>
      ) : null}

      {!loading && !loadError && state === 'failed' ? (
        <div className="space-y-2">
          <p className="text-sm text-foreground">Export failed</p>
          {current?.failureReason === 'too_large' ? (
            <p className="text-sm text-muted-foreground">
              Your data is too large to export here. Contact support by email
            </p>
          ) : (
            <>
              <p className="text-sm text-muted-foreground">
                Something went wrong while preparing the file.
              </p>
              {exportButton('Try again')}
            </>
          )}
        </div>
      ) : null}

      {!loading && !loadError && state === null ? exportButton('Export my data') : null}

      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
    </section>
  );
}
