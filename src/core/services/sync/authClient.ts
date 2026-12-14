/**
 * Typed client for Sparktype's authentication endpoints.
 *
 * Two families live behind one interface: Better Auth's `/api/auth/*` routes (sign-up, sign-in,
 * magic link, verification, password change, session revocation, display name) and the service's
 * own `/v1/account` routes (the account summary, adding a password to a magic-link account, the
 * terms and marketing records, the data export, account deletion and the restore link's post).
 *
 * Every request carries cookies. The Turnstile token goes in `x-captcha-response` on the three
 * endpoints the service protects with a captcha: sign-up, password sign-in and the magic-link
 * request. Errors become an `AuthError` whose `kind` is what the screens decide on; the message
 * is written for the person and is safe to show as-is.
 */
import { getServiceBaseUrl } from '@/features/sync/engineInstance';
import { CAPTCHA_FAILED_MESSAGE } from './authMessages';

export { CAPTCHA_FAILED_MESSAGE };

export type AuthErrorKind =
  | 'invalid_credentials'
  | 'too_many_attempts'
  | 'email_not_verified'
  | 'terms_required'
  | 'password_breached'
  | 'password_too_short'
  | 'reauth_required'
  | 'password_exists'
  | 'account_pending_deletion'
  | 'staff_cannot_delete'
  | 'active_export'
  | 'rate_limited'
  | 'restore_gone'
  | 'captcha'
  | 'unauthorized'
  | 'invalid'
  | 'server'
  | 'offline';

export const BREACHED_PASSWORD_MESSAGE =
  'That password has appeared in a data breach. Choose a different one.';
export const WEAK_PASSWORD_MESSAGE = 'Use at least 10 characters';
export const INVALID_CREDENTIALS_MESSAGE = 'Email or password is incorrect';
/** Neutral wording; the sign-in screen adds the sign-in-link suggestion where it belongs. */
export const TOO_MANY_ATTEMPTS_MESSAGE = 'Too many attempts. Try again in a few minutes';
export const REAUTH_REQUIRED_MESSAGE = 'Sign in again to change your password';
export const TERMS_REQUIRED_MESSAGE = 'Accept the terms to create an account';
export const STAFF_CANNOT_DELETE_MESSAGE = 'Staff accounts cannot be deleted from here';
export const EXPORT_ACTIVE_MESSAGE = 'An export is already being prepared';
/** The export screen's own limit copy; the error kind itself stays neutral for other routes. */
export const EXPORT_RATE_LIMITED_MESSAGE = 'You can request another export in 24 hours';
export const RESTORE_GONE_MESSAGE = 'This link has expired or was already used';
/** Any account route the service throttles; it is not one message per feature. */
export const RATE_LIMITED_MESSAGE = 'Too many attempts. Try again in a minute';
export const PENDING_DELETION_MESSAGE = 'This account is scheduled for deletion';

const AUTH_ERROR_MESSAGES: Record<AuthErrorKind, string> = {
  invalid_credentials: INVALID_CREDENTIALS_MESSAGE,
  too_many_attempts: TOO_MANY_ATTEMPTS_MESSAGE,
  email_not_verified: 'Verify your email to continue',
  terms_required: TERMS_REQUIRED_MESSAGE,
  password_breached: BREACHED_PASSWORD_MESSAGE,
  password_too_short: WEAK_PASSWORD_MESSAGE,
  reauth_required: REAUTH_REQUIRED_MESSAGE,
  password_exists: 'That account already has a password.',
  account_pending_deletion: PENDING_DELETION_MESSAGE,
  staff_cannot_delete: STAFF_CANNOT_DELETE_MESSAGE,
  active_export: EXPORT_ACTIVE_MESSAGE,
  rate_limited: RATE_LIMITED_MESSAGE,
  restore_gone: RESTORE_GONE_MESSAGE,
  captcha: CAPTCHA_FAILED_MESSAGE,
  unauthorized: 'Sign in again to continue',
  invalid: "That didn't work. Check the details and try again.",
  server: 'Sparktype had a problem. Try again.',
  offline: "We couldn't reach Sparktype. Check your connection and try again.",
};

export class AuthError extends Error {
  readonly kind: AuthErrorKind;
  readonly status?: number;
  /** Seconds the service asked the person to wait, for `too_many_attempts`. */
  readonly retryAfter?: number;
  /**
   * The purge date from an `ACCOUNT_PENDING_DELETION` refusal, ISO 8601. The only place the
   * pending state is revealed is a sign-in that proved the password, and this is when the
   * account is erased if it is not restored.
   */
  readonly purgeAt?: string;

  constructor(
    kind: AuthErrorKind,
    status?: number,
    details: { message?: string; retryAfter?: number; purgeAt?: string } = {},
  ) {
    const message = details.message?.trim() ? details.message : AUTH_ERROR_MESSAGES[kind];
    super(message);
    this.name = 'AuthError';
    this.kind = kind;
    this.status = status;
    if (details.retryAfter !== undefined) this.retryAfter = details.retryAfter;
    if (details.purgeAt !== undefined) this.purgeAt = details.purgeAt;
  }
}

/** The account summary from `GET /v1/account`. */
export interface AuthAccount {
  email: string;
  name: string;
  emailVerified: boolean;
  hasPassword: boolean;
  /**
   * The session was created in the last 15 minutes, so a password may be set or replaced.
   * `undefined` means the service did not say; only an explicit `false` means "too old".
   */
  recentSignIn?: boolean;
  /** Whether the account has accepted the current terms version. */
  termsAccepted: boolean;
  /** The version the service is asking for, recorded by `acceptTerms`. */
  termsVersion: string;
  /** Whether the account wants product news and tips. Never inferred from the terms. */
  marketingSubscribed: boolean;
}

/** The states an export passes through; the service's own column value. */
export type AccountExportState = 'requested' | 'ready' | 'failed' | 'expired';

/** The latest export as `GET /v1/account/export` reports it, or as `POST` starts it. */
export interface AccountExport {
  id: string;
  state: AccountExportState;
  /** When the zip became downloadable; null until the job finishes. */
  readyAt: string | null;
  /** When the download link stops working; null until the job finishes. */
  expiresAt: string | null;
  /** Why a failed export gave up; `too_large` is the one with no retry. */
  failureReason: 'too_large' | 'error' | null;
}

export interface SignUpInput {
  email: string;
  password: string;
  name: string;
  /** Where the verification link sends the person after verifying. */
  callbackURL?: string;
  captchaToken?: string | null;
  /** The required terms checkbox. The service refuses a sign-up without it. */
  acceptTerms: boolean;
  /** The optional marketing checkbox; unticked by default. */
  marketing: boolean;
}

export interface SignInInput {
  email: string;
  password: string;
  captchaToken?: string | null;
}

export interface MagicLinkInput {
  email: string;
  callbackURL: string;
  errorCallbackURL?: string;
  captchaToken?: string | null;
}

export interface VerificationInput {
  email: string;
  callbackURL: string;
}

export interface AuthClient {
  signUp(input: SignUpInput): Promise<void>;
  signIn(input: SignInInput): Promise<void>;
  sendMagicLink(input: MagicLinkInput): Promise<void>;
  resendVerification(input: VerificationInput): Promise<void>;
  changePassword(input: { currentPassword: string; newPassword: string }): Promise<void>;
  addPassword(input: { newPassword: string }): Promise<void>;
  revokeOtherSessions(): Promise<void>;
  updateName(name: string): Promise<void>;
  getAccount(): Promise<AuthAccount>;
  /** Record acceptance of the current terms version. Idempotent on the service. */
  acceptTerms(version: string): Promise<void>;
  /** Change the marketing choice. The service stores the row, independent of the terms. */
  setMarketing(subscribed: boolean): Promise<void>;
  /**
   * Ask the service to build a zip of the account's data. Needs a session under 15 minutes
   * old; the job runs in the background and `getExport` reports it.
   */
  requestExport(): Promise<AccountExport>;
  /** The latest export, or null when one was never requested. */
  getExport(): Promise<AccountExport | null>;
  /**
   * Start deleting the account. The address must be typed back, and the session must be recent.
   * Sites go offline and billing stops at once; the account can be restored for 14 days.
   */
  deleteAccount(
    confirmEmail: string,
  ): Promise<{ status: 'locked' | 'already_pending'; purgeAt: string | null }>;
  /**
   * Redeem the restore link's token. Public: the account is locked, so there is no session to
   * send. A used, expired or unknown token is `restore_gone`.
   */
  restoreAccount(token: string): Promise<void>;
}

type ErrorContext = 'sign-in' | 'password' | 'generic';

function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

async function readJson(response: Response): Promise<unknown> {
  try {
    const text = await response.text();
    if (!text.trim()) return undefined;
    return JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }
}

function stringField(record: Record<string, unknown> | null, key: string): string | undefined {
  const value = record?.[key];
  return typeof value === 'string' && value.trim() ? value : undefined;
}

function retryAfterSeconds(response: Response, body: Record<string, unknown> | null): number | undefined {
  const header = response.headers.get('Retry-After');
  if (header) {
    const seconds = Number.parseInt(header, 10);
    if (Number.isFinite(seconds) && seconds >= 0) return seconds;
  }

  const value = body?.retryAfter;
  if (typeof value === 'number' && Number.isFinite(value) && value >= 0) return value;
  if (typeof value === 'string') {
    const seconds = Number.parseInt(value, 10);
    if (Number.isFinite(seconds) && seconds >= 0) return seconds;
  }
  return undefined;
}

function mentionsBreach(message: string | undefined, code: string | undefined): boolean {
  const haystack = `${message ?? ''} ${code ?? ''}`.toLowerCase();
  return (
    haystack.includes('data breach') ||
    haystack.includes('breach') ||
    haystack.includes('pwned') ||
    haystack.includes('compromised')
  );
}

function mentionsLength(message: string | undefined, code: string | undefined): boolean {
  const haystack = `${message ?? ''} ${code ?? ''}`.toLowerCase();
  return (
    haystack.includes('too short') ||
    haystack.includes('too_short') ||
    haystack.includes('at least') ||
    haystack.includes('10 characters') ||
    haystack.includes('minimum')
  );
}

/**
 * The error codes the Better Auth captcha plugin returns. `UNKNOWN_ERROR` is generic, so it
 * only counts when the message also names the captcha.
 */
const CAPTCHA_ERROR_CODES = new Set([
  'MISSING_RESPONSE',
  'VERIFICATION_FAILED',
  'MISSING_SECRET_KEY',
  'SERVICE_UNAVAILABLE',
]);

function mentionsCaptcha(message: string | undefined, code: string | undefined): boolean {
  const haystack = `${message ?? ''} ${code ?? ''}`.toLowerCase();
  return haystack.includes('captcha');
}

function isCaptchaError(status: number, code: string | undefined, message: string | undefined): boolean {
  if (status !== 400 && status !== 403) return false;
  const upper = code?.toUpperCase();
  if (upper && CAPTCHA_ERROR_CODES.has(upper)) return true;
  return (upper === 'UNKNOWN_ERROR' || !code) && mentionsCaptcha(message, code);
}

/** Turn a refused auth request into the kind the screens act on. */
export async function authErrorFromResponse(
  response: Response,
  context: ErrorContext = 'generic',
): Promise<AuthError> {
  const status = response.status;
  const body = asRecord(await readJson(response));
  const code = stringField(body, 'code') ?? stringField(body, 'error');
  const message = stringField(body, 'message');
  const upper = code?.toUpperCase();

  // Captcha rejections are checked first: their 400/403 would otherwise fall into the
  // credential or authorization branches and show the wrong advice.
  if (isCaptchaError(status, code, message)) {
    return new AuthError('captcha', status, { message: CAPTCHA_FAILED_MESSAGE });
  }

  // The pending-deletion refusal comes from the session-create hook: 403 with its own code and
  // the purge date. It is checked before the generic 403 branches, which would call it a plain
  // authorization failure and lose the date.
  if (upper === 'ACCOUNT_PENDING_DELETION' || code === 'account_pending_deletion') {
    const purgeAt = stringField(body, 'purgeAt');
    return new AuthError('account_pending_deletion', status, {
      ...(message === undefined ? {} : { message }),
      ...(purgeAt === undefined ? {} : { purgeAt }),
    });
  }

  // One export a day, one at a time: an in-flight export and the daily limit are different
  // answers from the generic "too many attempts".
  if (code === 'rate_limited') {
    return new AuthError('rate_limited', status, {
      retryAfter: retryAfterSeconds(response, body),
    });
  }

  if (status === 429 || code === 'too_many_attempts') {
    return new AuthError('too_many_attempts', status, {
      retryAfter: retryAfterSeconds(response, body),
    });
  }

  if (status === 403 && (upper === 'EMAIL_NOT_VERIFIED' || code === 'email_not_verified')) {
    return new AuthError('email_not_verified', status);
  }

  if (upper === 'TERMS_REQUIRED' || code === 'terms_required') {
    return new AuthError('terms_required', status, { message: TERMS_REQUIRED_MESSAGE });
  }

  if (status === 403 && code === 'reauth_required') {
    return new AuthError('reauth_required', status);
  }

  if (status === 403 && code === 'staff_cannot_delete') {
    return new AuthError('staff_cannot_delete', status);
  }

  if (status === 409 && code === 'active_export') {
    return new AuthError('active_export', status);
  }

  if (status === 410 && code === 'restore_gone') {
    return new AuthError('restore_gone', status);
  }

  if (status === 409 && code === 'password_exists') {
    return new AuthError('password_exists', status);
  }

  if (status === 400 || status === 422) {
    if (mentionsBreach(message, code)) {
      return new AuthError('password_breached', status, { message: BREACHED_PASSWORD_MESSAGE });
    }
    if (mentionsLength(message, code)) {
      return new AuthError('password_too_short', status, { message: WEAK_PASSWORD_MESSAGE });
    }
    if (context === 'password' && (upper === 'INVALID_PASSWORD' || code === 'invalid_password')) {
      return new AuthError('invalid', status, { message: 'That current password is incorrect' });
    }
    // The account routes write their refusals for the person: a stale terms version, a typed
    // address that does not match. Dropping the message would leave a generic apology they
    // cannot act on. Sign-in and password contexts keep their own kinds above.
    if (status === 422 && message !== undefined) {
      return new AuthError('invalid', status, { message });
    }
    if (status === 400 && context === 'generic' && message !== undefined) {
      return new AuthError('invalid', status, { message });
    }
  }

  if (status === 401 || status === 400) {
    if (context === 'sign-in') return new AuthError('invalid_credentials', status);
    if (context === 'password' && mentionsBreach(message, code)) {
      return new AuthError('password_breached', status, { message: BREACHED_PASSWORD_MESSAGE });
    }
    if (context === 'password' && mentionsLength(message, code)) {
      return new AuthError('password_too_short', status, { message: WEAK_PASSWORD_MESSAGE });
    }
    if (status === 401) return new AuthError('unauthorized', status);
  }

  if (status === 403) return new AuthError('unauthorized', status);
  if (status >= 500) return new AuthError('server', status);
  return new AuthError('invalid', status);
}

const EXPORT_STATES = new Set<AccountExportState>(['requested', 'ready', 'failed', 'expired']);

/**
 * An export as the service reports it. A malformed answer is refused rather than guessed at:
 * the screen's whole job is to show the right state and the right download link.
 */
function accountExportFrom(value: unknown): AccountExport {
  const record = asRecord(value);
  const id = stringField(record, 'id');
  const state = record?.state;
  if (!id || typeof state !== 'string' || !EXPORT_STATES.has(state as AccountExportState)) {
    throw new AuthError('invalid');
  }
  const failureReason = record?.failureReason;
  return {
    id,
    state: state as AccountExportState,
    readyAt: stringField(record, 'readyAt') ?? null,
    expiresAt: stringField(record, 'expiresAt') ?? null,
    failureReason:
      failureReason === 'too_large' || failureReason === 'error' ? failureReason : null,
  };
}

/**
 * The download URL for a ready export. It is the service route, not a signed URL, so opening it
 * sends the cookie session and the service answers with a short-lived redirect. A forwarded
 * link therefore downloads nothing for anyone but the account that owns the export.
 */
export function exportDownloadUrl(exportId: string): string {
  return `${getServiceBaseUrl()}/v1/account/export/${encodeURIComponent(exportId)}/download`;
}

export function createAuthClient(options: {
  baseUrl: string;
  fetchImpl?: typeof fetch;
}): AuthClient {
  const baseUrl = options.baseUrl.replace(/\/+$/, '');
  const fetchImpl: typeof fetch =
    options.fetchImpl ?? ((input, init) => globalThis.fetch(input, init));

  function headers(captchaToken?: string | null, hasBody = true): Record<string, string> {
    const result: Record<string, string> = {};
    if (hasBody) result['Content-Type'] = 'application/json';
    if (captchaToken) result['x-captcha-response'] = captchaToken;
    return result;
  }

  async function request(
    path: string,
    init: { method?: 'GET' | 'POST' | 'PUT'; body?: unknown; captchaToken?: string | null } = {},
    context: ErrorContext = 'generic',
  ): Promise<unknown> {
    const hasBody = init.body !== undefined;
    let response: Response;
    try {
      response = await fetchImpl(`${baseUrl}${path}`, {
        method: init.method ?? 'GET',
        credentials: 'include',
        headers: headers(init.captchaToken, hasBody),
        body: hasBody ? JSON.stringify(init.body) : undefined,
      });
    } catch {
      throw new AuthError('offline');
    }

    if (!response.ok) throw await authErrorFromResponse(response, context);
    return readJson(response);
  }

  function accountFromResponse(body: unknown): AuthAccount {
    const record = asRecord(body);
    if (!record || typeof record.email !== 'string') throw new AuthError('invalid');

    return {
      email: record.email,
      name: typeof record.name === 'string' ? record.name : '',
      emailVerified: record.emailVerified === true,
      hasPassword: record.hasPassword === true,
      recentSignIn:
        typeof record.recentSignIn === 'boolean' ? record.recentSignIn : undefined,
      // Fail closed: a service answer without the field must still show the terms dialog.
      termsAccepted: record.termsAccepted === true,
      termsVersion: typeof record.termsVersion === 'string' ? record.termsVersion : '',
      marketingSubscribed: record.marketingSubscribed === true,
    };
  }

  return {
    async signUp(input) {
      await request(
        '/api/auth/sign-up/email',
        {
          method: 'POST',
          body: {
            email: input.email,
            password: input.password,
            name: input.name,
            ...(input.callbackURL ? { callbackURL: input.callbackURL } : {}),
            acceptTerms: input.acceptTerms,
            marketing: input.marketing,
          },
          captchaToken: input.captchaToken,
        },
        'password',
      );
    },

    async signIn(input) {
      await request(
        '/api/auth/sign-in/email',
        {
          method: 'POST',
          body: { email: input.email, password: input.password },
          captchaToken: input.captchaToken,
        },
        'sign-in',
      );
    },

    async sendMagicLink(input) {
      await request('/api/auth/sign-in/magic-link', {
        method: 'POST',
        body: {
          email: input.email,
          callbackURL: input.callbackURL,
          ...(input.errorCallbackURL ? { errorCallbackURL: input.errorCallbackURL } : {}),
        },
        captchaToken: input.captchaToken,
      });
    },

    async resendVerification(input) {
      await request('/api/auth/send-verification-email', {
        method: 'POST',
        body: { email: input.email, callbackURL: input.callbackURL },
      });
    },

    async changePassword(input) {
      await request(
        '/api/auth/change-password',
        {
          method: 'POST',
          body: {
            currentPassword: input.currentPassword,
            newPassword: input.newPassword,
            revokeOtherSessions: true,
          },
        },
        'password',
      );
    },

    async addPassword(input) {
      await request(
        '/v1/account/password',
        {
          method: 'POST',
          body: { newPassword: input.newPassword },
        },
        'password',
      );
    },

    async revokeOtherSessions() {
      await request('/api/auth/revoke-other-sessions', { method: 'POST' });
    },

    async updateName(name) {
      await request('/api/auth/update-user', { method: 'POST', body: { name } });
    },

    async getAccount() {
      return accountFromResponse(await request('/v1/account'));
    },

    async acceptTerms(version) {
      await request('/v1/account/terms', { method: 'POST', body: { version } });
    },

    async setMarketing(subscribed) {
      await request('/v1/account/marketing', { method: 'PUT', body: { subscribed } });
    },

    async requestExport() {
      // An empty JSON body: the service refuses a write without `application/json`, even when
      // there is nothing to send.
      const body = await request('/v1/account/export', { method: 'POST', body: {} });
      const created = accountExportFrom(body);
      if (created.state !== 'requested') throw new AuthError('invalid');
      return created;
    },

    async getExport() {
      const body = asRecord(await request('/v1/account/export'));
      const latest = body?.export;
      if (latest === null || latest === undefined) return null;
      return accountExportFrom(latest);
    },

    async deleteAccount(confirmEmail) {
      const body = await request('/v1/account/delete', {
        method: 'POST',
        body: { confirmEmail },
      });
      const record = asRecord(body);
      const status = record?.status;
      if (status !== 'locked' && status !== 'already_pending') throw new AuthError('invalid');
      return { status, purgeAt: stringField(record, 'purgeAt') ?? null };
    },

    async restoreAccount(token) {
      await request('/v1/account/restore', { method: 'POST', body: { token } });
    },
  };
}

let client: AuthClient | null = null;

const realAuthClient = (): AuthClient => createAuthClient({ baseUrl: getServiceBaseUrl() });

/** The client every screen asks unless a test has injected a fake. */
export function getAuthClient(): AuthClient {
  if (!client) client = realAuthClient();
  return client;
}

/** Replace the auth client (tests); `null` restores the real service client. */
export function setAuthClient(next: AuthClient | null): void {
  client = next;
}
