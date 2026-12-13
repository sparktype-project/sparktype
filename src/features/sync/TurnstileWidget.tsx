/**
 * Cloudflare Turnstile, rendered in place.
 *
 * The widget renders Cloudflare's managed challenge and hands the token up through `onToken`; a
 * parent that resubmits the form passes a new `resetKey` to swap the single-use token for a fresh
 * one. The site key and the one-per-page script loader live in `turnstileLoader.ts`.
 *
 * A strict privacy browser can block the script. That must never trap the form: the widget says
 * so in plain language, clears the token and leaves the submit button working. The service is the
 * final judge of a captcha.
 */
import { useEffect, useRef, useState } from 'react';
import {
  TURNSTILE_LOAD_FAILED_MESSAGE,
  getTurnstileSiteKey,
  loadTurnstile,
} from './turnstileLoader';

export interface TurnstileWidgetProps {
  onToken: (token: string | null) => void;
  /** Increment to discard the used token and render a fresh challenge. */
  resetKey?: number;
  /** Called once when the widget cannot check the person, so its parent can stop waiting. */
  onFailure?: () => void;
  /** Called once the challenge is rendered and a token can be expected. */
  onReady?: () => void;
  /**
   * `interaction-only` (the default) keeps the widget out of sight unless Cloudflare needs the
   * person to do something; `always` shows it.
   */
  appearance?: 'always' | 'interaction-only';
  className?: string;
}

export function TurnstileWidget({
  onToken,
  resetKey = 0,
  onFailure,
  onReady,
  appearance = 'interaction-only',
  className,
}: TurnstileWidgetProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const widgetIdRef = useRef<string | number | null>(null);
  const onTokenRef = useRef(onToken);
  const onFailureRef = useRef(onFailure);
  const onReadyRef = useRef(onReady);
  const lastResetRef = useRef(resetKey);
  const [failed, setFailed] = useState(false);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    onTokenRef.current = onToken;
    onFailureRef.current = onFailure;
    onReadyRef.current = onReady;
  }, [onToken, onFailure, onReady]);

  useEffect(() => {
    let cancelled = false;

    const fail = () => {
      if (cancelled) return;
      onTokenRef.current(null);
      setFailed(true);
      onFailureRef.current?.();
    };

    /** A challenge that expired, errored or timed out leaves the service as the final judge. */
    const failChallenge = () => {
      if (cancelled) return;
      onTokenRef.current(null);
      setFailed(true);
      onFailureRef.current?.();
    };

    const siteKey = getTurnstileSiteKey();
    if (!siteKey) {
      fail();
      return () => {
        cancelled = true;
      };
    }

    loadTurnstile()
      .then((turnstile) => {
        if (cancelled || !containerRef.current) return;

        try {
          const widgetId = turnstile.render(containerRef.current, {
            sitekey: siteKey,
            theme: 'auto',
            appearance,
            callback: (token) => onTokenRef.current(token),
            'expired-callback': failChallenge,
            'error-callback': failChallenge,
            'timeout-callback': failChallenge,
          });

          // A render that returns nothing has not produced a widget; waiting for a token
          // would disable the form forever.
          if (widgetId === undefined || widgetId === null) {
            fail();
            return;
          }

          widgetIdRef.current = widgetId;
          setReady(true);
          onReadyRef.current?.();
        } catch {
          fail();
        }
      })
      .catch(fail);

    return () => {
      cancelled = true;
      const id = widgetIdRef.current;
      widgetIdRef.current = null;
      if (id !== null && window.turnstile?.remove) {
        try {
          window.turnstile.remove(id);
        } catch {
          // Removing a widget the script already forgot is harmless.
        }
      }
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!ready) return;
    if (lastResetRef.current === resetKey) return;
    lastResetRef.current = resetKey;

    const id = widgetIdRef.current;
    if (id === null || !window.turnstile) return;
    try {
      window.turnstile.reset(id);
      onTokenRef.current(null);
    } catch {
      // A reset that the script refuses leaves the previous token; the service decides.
    }
  }, [ready, resetKey]);

  return (
    <div className={className}>
      {failed ? (
        <p role="status" className="text-sm text-muted-foreground">
          {TURNSTILE_LOAD_FAILED_MESSAGE}
        </p>
      ) : null}
      <div ref={containerRef} data-testid="turnstile-widget" />
    </div>
  );
}
