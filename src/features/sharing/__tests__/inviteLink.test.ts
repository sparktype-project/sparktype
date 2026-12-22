import { describe, expect, test } from 'vitest';
import { inviteHashUrl } from '../inviteLink';

const base = {
  origin: 'https://app.sparktype.org',
  pathname: '/invite/invite-123',
  search: '',
  hash: '',
};

describe('inviteHashUrl', () => {
  test('moves a plain invitation link into the hash route', () => {
    expect(inviteHashUrl(base)).toBe('https://app.sparktype.org/#/invite/invite-123');
  });

  test('accepts a trailing slash', () => {
    expect(inviteHashUrl({ ...base, pathname: '/invite/invite-123/' })).toBe(
      'https://app.sparktype.org/#/invite/invite-123',
    );
  });

  test('drops a query the mail client added', () => {
    expect(inviteHashUrl({ ...base, search: '?utm_source=email' })).toBe(
      'https://app.sparktype.org/#/invite/invite-123',
    );
  });

  test('leaves an address that is already the invitation route alone', () => {
    expect(
      inviteHashUrl({ ...base, hash: '#/invite/invite-123' }),
    ).toBeNull();
    expect(
      inviteHashUrl({ ...base, hash: '#/invite/other-invite' }),
    ).toBeNull();
  });

  test('replaces an unrelated hash', () => {
    expect(inviteHashUrl({ ...base, hash: '#/account' })).toBe(
      'https://app.sparktype.org/#/invite/invite-123',
    );
  });

  test('is not an invitation link without an id', () => {
    expect(inviteHashUrl({ ...base, pathname: '/invite' })).toBeNull();
    expect(inviteHashUrl({ ...base, pathname: '/invite/' })).toBeNull();
  });

  test('ignores other paths', () => {
    expect(inviteHashUrl({ ...base, pathname: '/restore' })).toBeNull();
    expect(inviteHashUrl({ ...base, pathname: '/invites/invite-123' })).toBeNull();
    expect(inviteHashUrl({ ...base, pathname: '/invite/invite-123/extra' })).toBeNull();
  });
});
