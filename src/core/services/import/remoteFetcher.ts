export type RemoteFetcher = (url: string) => Promise<Response>;

const DEFAULT_PROXY_URL = 'https://proxy.sparktype.org';
const UNAVAILABLE = "The import service isn't available right now. Try again in a few minutes.";
/** The proxy counts requests per minute, so 7 waits of 10 seconds outlast its limit. */
const RATE_LIMIT_WAIT_MS = 10_000;
const MAX_RATE_LIMIT_RETRIES = 7;

function proxyBase(): string {
  const base = import.meta.env.VITE_SPARKTYPE_PROXY_URL || DEFAULT_PROXY_URL;
  return String(base).replace(/\/+$/, '');
}

async function requestFromProxy(url: string): Promise<Response> {
  try {
    // Plain GET with no custom headers: the proxy accepts nothing else.
    return await fetch(`${proxyBase()}/fetch?url=${encodeURIComponent(url)}`);
  } catch {
    throw new Error(UNAVAILABLE);
  }
}

/** True when the proxy itself, not the site, is refusing more requests for now. */
function isProxyRateLimit(response: Response): boolean {
  return response.status === 429 && response.headers.get('X-Sparktype-Proxy') === 'error';
}

async function fetchViaProxy(url: string): Promise<Response> {
  let response = await requestFromProxy(url);
  for (let retry = 0; retry < MAX_RATE_LIMIT_RETRIES && isProxyRateLimit(response); retry++) {
    await new Promise((resolve) => setTimeout(resolve, RATE_LIMIT_WAIT_MS));
    response = await requestFromProxy(url);
  }

  const marker = response.headers.get('X-Sparktype-Proxy');
  if (marker === 'ok') return response;

  if (marker === 'error') {
    let message: unknown;
    try {
      message = ((await response.json()) as { error?: unknown }).error;
    } catch {
      throw new Error(UNAVAILABLE);
    }
    if (typeof message !== 'string' || !message) throw new Error(UNAVAILABLE);
    throw new Error(`The import service couldn't fetch this file: ${message}`);
  }

  throw new Error(UNAVAILABLE);
}

/**
 * Fetches remote files directly, and through the import proxy once an origin
 * has refused a direct read. A CORS block or network failure surfaces as a
 * TypeError. Blocked origins are remembered per fetcher.
 */
export function createRemoteFetcher(): RemoteFetcher {
  const blockedOrigins = new Set<string>();

  return async (url) => {
    const origin = new URL(url).origin;

    if (!blockedOrigins.has(origin)) {
      try {
        return await fetch(url, { credentials: 'omit' });
      } catch (error) {
        if (!(error instanceof TypeError)) throw error;
        blockedOrigins.add(origin);
      }
    }

    return fetchViaProxy(url);
  };
}
