/**
 * Loading and site-key helpers for Cloudflare Turnstile.
 *
 * The widget itself lives in `TurnstileWidget.tsx`; the shared script loader is here so the
 * component file exports only components (React fast refresh) and tests can drive the loader
 * without rendering.
 */
import { CAPTCHA_FAILED_MESSAGE } from '@/core/services/sync/authMessages';

export const TURNSTILE_SCRIPT_URL =
  'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';

/** Cloudflare's always-pass test key, used only in development and tests. */
export const TURNSTILE_TEST_SITE_KEY = '1x00000000000000000000AA';

/** How long a pending script load may sit before the widget gives up and lets the service judge. */
export const TURNSTILE_LOAD_TIMEOUT_MS = 10_000;

export const TURNSTILE_LOAD_FAILED_MESSAGE = CAPTCHA_FAILED_MESSAGE;

const MISSING_SITE_KEY_MESSAGE =
  'Turnstile site key is missing: set VITE_TURNSTILE_SITE_KEY for this build.';

export interface TurnstileApi {
  render(
    container: HTMLElement,
    options: {
      sitekey: string;
      theme?: 'auto' | 'light' | 'dark';
      appearance?: 'always' | 'execute' | 'interaction-only';
      callback?: (token: string) => void;
      'expired-callback'?: () => void;
      'error-callback'?: () => void;
      'timeout-callback'?: () => void;
    },
  ): string | number | undefined;
  reset(widgetId: string | number): void;
  remove?(widgetId: string | number): void;
}

declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

let scriptPromise: Promise<TurnstileApi> | null = null;
let loadTimeout: ReturnType<typeof setTimeout> | null = null;
let missingSiteKeyLogged = false;

function clearLoadTimeout(): void {
  if (loadTimeout === null) return;
  clearTimeout(loadTimeout);
  loadTimeout = null;
}

/** Whether the always-pass test key may stand in for a configured one. */
function mayUseTestKey(): boolean {
  return import.meta.env.DEV || import.meta.env.MODE === 'test';
}

/**
 * The configured site key. In development and tests a missing key falls back to Cloudflare's
 * always-pass test key; a production build with no key returns null so the widget can show its
 * failed state instead of silently accepting every request.
 */
export function getTurnstileSiteKey(): string | null {
  const configured = import.meta.env.VITE_TURNSTILE_SITE_KEY;
  if (typeof configured === 'string' && configured.trim()) return configured.trim();

  if (mayUseTestKey()) return TURNSTILE_TEST_SITE_KEY;

  if (!missingSiteKeyLogged) {
    missingSiteKeyLogged = true;
    console.error(MISSING_SITE_KEY_MESSAGE);
  }
  return null;
}

/**
 * Load the Turnstile script once; later callers share the same promise. A failed load removes
 * its `<script>` and forgets the promise, so the next mount starts a clean retry instead of
 * attaching listeners to an element that will never fire again.
 */
export function loadTurnstile(): Promise<TurnstileApi> {
  if (typeof window === 'undefined') {
    return Promise.reject(new Error('Turnstile needs a browser'));
  }
  if (window.turnstile) return Promise.resolve(window.turnstile);
  if (scriptPromise) return scriptPromise;

  const promise = new Promise<TurnstileApi>((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(
      `script[src^="${TURNSTILE_SCRIPT_URL.split('?')[0]}"]`,
    );
    const script = existing ?? document.createElement('script');

    const cleanup = () => {
      script.removeEventListener('load', onLoad);
      script.removeEventListener('error', onError);
      clearLoadTimeout();
    };
    const fail = (error: Error) => {
      cleanup();
      script.remove();
      reject(error);
    };

    const onLoad = () => {
      cleanup();
      if (window.turnstile) {
        resolve(window.turnstile);
        return;
      }
      fail(new Error('Turnstile did not start'));
    };
    const onError = () => fail(new Error('Turnstile could not load'));

    script.addEventListener('load', onLoad, { once: true });
    script.addEventListener('error', onError, { once: true });

    // A strict browser (or a blocked request) can leave the script pending forever. Give up
    // after a short wait so the form falls back to the service judging the request.
    loadTimeout = setTimeout(
      () => fail(new Error('Turnstile did not load in time')),
      TURNSTILE_LOAD_TIMEOUT_MS,
    );

    if (!existing) {
      script.src = TURNSTILE_SCRIPT_URL;
      script.async = true;
      document.head.appendChild(script);
    }
  }).catch((error: unknown) => {
    // Let a later mount try again rather than remembering a failed load for the whole session.
    scriptPromise = null;
    throw error;
  });

  scriptPromise = promise;
  return promise;
}

/** Test only: forget the cached script promise so a fresh load can be observed. */
export function resetTurnstileLoaderForTests(): void {
  scriptPromise = null;
  clearLoadTimeout();
  missingSiteKeyLogged = false;
}
