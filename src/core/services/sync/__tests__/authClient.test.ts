import { describe, expect, test, vi } from 'vitest';
import {
  AuthError,
  BREACHED_PASSWORD_MESSAGE,
  CAPTCHA_FAILED_MESSAGE,
  TOO_MANY_ATTEMPTS_MESSAGE,
  WEAK_PASSWORD_MESSAGE,
  createAuthClient,
  exportDownloadUrl,
} from '../authClient';

function jsonResponse(body: unknown, status = 200, headers: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...headers },
  });
}

function makeClient(response: Response | (() => Response) = () => jsonResponse({})) {
  const fetchImpl = vi.fn(async () =>
    typeof response === 'function' ? response() : response,
  ) as unknown as typeof fetch;
  return {
    client: createAuthClient({ baseUrl: 'http://service.test/', fetchImpl }),
    fetchImpl: vi.mocked(fetchImpl),
  };
}

function lastCall(fetchImpl: ReturnType<typeof makeClient>['fetchImpl']) {
  const call = fetchImpl.mock.calls[fetchImpl.mock.calls.length - 1] as unknown as [
    string,
    RequestInit,
  ];
  return { url: call[0], init: call[1], headers: new Headers(call[1].headers) };
}

async function expectAuthError(promise: Promise<unknown>, kind: string) {
  await expect(promise).rejects.toBeInstanceOf(AuthError);
  await promise.catch((error: AuthError) => {
    expect(error.kind).toBe(kind);
    return error;
  });
}

describe('createAuthClient', () => {
  test('signs in with the email, password and Turnstile token', async () => {
    const { client, fetchImpl } = makeClient();

    await client.signIn({ email: 'a@b.test', password: 'longenough', captchaToken: 'turnstile-1' });

    const { url, init, headers } = lastCall(fetchImpl);
    expect(url).toBe('http://service.test/api/auth/sign-in/email');
    expect(init.method).toBe('POST');
    expect(init.credentials).toBe('include');
    expect(headers.get('Content-Type')).toBe('application/json');
    expect(headers.get('x-captcha-response')).toBe('turnstile-1');
    expect(JSON.parse(String(init.body))).toEqual({
      email: 'a@b.test',
      password: 'longenough',
    });
  });

  test('signs up with a display name and the Turnstile token', async () => {
    const { client, fetchImpl } = makeClient();

    await client.signUp({
      email: 'a@b.test',
      password: 'longenough',
      name: 'alex',
      callbackURL: 'https://app.test',
      captchaToken: 'turnstile-2',
      acceptTerms: true,
      marketing: false,
    });

    const { url, init, headers } = lastCall(fetchImpl);
    expect(url).toBe('http://service.test/api/auth/sign-up/email');
    expect(headers.get('x-captcha-response')).toBe('turnstile-2');
    expect(JSON.parse(String(init.body))).toEqual({
      email: 'a@b.test',
      password: 'longenough',
      name: 'alex',
      callbackURL: 'https://app.test',
      acceptTerms: true,
      marketing: false,
    });
  });

  test('sends the magic link with both callback URLs and the token', async () => {
    const { client, fetchImpl } = makeClient();

    await client.sendMagicLink({
      email: 'a@b.test',
      callbackURL: 'https://editor.test',
      errorCallbackURL: 'https://editor.test/#/?sparktype_signin=expired',
      captchaToken: 'turnstile-3',
    });

    const { url, init, headers } = lastCall(fetchImpl);
    expect(url).toBe('http://service.test/api/auth/sign-in/magic-link');
    expect(headers.get('x-captcha-response')).toBe('turnstile-3');
    expect(JSON.parse(String(init.body))).toEqual({
      email: 'a@b.test',
      callbackURL: 'https://editor.test',
      errorCallbackURL: 'https://editor.test/#/?sparktype_signin=expired',
    });
  });

  test('resends verification without a Turnstile token', async () => {
    const { client, fetchImpl } = makeClient();

    await client.resendVerification({ email: 'a@b.test', callbackURL: 'https://editor.test' });

    const { url, init, headers } = lastCall(fetchImpl);
    expect(url).toBe('http://service.test/api/auth/send-verification-email');
    expect(headers.get('x-captcha-response')).toBeNull();
    expect(JSON.parse(String(init.body))).toEqual({
      email: 'a@b.test',
      callbackURL: 'https://editor.test',
    });
  });

  test('changes a password and revokes other sessions', async () => {
    const { client, fetchImpl } = makeClient();

    await client.changePassword({ currentPassword: 'old-password', newPassword: 'new-password' });

    const { url, init } = lastCall(fetchImpl);
    expect(url).toBe('http://service.test/api/auth/change-password');
    expect(JSON.parse(String(init.body))).toEqual({
      currentPassword: 'old-password',
      newPassword: 'new-password',
      revokeOtherSessions: true,
    });
  });

  test('adds a password through the service route', async () => {
    const { client, fetchImpl } = makeClient();

    await client.addPassword({ newPassword: 'new-password' });

    const { url, init } = lastCall(fetchImpl);
    expect(url).toBe('http://service.test/v1/account/password');
    expect(JSON.parse(String(init.body))).toEqual({ newPassword: 'new-password' });
  });

  test('revokes other sessions and updates the display name', async () => {
    const { client, fetchImpl } = makeClient();

    await client.revokeOtherSessions();
    expect(lastCall(fetchImpl).url).toBe('http://service.test/api/auth/revoke-other-sessions');
    expect(lastCall(fetchImpl).init.method).toBe('POST');

    await client.updateName('Alex');
    const { url, init } = lastCall(fetchImpl);
    expect(url).toBe('http://service.test/api/auth/update-user');
    expect(JSON.parse(String(init.body))).toEqual({ name: 'Alex' });
  });

  test('reads the account summary', async () => {
    const { client, fetchImpl } = makeClient(() =>
      jsonResponse({
        email: 'a@b.test',
        name: 'Alex',
        emailVerified: true,
        hasPassword: false,
        recentSignIn: true,
        termsAccepted: true,
        termsVersion: '2026-12-13',
        marketingSubscribed: true,
      }),
    );

    await expect(client.getAccount()).resolves.toEqual({
      email: 'a@b.test',
      name: 'Alex',
      emailVerified: true,
      hasPassword: false,
      recentSignIn: true,
      termsAccepted: true,
      termsVersion: '2026-12-13',
      marketingSubscribed: true,
    });

    const { url, init } = lastCall(fetchImpl);
    expect(url).toBe('http://service.test/v1/account');
    expect(init.method ?? 'GET').toBe('GET');
    expect(init.credentials).toBe('include');
  });

  test('leaves recentSignIn undefined when the service omits it, and fails closed on terms', async () => {
    const { client } = makeClient(() =>
      jsonResponse({
        email: 'a@b.test',
        name: 'Alex',
        emailVerified: true,
        hasPassword: true,
      }),
    );

    await expect(client.getAccount()).resolves.toEqual({
      email: 'a@b.test',
      name: 'Alex',
      emailVerified: true,
      hasPassword: true,
      recentSignIn: undefined,
      termsAccepted: false,
      termsVersion: '',
      marketingSubscribed: false,
    });
  });

  test('rejects a malformed account answer', async () => {
    const { client } = makeClient(() => jsonResponse({ name: 'Alex' }));
    await expectAuthError(client.getAccount(), 'invalid');
  });

  test('records terms acceptance and the marketing choice', async () => {
    const { client, fetchImpl } = makeClient();

    await client.acceptTerms('2026-12-13');
    let { url, init } = lastCall(fetchImpl);
    expect(url).toBe('http://service.test/v1/account/terms');
    expect(init.method).toBe('POST');
    expect(JSON.parse(String(init.body))).toEqual({ version: '2026-12-13' });

    await client.setMarketing(true);
    ({ url, init } = lastCall(fetchImpl));
    expect(url).toBe('http://service.test/v1/account/marketing');
    expect(init.method).toBe('PUT');
    expect(JSON.parse(String(init.body))).toEqual({ subscribed: true });
  });

  test('a TERMS_REQUIRED refusal is its own kind with the sign-up wording', async () => {
    const { client } = makeClient(() =>
      jsonResponse({ code: 'TERMS_REQUIRED', message: 'Accept the terms to create an account' }, 400),
    );

    const error = await client
      .signUp({
        email: 'a@b.test',
        password: 'longenough',
        name: 'alex',
        acceptTerms: false,
        marketing: false,
      })
      .catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(AuthError);
    expect(error).toMatchObject({
      kind: 'terms_required',
      message: 'Accept the terms to create an account',
    });
  });

  test('maps wrong credentials to one message', async () => {
    const { client } = makeClient(() => jsonResponse({ code: 'INVALID_EMAIL_OR_PASSWORD' }, 401));
    await expect(client.signIn({ email: 'a@b.test', password: 'wrong' })).rejects.toMatchObject({
      kind: 'invalid_credentials',
      message: 'Email or password is incorrect',
    });
  });

  test('maps a 429 to too many attempts with Retry-After', async () => {
    const { client } = makeClient(() =>
      jsonResponse({ error: 'too_many_attempts' }, 429, { 'Retry-After': '120' }),
    );

    await expect(client.signIn({ email: 'a@b.test', password: 'wrong' })).rejects.toMatchObject({
      kind: 'too_many_attempts',
      retryAfter: 120,
      message: TOO_MANY_ATTEMPTS_MESSAGE,
    });
    // The sign-in-link suggestion belongs to the sign-in screen, not the shared error.
    expect(TOO_MANY_ATTEMPTS_MESSAGE).toBe('Too many attempts. Try again in a few minutes');
  });

  test('maps an unverified sign-in to the verify kind', async () => {
    const { client } = makeClient(() => jsonResponse({ code: 'EMAIL_NOT_VERIFIED' }, 403));
    await expectAuthError(
      client.signIn({ email: 'a@b.test', password: 'longenough' }),
      'email_not_verified',
    );
  });

  test('maps a captcha rejection to the captcha kind in every captcha-protected context', async () => {
    const missing = makeClient(() =>
      jsonResponse({ code: 'MISSING_RESPONSE', message: 'Missing CAPTCHA response' }, 400),
    );
    await expect(
      missing.client.signIn({ email: 'a@b.test', password: 'longenough' }),
    ).rejects.toMatchObject({
      kind: 'captcha',
      message: CAPTCHA_FAILED_MESSAGE,
    });

    const rejected = makeClient(() =>
      jsonResponse({ code: 'VERIFICATION_FAILED', message: 'Captcha verification failed' }, 403),
    );
    await expect(
      rejected.client.signUp({ email: 'a@b.test', password: 'longenough', name: 'alex', acceptTerms: true, marketing: false }),
    ).rejects.toMatchObject({
      kind: 'captcha',
      message: CAPTCHA_FAILED_MESSAGE,
    });

    await expect(
      rejected.client.sendMagicLink({ email: 'a@b.test', callbackURL: 'https://editor.test' }),
    ).rejects.toMatchObject({
      kind: 'captcha',
      message: CAPTCHA_FAILED_MESSAGE,
    });
  });

  test('maps the captcha plugin service errors and a captcha-named unknown error', async () => {
    const serviceDown = makeClient(() =>
      jsonResponse({ code: 'SERVICE_UNAVAILABLE', message: 'CAPTCHA service unavailable' }, 403),
    );
    await expectAuthError(
      serviceDown.client.signIn({ email: 'a@b.test', password: 'longenough' }),
      'captcha',
    );

    const unknown = makeClient(() =>
      jsonResponse({ code: 'UNKNOWN_ERROR', message: 'Captcha verification failed' }, 400),
    );
    await expectAuthError(
      unknown.client.signUp({ email: 'a@b.test', password: 'longenough', name: 'alex', acceptTerms: true, marketing: false }),
      'captcha',
    );
  });

  test('maps an old session to reauth_required', async () => {
    const { client } = makeClient(() => jsonResponse({ error: 'reauth_required' }, 403));
    await expectAuthError(client.addPassword({ newPassword: 'new-password' }), 'reauth_required');
  });

  test('maps an existing password to password_exists', async () => {
    const { client } = makeClient(() => jsonResponse({ error: 'password_exists' }, 409));
    await expectAuthError(client.addPassword({ newPassword: 'new-password' }), 'password_exists');
  });

  test('shows the breach message verbatim, from either password route', async () => {
    const { client } = makeClient(() =>
      jsonResponse(
        {
          code: 'PASSWORD_COMPROMISED',
          message: 'That password has appeared in a data breach. Choose a different one.',
        },
        400,
      ),
    );

    await expect(client.signUp({ email: 'a@b.test', password: 'pwned', name: 'alex', acceptTerms: true, marketing: false })).rejects
      .toMatchObject({
        kind: 'password_breached',
        message: BREACHED_PASSWORD_MESSAGE,
      });

    await expect(
      client.changePassword({ currentPassword: 'old', newPassword: 'pwned' }),
    ).rejects.toMatchObject({
      kind: 'password_breached',
      message: BREACHED_PASSWORD_MESSAGE,
    });
  });

  test('maps a too-short password', async () => {
    const { client } = makeClient(() => jsonResponse({ code: 'PASSWORD_TOO_SHORT' }, 400));
    await expect(client.addPassword({ newPassword: 'short' })).rejects.toMatchObject({
      kind: 'password_too_short',
      message: WEAK_PASSWORD_MESSAGE,
    });
  });

  test('maps a network failure to offline and a 5xx to server', async () => {
    const offline = createAuthClient({
      baseUrl: 'http://service.test',
      fetchImpl: vi.fn(async () => {
        throw new TypeError('Failed to fetch');
      }) as unknown as typeof fetch,
    });
    await expectAuthError(offline.signIn({ email: 'a@b.test', password: 'x' }), 'offline');

    const { client } = makeClient(() => jsonResponse({}, 500));
    await expectAuthError(client.signIn({ email: 'a@b.test', password: 'x' }), 'server');
  });

  test('starts an export with an empty JSON body and reads its state', async () => {
    const { client, fetchImpl } = makeClient(() =>
      jsonResponse({ id: 'export-1', state: 'requested' }, 202),
    );

    await expect(client.requestExport()).resolves.toEqual({
      id: 'export-1',
      state: 'requested',
      readyAt: null,
      expiresAt: null,
      failureReason: null,
    });

    const { url, init } = lastCall(fetchImpl);
    expect(url).toBe('http://service.test/v1/account/export');
    expect(init.method).toBe('POST');
    expect(init.credentials).toBe('include');
    // The service refuses a write without `application/json`, even with nothing to send.
    expect(new Headers(init.headers).get('Content-Type')).toBe('application/json');
    expect(JSON.parse(String(init.body))).toEqual({});
  });

  test('reads the latest export, its failure reason and its absence', async () => {
    const ready = makeClient(() =>
      jsonResponse({
        export: {
          id: 'export-2',
          state: 'ready',
          readyAt: '2026-12-14T00:00:00.000Z',
          expiresAt: '2026-12-21T00:00:00.000Z',
          failureReason: null,
        },
      }),
    );
    await expect(ready.client.getExport()).resolves.toEqual({
      id: 'export-2',
      state: 'ready',
      readyAt: '2026-12-14T00:00:00.000Z',
      expiresAt: '2026-12-21T00:00:00.000Z',
      failureReason: null,
    });
    expect(lastCall(ready.fetchImpl).url).toBe('http://service.test/v1/account/export');

    const none = makeClient(() => jsonResponse({ export: null }));
    await expect(none.client.getExport()).resolves.toBeNull();

    const failed = makeClient(() =>
      jsonResponse({ export: { id: 'export-3', state: 'failed', failureReason: 'too_large' } }),
    );
    await expect(failed.client.getExport()).resolves.toMatchObject({
      state: 'failed',
      failureReason: 'too_large',
    });

    const malformed = makeClient(() => jsonResponse({ export: { id: 'export-4', state: 'lost' } }));
    await expectAuthError(malformed.client.getExport(), 'invalid');
  });

  test('deletes the account with the typed address and reads the purge date', async () => {
    const { client, fetchImpl } = makeClient(() =>
      jsonResponse({ status: 'locked', purgeAt: '2026-12-28T10:00:00.000Z' }),
    );

    await expect(client.deleteAccount(' alex@example.com ')).resolves.toEqual({
      status: 'locked',
      purgeAt: '2026-12-28T10:00:00.000Z',
    });

    const { url, init } = lastCall(fetchImpl);
    expect(url).toBe('http://service.test/v1/account/delete');
    expect(init.method).toBe('POST');
    expect(JSON.parse(String(init.body))).toEqual({ confirmEmail: ' alex@example.com ' });
  });

  test('posts the restore token to the public route', async () => {
    const { client, fetchImpl } = makeClient(() => jsonResponse({ status: 'restored' }));

    await expect(client.restoreAccount('token-1')).resolves.toBeUndefined();

    const { url, init } = lastCall(fetchImpl);
    expect(url).toBe('http://service.test/v1/account/restore');
    expect(init.method).toBe('POST');
    expect(init.credentials).toBe('include');
    expect(JSON.parse(String(init.body))).toEqual({ token: 'token-1' });
  });

  test('a pending-deletion refusal carries the purge date', async () => {
    const { client } = makeClient(() =>
      jsonResponse(
        {
          message: 'This account is scheduled for deletion',
          code: 'ACCOUNT_PENDING_DELETION',
          purgeAt: '2026-12-28T10:00:00.000Z',
        },
        403,
      ),
    );

    const error = await client
      .signIn({ email: 'a@b.test', password: 'right' })
      .catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(AuthError);
    expect(error).toMatchObject({
      kind: 'account_pending_deletion',
      purgeAt: '2026-12-28T10:00:00.000Z',
    });
  });

  test('maps the account deletion, export and restore refusals to their own kinds', async () => {
    const staff = makeClient(() => jsonResponse({ error: 'staff_cannot_delete' }, 403));
    await expectAuthError(staff.client.deleteAccount('a@b.test'), 'staff_cannot_delete');

    const active = makeClient(() => jsonResponse({ error: 'active_export' }, 409));
    await expectAuthError(active.client.requestExport(), 'active_export');

    const limited = makeClient(() =>
      jsonResponse({ error: 'rate_limited' }, 429, { 'Retry-After': '86400' }),
    );
    await expect(limited.client.requestExport()).rejects.toMatchObject({
      kind: 'rate_limited',
      retryAfter: 86400,
      // The account endpoints share this kind, so its message stays neutral; the export screen
      // adds when another export is possible.
      message: 'Too many attempts. Try again in a minute',
    });

    const gone = makeClient(() => jsonResponse({ error: 'restore_gone' }, 410));
    await expect(gone.client.restoreAccount('used')).rejects.toMatchObject({
      kind: 'restore_gone',
      message: 'This link has expired or was already used',
    });
  });

  test('keeps the service message for a non-password 422, such as a stale terms version', async () => {
    const stale = makeClient(() =>
      jsonResponse(
        { error: 'invalid', message: 'The current terms version is 2027-01-01.' },
        422,
      ),
    );
    await expect(stale.client.acceptTerms('2026-12-13')).rejects.toMatchObject({
      kind: 'invalid',
      message: 'The current terms version is 2027-01-01.',
    });

    const mismatch = makeClient(() =>
      jsonResponse({ error: 'confirm_email_mismatch', message: 'Type the address this account uses' }, 422),
    );
    await expect(mismatch.client.deleteAccount('someone@else.test')).rejects.toMatchObject({
      kind: 'invalid',
      message: 'Type the address this account uses',
    });

    // A password answer still uses the password-specific kinds rather than the raw message.
    const breach = makeClient(() =>
      jsonResponse({ code: 'PASSWORD_COMPROMISED', message: 'That password has appeared in a data breach.' }, 400),
    );
    await expect(breach.client.addPassword({ newPassword: 'pwned' })).rejects.toMatchObject({
      kind: 'password_breached',
    });
  });

  test('the download link is the service route, so the cookie session is sent', () => {
    expect(exportDownloadUrl('export-1')).toBe(
      'https://api.sparktype.org/v1/account/export/export-1/download',
    );
    expect(exportDownloadUrl('a/b')).toContain('/export/a%2Fb/download');
  });
});
