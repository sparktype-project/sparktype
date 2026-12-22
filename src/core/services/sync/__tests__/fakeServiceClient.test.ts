import { describe, expect, test } from 'vitest';
import { ServiceError } from '../serviceClient';
import { createFakeServiceClient } from './fakeServiceClient';

describe('fakeServiceClient billing, slug and sign-out', () => {
  test('getBilling returns a copy of the configurable summary and counts the call', async () => {
    const fake = createFakeServiceClient();
    fake.billing = {
      ...fake.billing,
      enforced: true,
      state: 'active',
      via: 'subscription',
      usage: { storageBytes: 42, siteCount: 1 },
    };

    const summary = await fake.getBilling();
    summary.limits.maxSites = 999;
    summary.usage.siteCount = 99;

    expect(fake.calls.getBilling).toBe(1);
    expect(summary.state).toBe('active');
    expect(fake.billing.limits.maxSites).not.toBe(999);
    expect(fake.billing.usage.siteCount).toBe(1);
  });

  test('startCheckout and openPortal return their configured URLs and record the call', async () => {
    const fake = createFakeServiceClient();
    fake.checkoutUrl = 'https://checkout.test/session';
    fake.portalUrl = 'https://portal.test/session';

    await expect(fake.startCheckout({ returnTo: 'https://editor.test/#/sites' })).resolves.toEqual({
      url: 'https://checkout.test/session',
    });
    await expect(fake.openPortal()).resolves.toEqual({ url: 'https://portal.test/session' });

    expect(fake.calls.startCheckout).toBe(1);
    expect(fake.calls.openPortal).toBe(1);
    expect(fake.lastCheckoutReturnTo).toBe('https://editor.test/#/sites');
  });

  test('checkSlug reads the seeded map, then falls back to the callback, then to available', async () => {
    const fake = createFakeServiceClient();
    fake.slugAvailability.set('taken-slug', {
      available: false,
      reason: 'taken',
      suggestion: 'taken-slug-2',
    });

    await expect(fake.checkSlug('taken-slug')).resolves.toEqual({
      available: false,
      reason: 'taken',
      suggestion: 'taken-slug-2',
    });
    await expect(fake.checkSlug('unknown-slug')).resolves.toEqual({ available: true });

    fake.slugCallback = (slug) => ({ available: false, reason: slug === 'short' ? 'too_short' : 'reserved' });
    await expect(fake.checkSlug('short')).resolves.toEqual({ available: false, reason: 'too_short' });

    expect(fake.slugChecks).toEqual(['taken-slug', 'unknown-slug', 'short']);
    expect(fake.calls.checkSlug).toBe(3);
  });

  test('signOut records the call and marks the fake as signed out', async () => {
    const fake = createFakeServiceClient();

    await expect(fake.signOut()).resolves.toBeUndefined();

    expect(fake.calls.signOut).toBe(1);
    expect(fake.signedOut).toBe(true);
  });

  test('getAccount answers the summary, and the terms and marketing calls record it', async () => {
    const fake = createFakeServiceClient();
    fake.account.termsAccepted = false;

    await expect(fake.getAccount()).resolves.toMatchObject({
      email: 'person@example.test',
      termsAccepted: false,
      termsVersion: '2026-12-13',
      marketingSubscribed: false,
    });

    await fake.acceptTerms('2027-01-01');
    await fake.setMarketing(true);

    expect(fake.acceptedTermsVersions).toEqual(['2027-01-01']);
    expect(fake.marketingChanges).toEqual([true]);
    expect(fake.calls.getAccount).toBe(1);
    expect(fake.calls.acceptTerms).toBe(1);
    expect(fake.calls.setMarketing).toBe(1);
    await expect(fake.getAccount()).resolves.toMatchObject({
      termsAccepted: true,
      termsVersion: '2027-01-01',
      marketingSubscribed: true,
    });
  });

  test('createSite records the optional slug and still creates the site', async () => {
    const fake = createFakeServiceClient();

    const created = await fake.createSite('My site', 'my-site');

    expect(created.name).toBe('My site');
    expect(fake.siteCreations).toEqual([{ name: 'My site', slug: 'my-site' }]);
    expect(fake.calls.createSite).toBe(1);
    await expect(fake.getSite(created.id)).resolves.toMatchObject({ name: 'My site' });
  });

  test('an injected failure per new method runs after the call is counted', async () => {
    const fake = createFakeServiceClient();
    fake.failures.getBilling = () => {
      throw new ServiceError('unauthorized', 401);
    };
    fake.failures.checkSlug = () => {
      throw new ServiceError('offline');
    };
    fake.failures.startCheckout = () => {
      throw new ServiceError('payment_required', 402);
    };

    await expect(fake.getBilling()).rejects.toMatchObject({ code: 'unauthorized' });
    await expect(fake.checkSlug('my-site')).rejects.toMatchObject({ code: 'offline' });
    await expect(fake.startCheckout()).rejects.toMatchObject({ code: 'payment_required' });

    expect(fake.calls.getBilling).toBe(1);
    expect(fake.calls.checkSlug).toBe(1);
    expect(fake.calls.startCheckout).toBe(1);
  });
});

describe('fakeServiceClient export, deletion and restore', () => {
  test('requestExport starts an export and getExport follows its state', async () => {
    const fake = createFakeServiceClient();
    await expect(fake.getExport()).resolves.toBeNull();

    const started = await fake.requestExport();
    expect(started).toMatchObject({ state: 'requested', expiresAt: null });
    await expect(fake.getExport()).resolves.toEqual(started);

    fake.exportState = { ...started, state: 'ready', expiresAt: '2026-12-21T00:00:00.000Z' };
    await expect(fake.getExport()).resolves.toMatchObject({ state: 'ready' });

    expect(fake.calls.requestExport).toBe(1);
    expect(fake.calls.getExport).toBe(3);
  });

  test('deleteAccount needs the account address and revokes its sessions', async () => {
    const fake = createFakeServiceClient();

    await expect(fake.deleteAccount('someone@else.test')).rejects.toMatchObject({
      kind: 'invalid',
    });
    expect(fake.deleted).toBe(false);

    await expect(fake.deleteAccount(' Person@Example.test ')).resolves.toEqual({
      status: 'locked',
      purgeAt: '2026-12-28T00:00:00.000Z',
    });
    expect(fake.deleted).toBe(true);
    expect(fake.signedOut).toBe(true);
    expect(fake.deleteConfirmations).toEqual(['someone@else.test', ' Person@Example.test ']);
  });

  test('restoreAccount records the token and can answer like a used link', async () => {
    const fake = createFakeServiceClient();

    await expect(fake.restoreAccount('token-1')).resolves.toBeUndefined();
    fake.restoreGone = true;
    await expect(fake.restoreAccount('token-2')).rejects.toMatchObject({ kind: 'restore_gone' });

    expect(fake.restoreTokens).toEqual(['token-1', 'token-2']);
    expect(fake.calls.restoreAccount).toBe(2);
  });
});

describe('fakeServiceClient roles, members and invitations', () => {
  test('owned and shared sites list their role and owner name', async () => {
    const fake = createFakeServiceClient();
    const owned = fake.addSite('My site');
    const shared = fake.addSite('Shared site', { role: 'editor', ownerName: 'Sam Owner' });

    const listed = await fake.listSites();

    expect(listed.find((site) => site.id === owned.id)).toMatchObject({ role: 'owner' });
    expect(listed.find((site) => site.id === shared.id)).toMatchObject({
      role: 'editor',
      ownerName: 'Sam Owner',
    });
  });

  test('invitations can be listed, resent, accepted and declined', async () => {
    const fake = createFakeServiceClient();
    const site = fake.addSite('Team site');
    const invite = await fake.invite(site.id, 'person@example.test');

    expect(await fake.listMembers(site.id)).toMatchObject({
      editors: [],
      invites: [invite],
      limit: 3,
    });
    await expect(fake.resendInvite(site.id, invite.id)).resolves.toBeUndefined();
    await expect(fake.listInvites()).resolves.toEqual([
      expect.objectContaining({ id: invite.id, siteName: 'Team site' }),
    ]);

    await expect(fake.acceptInvite(invite.id)).resolves.toMatchObject({ id: site.id });
    expect((await fake.listMembers(site.id)).editors).toHaveLength(1);
    await expect(fake.leaveSite(site.id)).resolves.toBeUndefined();
    expect((await fake.listMembers(site.id)).editors).toEqual([]);

    const second = await fake.invite(site.id, 'person@example.test');
    await expect(fake.declineInvite(second.id)).resolves.toBeUndefined();
    await expect(fake.listInvites()).resolves.toEqual([]);
  });

  test('members can be removed', async () => {
    const fake = createFakeServiceClient();
    const shared = fake.addSite('Shared site', { role: 'editor', ownerName: 'Sam Owner' });
    const members = await fake.listMembers(shared.id);
    expect(members.editors).toHaveLength(1);

    await fake.removeMember(shared.id, members.editors[0].userId);

    expect((await fake.listMembers(shared.id)).editors).toEqual([]);
  });
});
