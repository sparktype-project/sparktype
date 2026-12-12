import { describe, expect, test } from 'vitest';
import {
  buildAccountCallbackUrl,
  buildSignInErrorCallbackUrl,
  FORGOT_PASSWORD_PARAM,
  hasForgotPasswordMarker,
  parseSignInReturn,
  SIGN_IN_EXPIRED_PARAM,
  SIGN_IN_EXPIRED_VALUE,
} from '../signInReturn';

const magicLink = { expired: true, verificationExpired: false, forgotPassword: false };
const forgotLink = { expired: true, verificationExpired: false, forgotPassword: true };
const verificationLink = { expired: true, verificationExpired: true, forgotPassword: false };
const none = { expired: false, verificationExpired: false, forgotPassword: false };

describe('parseSignInReturn', () => {
  test('finds the magic-link marker in the search string', () => {
    expect(parseSignInReturn({ search: '?sparktype_signin=expired', hash: '#/' })).toEqual(
      magicLink,
    );
  });

  test('finds the marker inside the hash route', () => {
    expect(parseSignInReturn({ search: '', hash: '#/?sparktype_signin=expired' })).toEqual(
      magicLink,
    );
  });

  test('finds the marker in a hash route with a path and other parameters', () => {
    expect(
      parseSignInReturn({ search: '', hash: '#/sites?tab=cloud&sparktype_signin=expired' }),
    ).toEqual(magicLink);
  });

  test('keeps the forgot-password flag carried by the expired marker', () => {
    expect(
      parseSignInReturn({
        search: '',
        hash: '#/?sparktype_signin=expired&forgot=1',
      }),
    ).toEqual(forgotLink);
  });

  test('finds the marker when better-auth also put its error in the search', () => {
    expect(
      parseSignInReturn({
        search: '?error=INVALID_TOKEN&error_description=Invalid+token',
        hash: '#/?sparktype_signin=expired',
      }),
    ).toEqual(magicLink);
  });

  test("treats better-auth's INVALID_TOKEN error without the marker as a verification link", () => {
    expect(parseSignInReturn({ search: '?error=INVALID_TOKEN', hash: '#/' })).toEqual(
      verificationLink,
    );
  });

  test('recognises lowercase invalid_token and token_expired from the verify callback', () => {
    expect(parseSignInReturn({ search: '?error=invalid_token', hash: '#/' })).toEqual(
      verificationLink,
    );
    expect(parseSignInReturn({ search: '?error=token_expired', hash: '#/' })).toEqual(
      verificationLink,
    );
  });

  test('is false for an ordinary home URL', () => {
    expect(parseSignInReturn({ search: '', hash: '#/' })).toEqual(none);
    expect(parseSignInReturn({ search: '', hash: '' })).toEqual(none);
  });

  test('is false for other errors and other marker values', () => {
    expect(parseSignInReturn({ search: '?error=ACCESS_DENIED', hash: '#/' })).toEqual(none);
    expect(parseSignInReturn({ search: '', hash: '#/?sparktype_signin=other' })).toEqual(none);
  });
});

describe('buildSignInErrorCallbackUrl', () => {
  test('puts the marker in the home route inside the hash', () => {
    const url = new URL(buildSignInErrorCallbackUrl('https://editor.example'));

    expect(url.origin).toBe('https://editor.example');
    expect(url.search).toBe('');
    expect(url.hash).toBe(`#/?${SIGN_IN_EXPIRED_PARAM}=${SIGN_IN_EXPIRED_VALUE}`);
  });

  test('survives the error parameters better-auth appends to the search', () => {
    const errorUrl = new URL(buildSignInErrorCallbackUrl('https://editor.example'));
    errorUrl.searchParams.set('error', 'INVALID_TOKEN');

    // What the browser receives: /?error=INVALID_TOKEN#/?sparktype_signin=expired
    expect(errorUrl.search).toBe('?error=INVALID_TOKEN');
    expect(parseSignInReturn({ search: errorUrl.search, hash: errorUrl.hash })).toEqual(magicLink);
  });

  test('a failed forgot-password link keeps the forgot marker', () => {
    const errorUrl = new URL(
      buildSignInErrorCallbackUrl(buildAccountCallbackUrl('https://editor.example', { forgot: true })),
    );

    expect(errorUrl.hash).toBe(
      `#/?${SIGN_IN_EXPIRED_PARAM}=${SIGN_IN_EXPIRED_VALUE}&forgot=1`,
    );
    expect(parseSignInReturn({ search: '', hash: errorUrl.hash })).toEqual(forgotLink);
  });

  test('an ordinary failed link does not gain the forgot marker', () => {
    const errorUrl = new URL(buildSignInErrorCallbackUrl('https://editor.example'));

    expect(errorUrl.hash).not.toContain('forgot');
  });
});

describe('buildAccountCallbackUrl', () => {
  test('builds the hash-route account URL', () => {
    expect(buildAccountCallbackUrl('https://editor.example')).toBe(
      'https://editor.example/#/account',
    );
  });

  test('adds the forgot-password marker inside the hash route', () => {
    expect(buildAccountCallbackUrl('https://editor.example', { forgot: true })).toBe(
      `https://editor.example/#/account?${FORGOT_PASSWORD_PARAM}=1`,
    );
  });
});

describe('hasForgotPasswordMarker', () => {
  test('reads the marker from inside the hash route', () => {
    expect(hasForgotPasswordMarker({ hash: '#/account?forgot=1' })).toBe(true);
    expect(hasForgotPasswordMarker({ hash: '#/account?tab=security&forgot=1' })).toBe(true);
  });

  test('is false for the ordinary account route and other values', () => {
    expect(hasForgotPasswordMarker({ hash: '#/account' })).toBe(false);
    expect(hasForgotPasswordMarker({ hash: '#/account?forgot=0' })).toBe(false);
    expect(hasForgotPasswordMarker({ hash: '' })).toBe(false);
  });
});
