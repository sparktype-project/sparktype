/**
 * Addresses supplied by Sparktype Services.
 *
 * A URL from a service response can end up in `window.open` or an anchor `href`. Browsers run
 * `javascript:` and render `data:` documents, protocol-relative links can leave the editor's
 * origin, and an editor served over http must not be sent to a plain-http address on the
 * internet. So only web addresses are accepted, and plain http only for a local service.
 */

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1']);

function parse(url: string): URL | null {
  try {
    return new URL(url.trim());
  } catch {
    return null;
  }
}

/**
 * True for a URL that is safe to navigate to: `https:` anywhere, `http:` only for `localhost`
 * or `127.0.0.1` (so a service running locally still works).
 */
export function isSafeNavigationUrl(url: string): boolean {
  const parsed = parse(url);
  if (!parsed || !parsed.hostname) return false;
  if (parsed.protocol === 'https:') return true;
  if (parsed.protocol === 'http:') return LOCAL_HOSTS.has(parsed.hostname);
  return false;
}

/** True for any absolute `http:` or `https:` address with a host, local or on the internet. */
export function isHttpUrl(url: string): boolean {
  const parsed = parse(url);
  if (!parsed || !parsed.hostname) return false;
  return parsed.protocol === 'http:' || parsed.protocol === 'https:';
}
