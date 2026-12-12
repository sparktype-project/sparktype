/**
 * How a failed sign-in or verification link gets the person back into the editor.
 *
 * better-auth sends the browser to `errorCallbackURL` when a magic link cannot be verified
 * (an expired link, or one that was already used) and appends `error` and
 * `error_description` to that URL. A verification link has no `errorCallbackURL`, so
 * better-auth appends the same `error` to its `callbackURL` instead. The editor uses hash
 * routing, so the magic-link marker is placed in the hash route
 * (`#/?sparktype_signin=expired`); better-auth's own `error` lands in the search before the
 * hash (`/?error=INVALID_TOKEN#/?sparktype_signin=expired`). Either signal is enough for a
 * magic link, and an `error` without the marker is a verification link.
 */

/** Query parameter the editor adds to its home URL for a failed sign-in link. */
export const SIGN_IN_EXPIRED_PARAM = 'sparktype_signin';
export const SIGN_IN_EXPIRED_VALUE = 'expired';

/** Marker inside the `/account` hash route that reveals the new-password-only form. */
export const FORGOT_PASSWORD_PARAM = 'forgot';
const FORGOT_PASSWORD_VALUE = '1';
const ACCOUNT_HASH_PATH = '/account';

/** `https://origin/#/account`, optionally with the forgot-password marker. */
export function buildAccountCallbackUrl(origin: string, options: { forgot?: boolean } = {}): string {
  const url = new URL(origin);
  url.hash = `#${ACCOUNT_HASH_PATH}${
    options.forgot
      ? `?${FORGOT_PASSWORD_PARAM}=${FORGOT_PASSWORD_VALUE}`
      : ''
  }`;
  return url.toString();
}

/** better-auth's error codes for a token that is invalid, used or expired. */
const LINK_TOKEN_ERRORS = new Set([
  'INVALID_TOKEN',
  'TOKEN_EXPIRED',
  'INVALID_TOKEN_ERROR',
  'TOKEN_EXPIRED_ERROR',
]);

/** The kinds of failed link the editor can land from. */
export interface SignInReturn {
  /** A link (sign-in or verification) could not be used. */
  expired: boolean;
  /** The failed link was an email verification link rather than a magic sign-in link. */
  verificationExpired: boolean;
  /** The failed magic link was for a forgotten password and should return to that flow. */
  forgotPassword: boolean;
}

/**
 * Where better-auth should send the browser when a magic link fails: the editor's home
 * route, carrying the expired marker inside the hash. A forgot-password link keeps its flag,
 * so the replacement link it offers still returns to the new-password form.
 */
export function buildSignInErrorCallbackUrl(callbackURL: string): string {
  const url = new URL(callbackURL);
  const forgot = hasForgotPasswordMarker({ hash: url.hash });
  url.hash = `#/?${SIGN_IN_EXPIRED_PARAM}=${SIGN_IN_EXPIRED_VALUE}${
    forgot ? `&${FORGOT_PASSWORD_PARAM}=${FORGOT_PASSWORD_VALUE}` : ''
  }`;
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

function isLinkTokenError(value: string | null): boolean {
  if (!value) return false;
  return LINK_TOKEN_ERRORS.has(value.toUpperCase());
}

/**
 * Whether the current URL is a failed link return, and which kind. Reads the magic-link
 * marker from the search or from inside the hash first, then better-auth's own token error
 * code (which may be lowercase in the wild).
 */
export function parseSignInReturn(location: { search: string; hash: string }): SignInReturn {
  const queries = queryStrings(location);

  // The marker is specific to a magic link, so it wins even when better-auth also added its
  // generic error parameter.
  for (const query of queries) {
    const params = new URLSearchParams(query);
    if (params.get(SIGN_IN_EXPIRED_PARAM) === SIGN_IN_EXPIRED_VALUE) {
      return {
        expired: true,
        verificationExpired: false,
        forgotPassword: params.get(FORGOT_PASSWORD_PARAM) === FORGOT_PASSWORD_VALUE,
      };
    }
  }

  for (const query of queries) {
    const params = new URLSearchParams(query);
    if (isLinkTokenError(params.get('error'))) {
      return { expired: true, verificationExpired: true, forgotPassword: false };
    }
  }

  return { expired: false, verificationExpired: false, forgotPassword: false };
}

/** Whether the `/account` hash route carries the marker a forgot-password link adds. */
export function hasForgotPasswordMarker(location: { hash: string }): boolean {
  const hash = location.hash.replace(/^#/, '');
  const questionMark = hash.indexOf('?');
  if (questionMark === -1) return false;
  const params = new URLSearchParams(hash.slice(questionMark + 1));
  return params.get(FORGOT_PASSWORD_PARAM) === FORGOT_PASSWORD_VALUE;
}
