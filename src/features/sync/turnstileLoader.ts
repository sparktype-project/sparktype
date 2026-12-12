/**
 * Loading and site-key helpers for Cloudflare Turnstile.
 *
 * The widget itself lives in `TurnstileWidget.tsx`; the shared script loader is here so the
 * component file exports only components (React fast refresh) and tests can drive the loader
 * without rendering.
 */

export const TURNSTILE_SCRIPT_URL =
  'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';

/** Cloudflare's always-pass test key, used when no site key is configured. */
export const TURNSTILE_TEST_SITE_KEY = '1x00000000000000000000AA';

export const TURNSTILE_LOAD_FAILED_MESSAGE =
  "We couldn't check you're human. Reload and try again";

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

/** The configured site key, falling back to Cloudflare's always-pass test key. */
export function getTurnstileSiteKey(): string {
  const configured = import.meta.env.VITE_TURNSTILE_SITE_KEY;
  return typeof configured === 'string' && configured.trim()
    ? configured.trim()
    : TURNSTILE_TEST_SITE_KEY;
}

/** Load the Turnstile script once; later callers share the same promise. */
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

    const onLoad = () => {
      if (window.turnstile) resolve(window.turnstile);
      else reject(new Error('Turnstile did not start'));
    };
    const onError = () => reject(new Error('Turnstile could not load'));

    script.addEventListener('load', onLoad, { once: true });
    script.addEventListener('error', onError, { once: true });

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
}
