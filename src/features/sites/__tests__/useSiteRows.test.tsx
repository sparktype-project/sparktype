import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import type { BillingSummary, RemoteSite } from '@/core/services/sync/serviceClient';
import type { ServicesSyncState } from '@/core/services/sync/syncState';
import type { SyncStatus } from '@/core/services/sync/syncState';
import { useSiteRows } from '../useSiteRows';

const {
  appState,
  accountState,
  syncState,
  billingBannerMock,
  listSiteIdsMock,
  getSyncEntryMock,
} = vi.hoisted(() => ({
  appState: { sites: [] as Array<{ siteId: string; manifest: { siteId: string; title: string; structure?: unknown[]; collectionItems?: unknown[] } }> },
  accountState: {
    status: 'signed-in' as 'unknown' | 'signed-out' | 'signed-in' | 'unreachable',
    billing: null as BillingSummary | null,
    remoteSites: null as RemoteSite[] | null,
    remoteStatus: 'ready' as 'idle' | 'loading' | 'ready' | 'error',
    userId: null as string | null,
  },
  syncState: { statuses: {} as Record<string, { status: SyncStatus }> },
  billingBannerMock: vi.fn(),
  listSiteIdsMock: vi.fn(),
  getSyncEntryMock: vi.fn(),
}));

vi.mock('@/core/state/useAppStore', () => ({
  useAppStore: (selector: (state: typeof appState) => unknown) => selector(appState),
}));

vi.mock('@/core/services/sync/accountStore', () => ({
  useAccountStore: (selector: (state: typeof accountState) => unknown) => selector(accountState),
  billingBanner: billingBannerMock,
}));

vi.mock('@/core/services/sync/servicesSyncStore', () => ({
  useServicesSyncStore: (selector: (state: typeof syncState) => unknown) => selector(syncState),
}));

vi.mock('@/core/services/sync/syncState', () => ({
  isForeignOwner: (ownerId: string | undefined, userId: string | null) =>
    Boolean(ownerId && userId && ownerId !== userId),
  servicesSyncState: {
    listSiteIds: listSiteIdsMock,
    get: getSyncEntryMock,
  },
}));

function remoteSite(over: Partial<RemoteSite> = {}): RemoteSite {
  return {
    id: 'remote-1',
    name: 'Cloud site',
    slug: 'cloud-site',
    currentRevision: 2,
    liveRevision: 2,
    online: true,
    onlineAt: null,
    createdAt: '2026-12-01T10:00:00.000Z',
    updatedAt: '2026-12-11T10:00:00.000Z',
    url: 'https://cloud-site.sparktype.site',
    role: 'owner',
    ...over,
  };
}

function syncEntry(over: Partial<ServicesSyncState> = {}): ServicesSyncState {
  return {
    siteId: 'local-1',
    remoteSiteId: 'remote-1',
    lastSyncedRevision: 2,
    baseIndex: {},
    lastBuiltHash: null,
    lastPublicHash: null,
    lastBuiltIndex: null,
    pending: false,
    status: 'synced',
    lastError: null,
    lastSyncedAt: 1,
    ...over,
  };
}

describe('useSiteRows', () => {
  beforeEach(() => {
    appState.sites = [];
    accountState.status = 'signed-in';
    accountState.billing = null;
    accountState.remoteSites = null;
    accountState.remoteStatus = 'ready';
    accountState.userId = null;
    syncState.statuses = {};
    billingBannerMock.mockReset();
    billingBannerMock.mockReturnValue(null);
    listSiteIdsMock.mockReset();
    listSiteIdsMock.mockResolvedValue([]);
    getSyncEntryMock.mockReset();
    getSyncEntryMock.mockResolvedValue(null);
  });

  test('maps local sites and counts them', async () => {
    appState.sites = [{ siteId: 'local-1', manifest: { siteId: 'local-1', title: 'Garden log' } }];

    const { result } = renderHook(() => useSiteRows());

    await waitFor(() => expect(result.current.rows).toHaveLength(1));
    expect(result.current.rows[0]).toMatchObject({ kind: 'local', name: 'Garden log' });
    expect(result.current.counts).toEqual({ total: 1, cloud: 0, local: 1 });
    expect(result.current.accountStatus).toBe('signed-in');
    expect(result.current.remoteStatus).toBe('ready');
  });

  test('counts a local site\'s pages, including nested ones', async () => {
    appState.sites = [
      {
        siteId: 'local-1',
        manifest: {
          siteId: 'local-1',
          title: 'Garden log',
          structure: [{ children: [{ children: [] }, { children: [] }] }, { children: [] }],
        },
      },
    ];

    const { result } = renderHook(() => useSiteRows());

    await waitFor(() => expect(result.current.rows).toHaveLength(1));
    expect(result.current.rows[0].subline).toBe('4 pages');
  });

  test('counts collection items as pages', async () => {
    appState.sites = [
      { siteId: 'local-1', manifest: { siteId: 'local-1', title: 'Blog', structure: [{ children: [] }], collectionItems: [{}, {}, {}] } },
    ];
    const { result } = renderHook(() => useSiteRows());
    await waitFor(() => expect(result.current.rows).toHaveLength(1));
    expect(result.current.rows[0].subline).toBe('4 pages');
  });

  test("leaves out another signed-in account's cloud site, and keeps it while signed out", async () => {
    appState.sites = [
      { siteId: 'local-1', manifest: { siteId: 'local-1', title: 'Harbour Cafe' } },
      { siteId: 'local-2', manifest: { siteId: 'local-2', title: 'Garden log' } },
    ];
    listSiteIdsMock.mockResolvedValue(['local-1']);
    getSyncEntryMock.mockImplementation(async () => syncEntry({ ownerId: 'user-a' }));

    accountState.userId = 'user-b';
    const { result, rerender } = renderHook(() => useSiteRows());

    await waitFor(() => expect(result.current.rows.map((row) => row.name)).toEqual(['Garden log']));

    // Signed out: nobody is known to be different, so the owner's site is still listed.
    accountState.status = 'signed-out';
    accountState.userId = null;
    rerender();
    await waitFor(() => expect(result.current.rows).toHaveLength(2));
  });

  test('merges persistent sync state with the live status and the remote site', async () => {
    appState.sites = [{ siteId: 'local-1', manifest: { siteId: 'local-1', title: 'Harbour Cafe' } }];
    accountState.remoteSites = [remoteSite()];
    listSiteIdsMock.mockResolvedValue(['local-1']);
    getSyncEntryMock.mockImplementation(async () => syncEntry({ status: 'synced' }));

    const { result } = renderHook(() => useSiteRows());

    await waitFor(() => expect(result.current.rows).toHaveLength(1));
    expect(result.current.rows[0]).toMatchObject({
      kind: 'cloud',
      localSiteId: 'local-1',
      remoteSiteId: 'remote-1',
      name: 'Harbour Cafe',
      address: { label: 'cloud-site.sparktype.site' },
      status: { label: 'Live', tone: 'live' },
    });
    expect(result.current.counts).toEqual({ total: 1, cloud: 1, local: 0 });
  });

  test('passes a shared site’s role and owner name through to the row', async () => {
    appState.sites = [{ siteId: 'local-1', manifest: { siteId: 'local-1', title: 'Harbour Cafe' } }];
    accountState.remoteSites = [remoteSite({ role: 'editor', ownerName: 'Sam Taylor' })];
    listSiteIdsMock.mockResolvedValue(['local-1']);
    getSyncEntryMock.mockImplementation(async () => syncEntry({ role: 'editor' }));

    const { result } = renderHook(() => useSiteRows());

    await waitFor(() => expect(result.current.rows).toHaveLength(1));
    expect(result.current.rows[0]).toMatchObject({
      kind: 'cloud',
      role: 'editor',
      ownerName: 'Sam Taylor',
    });
    expect(result.current.rows[0].address).toBeUndefined();
  });

  test('the live status store feeds the sync chip, not the online status', async () => {
    appState.sites = [{ siteId: 'local-1', manifest: { siteId: 'local-1', title: 'Harbour Cafe' } }];
    accountState.remoteSites = [remoteSite()];
    listSiteIdsMock.mockResolvedValue(['local-1']);
    getSyncEntryMock.mockImplementation(async () => syncEntry({ status: 'synced' }));
    syncState.statuses = { 'local-1': { status: 'error' } };

    const { result } = renderHook(() => useSiteRows());

    await waitFor(() => expect(result.current.rows).toHaveLength(1));
    expect(result.current.rows[0].status).toEqual({ label: 'Live', tone: 'live' });
    expect(result.current.rows[0].sync).toEqual({ label: 'Not synced', tone: 'error' });
  });

  test('a remote site with no local copy becomes a cloud-remote-only row', async () => {
    accountState.remoteSites = [remoteSite({ id: 'remote-2', name: 'Away site' })];

    const { result } = renderHook(() => useSiteRows());

    expect(result.current.rows).toHaveLength(1);
    expect(result.current.rows[0]).toMatchObject({
      kind: 'cloud-remote-only',
      remoteSiteId: 'remote-2',
      name: 'Away site',
    });
    expect(result.current.counts.cloud).toBe(1);
  });

  test('passes the account snapshot to billingBanner and returns its result', async () => {
    const billing: BillingSummary = {
      enforced: true,
      state: 'past_due',
      via: 'subscription',
      plan: 'cloud',
      limits: { maxSites: 10, maxStorageBytes: 1, maxCustomDomains: 1 },
      graceUntil: '2026-12-14T00:00:00.000Z',
      currentPeriodEnd: null,
      canceledAt: null,
      usage: { storageBytes: 0, siteCount: 0 },
    };
    accountState.billing = billing;
    const banner = { kind: 'past-due' as const, graceUntil: billing.graceUntil };
    billingBannerMock.mockReturnValue(banner);

    const { result } = renderHook(() => useSiteRows());

    expect(billingBannerMock).toHaveBeenCalledWith(
      expect.objectContaining({ status: 'signed-in', billing, remoteSites: null }),
    );
    expect(result.current.billing).toBe(banner);
  });

  test('ignores stored sync entries for sites that are no longer local', async () => {
    listSiteIdsMock.mockResolvedValue(['deleted-site']);
    getSyncEntryMock.mockImplementation(async () =>
      syncEntry({ siteId: 'deleted-site', remoteSiteId: 'remote-9' }),
    );

    const { result } = renderHook(() => useSiteRows());

    await act(async () => {
      await Promise.resolve();
    });
    expect(result.current.rows).toEqual([]);
    expect(result.current.counts.total).toBe(0);
  });

  test('refreshes the persisted entries when a live status changes', async () => {
    appState.sites = [{ siteId: 'local-1', manifest: { siteId: 'local-1', title: 'Harbour Cafe' } }];
    accountState.remoteSites = [remoteSite()];
    listSiteIdsMock.mockResolvedValue(['local-1']);
    getSyncEntryMock.mockImplementation(async () => syncEntry({ status: 'synced' }));

    const { result, rerender } = renderHook(() => useSiteRows());
    await waitFor(() => expect(result.current.rows).toHaveLength(1));

    syncState.statuses = { 'local-1': { status: 'offline' } };
    rerender();

    await waitFor(() =>
      expect(result.current.rows[0].sync).toEqual({
        label: "Not synced, you're offline",
        tone: 'warning',
      }),
    );
  });
});
