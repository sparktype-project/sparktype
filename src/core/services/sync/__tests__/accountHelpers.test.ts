import type { BillingState, BillingSummary } from '../accountTypes';
import {
  billingBanner,
  canCreateCloudSite,
  cloudSiteCount,
} from '../accountStore';
import type {
  AccountSnapshot,
  AccountStatus,
  CanCreateCloudSiteResult,
} from '../accountStore';
import type { RemoteSite } from '../serviceClient';

const limits = (maxSites: number) => ({
  maxSites,
  maxStorageBytes: 5_368_709_120,
  maxCustomDomains: 3,
});

function billing(overrides: Partial<BillingSummary> = {}): BillingSummary {
  return {
    enforced: true,
    state: 'active',
    via: 'subscription',
    plan: 'cloud',
    limits: limits(10),
    graceUntil: null,
    currentPeriodEnd: null,
    canceledAt: null,
    usage: { storageBytes: 0, siteCount: 0 },
    ...overrides,
  };
}

function remoteSites(count: number): RemoteSite[] {
  return Array.from({ length: count }, (_, index) => ({
    id: `site-${index + 1}`,
    name: `Site ${index + 1}`,
    slug: 'site',
    currentRevision: 1,
    liveRevision: 1,
    online: false,
    onlineAt: null,
    url: 'https://site.sparktype.site',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    role: 'owner',
  }));
}

function account(overrides: Partial<AccountSnapshot> = {}): AccountSnapshot {
  return {
    status: 'signed-in',
    billing: billing(),
    remoteSites: [],
    ...overrides,
  };
}

const BILLING_STATES: BillingState[] = ['none', 'active', 'past_due', 'suspended', 'canceled'];

const WHEN_ENFORCED: Record<BillingState, CanCreateCloudSiteResult> = {
  none: { ok: false, reason: 'payment-needed' },
  active: { ok: true },
  past_due: { ok: true },
  suspended: { ok: false, reason: 'suspended' },
  canceled: { ok: false, reason: 'suspended' },
};

describe('canCreateCloudSite', () => {
  it.each(
    BILLING_STATES.map((state) => ({ enforced: true, state, expected: WHEN_ENFORCED[state] })),
  )('enforced=$enforced state=$state', ({ enforced, state, expected }) => {
    const result = canCreateCloudSite(account({ billing: billing({ enforced, state }) }));

    expect(result).toEqual(expected);
  });

  it.each(BILLING_STATES.map((state) => ({ enforced: false, state })))(
    'billing state is ignored when not enforced (state=$state)',
    ({ enforced, state }) => {
      const result = canCreateCloudSite(account({ billing: billing({ enforced, state }) }));

      expect(result).toEqual({ ok: true });
    },
  );

  it.each(['unknown', 'signed-out', 'unreachable'] as AccountStatus[])(
    'status %s cannot create a cloud site',
    (status) => {
      const result = canCreateCloudSite(
        account({ status, billing: billing({ state: 'active' }) }),
      );

      expect(result).toEqual({ ok: false, reason: 'signed-out' });
    },
  );

  test('a signed-out account can create when billing is absent', () => {
    expect(canCreateCloudSite(account({ status: 'signed-out', billing: null }))).toEqual({
      ok: false,
      reason: 'signed-out',
    });
  });

  it.each([
    { sites: 9, expected: { ok: true } },
    { sites: 10, expected: { ok: false, reason: 'site-limit' } },
    { sites: 11, expected: { ok: false, reason: 'site-limit' } },
  ])('maxSites 10 with $sites sites', ({ sites, expected }) => {
    const result = canCreateCloudSite(
      account({ billing: billing({ limits: limits(10) }), remoteSites: remoteSites(sites) }),
    );

    expect(result).toEqual(expected);
  });

  test('the site limit still applies when billing is not enforced', () => {
    const result = canCreateCloudSite(
      account({
        billing: billing({ enforced: false, limits: limits(10) }),
        remoteSites: remoteSites(10),
      }),
    );

    expect(result).toEqual({ ok: false, reason: 'site-limit' });
  });

  test('a suspended account reads as suspended before the site limit', () => {
    const result = canCreateCloudSite(
      account({
        billing: billing({ state: 'suspended', limits: limits(10) }),
        remoteSites: remoteSites(11),
      }),
    );

    expect(result).toEqual({ ok: false, reason: 'suspended' });
  });

  test('an unknown site count does not hit the limit', () => {
    const result = canCreateCloudSite(
      account({ billing: billing({ limits: limits(10) }), remoteSites: null }),
    );

    expect(result).toEqual({ ok: true });
  });

  test('a limit that is not a number is not applied', () => {
    const result = canCreateCloudSite(
      account({
        billing: billing({ limits: {} as BillingSummary['limits'] }),
        remoteSites: remoteSites(11),
      }),
    );

    expect(result).toEqual({ ok: true });
  });
});

describe('billingBanner', () => {
  it.each([
    { state: 'none' as BillingState, expected: null },
    { state: 'active' as BillingState, expected: null },
    {
      state: 'past_due' as BillingState,
      expected: { kind: 'past-due', graceUntil: '2026-01-15T00:00:00.000Z' },
    },
    { state: 'suspended' as BillingState, expected: { kind: 'suspended' } },
    { state: 'canceled' as BillingState, expected: { kind: 'suspended' } },
  ])('enforced state=$state', ({ state, expected }) => {
    const result = billingBanner(
      account({ billing: billing({ state, graceUntil: '2026-01-15T00:00:00.000Z' }) }),
    );

    expect(result).toEqual(expected);
  });

  it.each(BILLING_STATES)('state %s shows no banner when billing is not enforced', (state) => {
    const result = billingBanner(
      account({ billing: billing({ enforced: false, state, graceUntil: '2026-01-15T00:00:00.000Z' }) }),
    );

    expect(result).toBeNull();
  });

  test('no billing summary means no banner', () => {
    expect(billingBanner(account({ billing: null }))).toBeNull();
  });
});

describe('cloudSiteCount', () => {
  test('0 before the list loads', () => {
    expect(cloudSiteCount(account({ remoteSites: null }))).toBe(0);
  });

  test('0 for an empty list', () => {
    expect(cloudSiteCount(account({ remoteSites: [] }))).toBe(0);
  });

  test('the number of cloud sites', () => {
    expect(cloudSiteCount(account({ remoteSites: remoteSites(3) }))).toBe(3);
  });
});
