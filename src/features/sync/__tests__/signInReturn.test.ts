import { describe, expect, test } from 'vitest';
import {
  buildSignInErrorCallbackUrl,
  parseSignInReturn,
  SIGN_IN_EXPIRED_PARAM,
  SIGN_IN_EXPIRED_VALUE,
} from '../signInReturn';

describe('parseSignInReturn', () => {
  test('finds the marker in the search string', () => {
    expect(parseSignInReturn({ search: '?sparktype_signin=expired', hash: '#/' })).toEqual({
      expired: true,
    });
  });

  test('finds the marker inside the hash route', () => {
    expect(parseSignInReturn({ search: '', hash: '#/?sparktype_signin=expired' })).toEqual({
      expired: true,
    });
  });

  test('finds the marker in a hash route with a path and other parameters', () => {
    expect(
      parseSignInReturn({ search: '', hash: '#/sites?tab=cloud&sparktype_signin=expired' }),
    ).toEqual({ expired: true });
  });

  test('finds the marker in the hash when better-auth also put its error in the search', () => {
    expect(
      parseSignInReturn({
        search: '?error=INVALID_TOKEN&error_description=Invalid+token',
        hash: '#/?sparktype_signin=expired',
      }),
    ).toEqual({ expired: true });
  });

  test("treats better-auth's INVALID_TOKEN error as an expired link", () => {
    expect(parseSignInReturn({ search: '?error=INVALID_TOKEN', hash: '#/' })).toEqual({
      expired: true,
    });
  });

  test('is false for an ordinary home URL', () => {
    expect(parseSignInReturn({ search: '', hash: '#/' })).toEqual({ expired: false });
    expect(parseSignInReturn({ search: '', hash: '' })).toEqual({ expired: false });
  });

  test('is false for other errors and other marker values', () => {
    expect(parseSignInReturn({ search: '?error=ACCESS_DENIED', hash: '#/' })).toEqual({
      expired: false,
    });
    expect(parseSignInReturn({ search: '', hash: '#/?sparktype_signin=other' })).toEqual({
      expired: false,
    });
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
    expect(parseSignInReturn({ search: errorUrl.search, hash: errorUrl.hash })).toEqual({
      expired: true,
    });
  });
});
