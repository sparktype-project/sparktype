/**
 * How a failed sign-in link gets the person back into the editor.
 *
 * better-auth sends the browser to `errorCallbackURL` when a magic link cannot be verified
 * (an expired link, or one that was already used) and appends `error` and
 * `error_description` to that URL. The editor uses hash routing, so the marker is placed in
 * the hash route (`#/?sparktype_signin=expired`); better-auth's own `error` lands in the
 * search before the hash (`/?error=INVALID_TOKEN#/?sparktype_signin=expired`). Either signal
 * is enough, so the parser reads both.
 */

/** Query parameter the editor adds to its home URL for a failed sign-in link. */
export const SIGN_IN_EXPIRED_PARAM = 'sparktype_signin';
export const SIGN_IN_EXPIRED_VALUE = 'expired';

/** better-auth's error code for a token that is invalid, used or expired. */
export const MAGIC_LINK_INVALID_TOKEN_ERROR = 'INVALID_TOKEN';

/**
 * Where better-auth should send the browser when a magic link fails: the editor's home
 * route, carrying the expired marker inside the hash.
 */
export function buildSignInErrorCallbackUrl(callbackURL: string): string {
  const url = new URL(callbackURL);
  url.hash = `#/?${SIGN_IN_EXPIRED_PARAM}=${SIGN_IN_EXPIRED_VALUE}`;
  return url.toString();
}

function queryStrings(location: { search: string; hash: string }): string[] {
  const queries: string[] = [];

  const search = location.search.replace(/^\?/, '');
  if (search) queries.push(search);

  const hash = location.hash.replace(/^#/, '');
  const questionMark = hash.indexOf('?');
  if (questionMark !== -1) {
    const hashQuery = hash.slice(questionMark + 1);
    if (hashQuery) queries.push(hashQuery);
  }

  return queries;
}

/**
 * Whether the current URL is a magic-link return that failed because the link cannot be
 * used. Reads the marker from the search, from inside the hash, or better-auth's own
 * `error=INVALID_TOKEN` code.
 */
export function parseSignInReturn(location: { search: string; hash: string }): {
  expired: boolean;
} {
  for (const query of queryStrings(location)) {
    const params = new URLSearchParams(query);

    if (params.get(SIGN_IN_EXPIRED_PARAM) === SIGN_IN_EXPIRED_VALUE) {
      return { expired: true };
    }

    if (params.get('error') === MAGIC_LINK_INVALID_TOKEN_ERROR) {
      return { expired: true };
    }
  }

  return { expired: false };
}
