import { describe, expect, test } from 'vitest';
import { restoreHashUrl } from '../restoreLink';

const base = { origin: 'https://app.sparktype.org', pathname: '/', search: '', hash: '' };

describe('restoreHashUrl', () => {
  test('moves a before-hash restore link into the hash route the router reads', () => {
    expect(
      restoreHashUrl({ ...base, pathname: '/restore', search: '?token=a%2Bb%2Fc' }),
    ).toBe('https://app.sparktype.org/#/restore?token=a%2Bb%2Fc');
  });

  test('keeps the token when the link carries other query parameters', () => {
    expect(
      restoreHashUrl({
        ...base,
        pathname: '/restore',
        search: '?utm_source=email&token=abc&utm_campaign=deletion',
      }),
    ).toBe('https://app.sparktype.org/#/restore?token=abc');
  });

  test('rewrites whatever hash a mail client added to the link', () => {
    for (const hash of ['#', '#/', '#/account', '#/sites/x']) {
      expect(restoreHashUrl({ ...base, pathname: '/restore', search: '?token=abc', hash })).toBe(
        'https://app.sparktype.org/#/restore?token=abc',
      );
    }
  });

  test('a tokenless /restore lands on the page so it can say the link is incomplete', () => {
    expect(restoreHashUrl({ ...base, pathname: '/restore' })).toBe(
      'https://app.sparktype.org/#/restore',
    );
    expect(restoreHashUrl({ ...base, pathname: '/restore', search: '?utm_source=email' })).toBe(
      'https://app.sparktype.org/#/restore',
    );
    expect(restoreHashUrl({ ...base, pathname: '/restore', hash: '#/account' })).toBe(
      'https://app.sparktype.org/#/restore',
    );
  });

  test('leaves a hash that is already the restore route alone', () => {
    expect(
      restoreHashUrl({
        ...base,
        pathname: '/restore',
        search: '?token=abc',
        hash: '#/restore?token=abc',
      }),
    ).toBeNull();
    expect(restoreHashUrl({ ...base, pathname: '/restore', hash: '#/restore' })).toBeNull();
  });

  test('leaves any other path alone', () => {
    expect(restoreHashUrl({ ...base, search: '?token=abc' })).toBeNull();
    expect(restoreHashUrl({ ...base, pathname: '/account', search: '?token=abc' })).toBeNull();
    expect(restoreHashUrl({ ...base, pathname: '/restores', search: '?token=abc' })).toBeNull();
  });

  test('accepts a trailing slash on the restore path', () => {
    expect(restoreHashUrl({ ...base, pathname: '/restore/', search: '?token=abc' })).toBe(
      'https://app.sparktype.org/#/restore?token=abc',
    );
  });
});
