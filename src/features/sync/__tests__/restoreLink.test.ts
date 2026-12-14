import { describe, expect, test } from 'vitest';
import { restoreHashUrl } from '../restoreLink';

const base = { origin: 'https://app.sparktype.org', pathname: '/', search: '', hash: '' };

describe('restoreHashUrl', () => {
  test('moves a before-hash restore link into the hash route the router reads', () => {
    expect(
      restoreHashUrl({
        ...base,
        pathname: '/restore',
        search: '?token=a%2Bb%2Fc',
      }),
    ).toBe('https://app.sparktype.org/#/restore?token=a%2Bb%2Fc');
  });

  test('leaves any other URL alone', () => {
    expect(restoreHashUrl({ ...base, search: '?token=abc' })).toBeNull();
    expect(restoreHashUrl({ ...base, pathname: '/account', search: '?token=abc' })).toBeNull();
    expect(restoreHashUrl({ ...base, pathname: '/restore' })).toBeNull();
    expect(restoreHashUrl({ ...base, pathname: '/restore', search: '?token=' })).toBeNull();
  });

  test('does not touch a URL that already has a hash route', () => {
    expect(
      restoreHashUrl({
        ...base,
        pathname: '/restore',
        search: '?token=abc',
        hash: '#/restore?token=abc',
      }),
    ).toBeNull();
  });

  test('accepts a trailing slash on the restore path', () => {
    expect(restoreHashUrl({ ...base, pathname: '/restore/', search: '?token=abc' })).toBe(
      'https://app.sparktype.org/#/restore?token=abc',
    );
  });
});
