/**
 * Account changes and the local cloud-site cache: the owner backfill, the switch-user purge and
 * the sign-out pre-check. IndexedDB is reset once for the file: resetting per test deadlocks
 * fake-indexeddb after a site has been deleted, so each test uses its own site ids and the
 * sync records are cleared between tests.
 */
import { resetIndexedDbForTests } from '@/test/support/storage';
import {
  clearMetadataStore,
  readMetadata,
  writeMetadata,
} from '@/core/services/storage/siteStorage.service';
import { setDevToken } from '@/features/sync/engineInstance';
import type { BillingSummary } from '../accountTypes';
import { initialAccountState, setAccountClientGetter, useAccountStore } from '../accountStore';
import type { RemoteSite } from '../serviceClient';
import { ServiceError } from '../serviceClient';
import { useServicesSyncStore } from '../servicesSyncStore';
import { servicesSyncState } from '../syncState';
import type { ServicesSyncState } from '../syncState';

vi.mock('@/features/sync/engineInstance', () => ({
  getServiceClient: vi.fn(() => {
    throw new Error('the real service client must not be used in these tests');
  }),
  setDevToken: vi.fn(async () => {}),
}));

const setDevTokenMock = vi.mocked(setDevToken);
const { toastErrorMock } = vi.hoisted(() => ({ toastErrorMock: vi.fn() }));

vi.mock('sonner', () => ({
  toast: { error: toastErrorMock, success: vi.fn(), warning: vi.fn(), info: vi.fn() },
}));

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

function remoteSite(id: string): RemoteSite {
  return {
    id,
    name: `Site ${id}`,
    slug: 'site',
    currentRevision: 1,
    liveRevision: 1,
    online: false,
    onlineAt: null,
    url: 'https://site.sparktype.site',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    role: 'owner',
  };
}

function createFakeClient() {
  return {
    me: vi.fn(async (): Promise<{ id: string; email: string }> => ({
      id: 'user-1',
      email: 'person@example.test',
    })),
    listSites: vi.fn(async (): Promise<RemoteSite[]> => [remoteSite('remote-a')]),
    getSite: vi.fn(async (id: string): Promise<RemoteSite> => remoteSite(id)),
    getBilling: vi.fn(async (): Promise<BillingSummary> => billing()),
    signOut: vi.fn(async (): Promise<void> => {}),
    getAccount: vi.fn(async () => ({
      email: 'person@example.test',
      name: 'Person',
      emailVerified: true,
      hasPassword: true,
      recentSignIn: true,
      termsAccepted: true,
      termsVersion: '2026-12-13',
      marketingSubscribed: false,
    })),
  };
}

function syncStateFor(siteId: string): ServicesSyncState {
  return {
    siteId,
    remoteSiteId: `remote-${siteId}`,
    lastSyncedRevision: 1,
    baseIndex: { 'manifest.json': { hash: 'aa', size: 1 } },
    lastBuiltHash: null,
    pending: false,
    status: 'synced',
    lastError: null,
    lastSyncedAt: 1,
  };
}

const offline = () => new ServiceError('offline');
const serverError = () => new ServiceError('server', 502);

describe('cloud cache and account changes', () => {
  beforeAll(async () => {
    await resetIndexedDbForTests();
  });

  beforeEach(async () => {
    await clearMetadataStore('servicesSyncState');
    useAccountStore.setState({ ...initialAccountState });
    useServicesSyncStore.setState({ statuses: {} });
    setAccountClientGetter(null);
    setDevTokenMock.mockClear();
    toastErrorMock.mockClear();
  });

  afterEach(() => {
    setAccountClientGetter(null);
  });

  async function addSite(siteId: string, over: Partial<ServicesSyncState> = {}) {
    await writeMetadata('siteManifests', siteId, { siteId, title: `Title ${siteId}` });
    await servicesSyncState.save({ ...syncStateFor(siteId), ...over });
  }

  test('a refresh keeps the signed-in account’s sites and purges another account’s', async () => {
    await addSite('mine', { ownerId: 'user-1' });
    await addSite('theirs', { ownerId: 'user-2' });
    await writeMetadata('siteManifests', 'local-only', { siteId: 'local-only', title: 'Local' });
    const client = createFakeClient();
    setAccountClientGetter(() => client);

    await useAccountStore.getState().refresh();

    expect(useAccountStore.getState().userId).toBe('user-1');
    await expect(servicesSyncState.listSiteIds()).resolves.toEqual(['mine']);
    await expect(readMetadata('siteManifests', 'theirs')).resolves.toBeNull();
    await expect(readMetadata('siteManifests', 'mine')).resolves.not.toBeNull();
    await expect(readMetadata('siteManifests', 'local-only')).resolves.not.toBeNull();
  });

  test('a refresh stamps an owner-less record the site list proves is the account’s', async () => {
    await addSite('legacy-in-list', { remoteSiteId: 'remote-a' });
    await addSite('legacy-not-in-list', { remoteSiteId: 'remote-zzz' });
    const client = createFakeClient();
    setAccountClientGetter(() => client);

    await useAccountStore.getState().refresh();

    await expect(servicesSyncState.get('legacy-in-list')).resolves.toMatchObject({
      ownerId: 'user-1',
    });
    await expect(servicesSyncState.get('legacy-not-in-list')).resolves.toBeNull();
    await expect(readMetadata('siteManifests', 'legacy-not-in-list')).resolves.toBeNull();
  });

  test('another account’s pending changes are discarded without a prompt', async () => {
    await addSite('theirs', { ownerId: 'user-2', pending: true });
    const client = createFakeClient();
    setAccountClientGetter(() => client);

    await useAccountStore.getState().refresh();

    await expect(servicesSyncState.listSiteIds()).resolves.toEqual([]);
  });

  test('a failed site list purges nothing', async () => {
    await addSite('theirs', { ownerId: 'user-2' });
    await addSite('legacy', { remoteSiteId: 'remote-zzz' });
    await addSite('shared', {
      ownerId: 'user-1',
      remoteSiteId: 'remote-zzz',
      role: 'editor',
      pending: true,
    });
    const client = createFakeClient();
    client.listSites.mockRejectedValueOnce(serverError());
    setAccountClientGetter(() => client);

    await useAccountStore.getState().refresh();

    expect(useAccountStore.getState().remoteStatus).toBe('error');
    await expect(servicesSyncState.listSiteIds()).resolves.toEqual(
      expect.arrayContaining(['theirs', 'legacy', 'shared']),
    );
    expect(toastErrorMock).not.toHaveBeenCalled();
  });

  test('an editor record missing from a successful list is purged, unsynced changes included, and named', async () => {
    await addSite('shared', {
      ownerId: 'user-1',
      remoteSiteId: 'remote-shared-gone',
      role: 'editor',
      pending: true,
      status: 'conflict',
    });
    const client = createFakeClient();
    client.getSite.mockRejectedValue(new ServiceError('not_found', 404));
    setAccountClientGetter(() => client);

    await useAccountStore.getState().refresh();

    await expect(servicesSyncState.listSiteIds()).resolves.toEqual([]);
    await expect(readMetadata('siteManifests', 'shared')).resolves.toBeNull();
    expect(toastErrorMock).toHaveBeenCalledWith(expect.stringContaining('Title shared'));
  });

  test('owner records missing from a successful list are kept, with or without a stored role', async () => {
    await addSite('owned-missing', {
      ownerId: 'user-1',
      remoteSiteId: 'remote-owned-gone',
      role: 'owner',
    });
    await addSite('no-role-missing', {
      ownerId: 'user-1',
      remoteSiteId: 'remote-legacy-gone',
    });
    const client = createFakeClient();
    setAccountClientGetter(() => client);

    await useAccountStore.getState().refresh();

    await expect(servicesSyncState.listSiteIds()).resolves.toEqual(
      expect.arrayContaining(['owned-missing', 'no-role-missing']),
    );
    await expect(readMetadata('siteManifests', 'owned-missing')).resolves.not.toBeNull();
    await expect(readMetadata('siteManifests', 'no-role-missing')).resolves.not.toBeNull();
    expect(toastErrorMock).not.toHaveBeenCalled();
  });

  test('a list fetched before a shared site was saved cannot purge that fresh editor record', async () => {
    const client = createFakeClient();
    let release: () => void = () => {};
    client.listSites.mockImplementationOnce(
      () =>
        new Promise<RemoteSite[]>((resolve) => {
          release = () => resolve([remoteSite('remote-a')]);
        }),
    );
    setAccountClientGetter(() => client);

    const refresh = useAccountStore.getState().refresh();
    await vi.waitFor(() => expect(client.listSites).toHaveBeenCalled());
    await addSite('shared-fresh', {
      ownerId: 'user-1',
      remoteSiteId: 'remote-new',
      role: 'editor',
      pending: true,
    });
    release();
    await refresh;

    await expect(servicesSyncState.get('shared-fresh')).resolves.toMatchObject({
      remoteSiteId: 'remote-new',
      role: 'editor',
      pending: true,
    });
    await expect(readMetadata('siteManifests', 'shared-fresh')).resolves.not.toBeNull();
    expect(toastErrorMock).not.toHaveBeenCalled();
  });

  test('two overlapping refreshes ignore the older list and the newer list wins', async () => {
    const client = createFakeClient();
    let releaseOld: () => void = () => {};
    client.listSites.mockImplementationOnce(
      () =>
        new Promise<RemoteSite[]>((resolve) => {
          releaseOld = () => resolve([remoteSite('remote-a')]);
        }),
    );
    client.listSites.mockResolvedValueOnce([remoteSite('remote-a'), remoteSite('remote-new')]);
    setAccountClientGetter(() => client);
    useAccountStore.setState({ status: 'signed-in', userId: 'user-1' });
    await addSite('shared-list', {
      ownerId: 'user-1',
      remoteSiteId: 'remote-new',
      role: 'editor',
    });

    const older = useAccountStore.getState().refreshRemoteSites();
    await vi.waitFor(() => expect(client.listSites).toHaveBeenCalledTimes(1));
    const newer = useAccountStore.getState().refreshRemoteSites();
    await newer;
    releaseOld();
    await older;

    expect(useAccountStore.getState().remoteSites?.map((site) => site.id)).toEqual([
      'remote-a',
      'remote-new',
    ]);
    await expect(servicesSyncState.get('shared-list')).resolves.not.toBeNull();
    expect(toastErrorMock).not.toHaveBeenCalled();
  });

  test('a refresh list older than a newer refreshRemoteSites list is ignored', async () => {
    const client = createFakeClient();
    let releaseOld: () => void = () => {};
    client.listSites
      .mockImplementationOnce(
        () =>
          new Promise<RemoteSite[]>((resolve) => {
            releaseOld = () => resolve([remoteSite('remote-a')]);
          }),
      )
      .mockResolvedValueOnce([remoteSite('remote-a'), remoteSite('remote-new')]);
    setAccountClientGetter(() => client);
    await addSite('shared-overlap', {
      ownerId: 'user-1',
      remoteSiteId: 'remote-new',
      role: 'editor',
    });

    const refresh = useAccountStore.getState().refresh();
    await vi.waitFor(() => expect(client.listSites).toHaveBeenCalledTimes(1));
    await useAccountStore.getState().refreshRemoteSites();
    releaseOld();
    await refresh;

    expect(useAccountStore.getState().remoteSites?.map((site) => site.id)).toEqual([
      'remote-a',
      'remote-new',
    ]);
    await expect(servicesSyncState.get('shared-overlap')).resolves.not.toBeNull();
    expect(toastErrorMock).not.toHaveBeenCalled();
  });

  test('a missing editor record is kept when getSite is offline or the server fails', async () => {
    await addSite('shared-offline', {
      ownerId: 'user-1',
      remoteSiteId: 'remote-shared-offline',
      role: 'editor',
      pending: true,
    });
    await addSite('shared-server', {
      ownerId: 'user-1',
      remoteSiteId: 'remote-shared-server',
      role: 'editor',
      pending: true,
    });
    const client = createFakeClient();
    client.getSite.mockImplementation(async (id: string) => {
      if (id === 'remote-shared-offline') throw offline();
      throw serverError();
    });
    setAccountClientGetter(() => client);

    await useAccountStore.getState().refresh();

    await expect(servicesSyncState.listSiteIds()).resolves.toEqual(
      expect.arrayContaining(['shared-offline', 'shared-server']),
    );
    await expect(readMetadata('siteManifests', 'shared-offline')).resolves.not.toBeNull();
    await expect(readMetadata('siteManifests', 'shared-server')).resolves.not.toBeNull();
    expect(toastErrorMock).not.toHaveBeenCalled();
  });

  test('a missing editor record is kept when getSite still finds the site', async () => {
    await addSite('shared-present', {
      ownerId: 'user-1',
      remoteSiteId: 'remote-shared-present',
      role: 'editor',
    });
    const client = createFakeClient();
    client.getSite.mockResolvedValueOnce(remoteSite('remote-shared-present'));
    setAccountClientGetter(() => client);

    await useAccountStore.getState().refresh();

    await expect(servicesSyncState.get('shared-present')).resolves.not.toBeNull();
    expect(toastErrorMock).not.toHaveBeenCalled();
  });

  test('a person who owns sites and edits one loses only the shared one', async () => {
    await addSite('owned-listed', { ownerId: 'user-1', remoteSiteId: 'remote-a', role: 'owner' });
    await addSite('owned-missing', {
      ownerId: 'user-1',
      remoteSiteId: 'remote-owned-gone',
      role: 'owner',
    });
    await addSite('shared-gone', {
      ownerId: 'user-1',
      remoteSiteId: 'remote-shared-gone',
      role: 'editor',
    });
    const client = createFakeClient();
    client.getSite.mockRejectedValue(new ServiceError('not_found', 404));
    setAccountClientGetter(() => client);

    await useAccountStore.getState().refresh();

    await expect(servicesSyncState.listSiteIds()).resolves.toEqual(
      expect.arrayContaining(['owned-listed', 'owned-missing']),
    );
    await expect(servicesSyncState.listSiteIds()).resolves.not.toContain('shared-gone');
    await expect(readMetadata('siteManifests', 'shared-gone')).resolves.toBeNull();
    await expect(readMetadata('siteManifests', 'owned-listed')).resolves.not.toBeNull();
    await expect(readMetadata('siteManifests', 'owned-missing')).resolves.not.toBeNull();
    expect(toastErrorMock).toHaveBeenCalledTimes(1);
    expect(toastErrorMock).toHaveBeenCalledWith(expect.stringContaining('Title shared-gone'));
  });

  test('a listed editor record is kept even with unsynced changes', async () => {
    await addSite('shared-listed', {
      ownerId: 'user-1',
      remoteSiteId: 'remote-a',
      role: 'editor',
      pending: true,
    });
    const client = createFakeClient();
    setAccountClientGetter(() => client);

    await useAccountStore.getState().refresh();

    await expect(servicesSyncState.get('shared-listed')).resolves.toMatchObject({
      role: 'editor',
      pending: true,
    });
    await expect(readMetadata('siteManifests', 'shared-listed')).resolves.not.toBeNull();
    expect(toastErrorMock).not.toHaveBeenCalled();
  });

  test('refreshRemoteSites also purges a missing editor record and names it', async () => {
    const client = createFakeClient();
    client.getSite.mockRejectedValue(new ServiceError('not_found', 404));
    setAccountClientGetter(() => client);
    await useAccountStore.getState().refresh();
    await addSite('shared', {
      ownerId: 'user-1',
      remoteSiteId: 'remote-shared-gone',
      role: 'editor',
    });

    await useAccountStore.getState().refreshRemoteSites();

    await expect(servicesSyncState.get('shared')).resolves.toBeNull();
    expect(toastErrorMock).toHaveBeenCalledWith(expect.stringContaining('Title shared'));
  });

  test('a refresh that a sign-out overtook writes nothing', async () => {
    await addSite('legacy', { remoteSiteId: 'remote-a' });
    const client = createFakeClient();
    let release: () => void = () => {};
    client.listSites.mockImplementationOnce(
      () =>
        new Promise<RemoteSite[]>((resolve) => {
          release = () => resolve([remoteSite('remote-a')]);
        }),
    );
    setAccountClientGetter(() => client);

    const refresh = useAccountStore.getState().refresh();
    await vi.waitFor(() => expect(client.listSites).toHaveBeenCalled());
    await useAccountStore.getState().signOut();
    release();
    await refresh;

    // The sign-out purged the site; the late refresh must not stamp it back into existence.
    await expect(servicesSyncState.listSiteIds()).resolves.toEqual([]);
    expect(useAccountStore.getState().status).toBe('signed-out');
    expect(useAccountStore.getState().userId).toBeNull();
  });

  test('signOut refuses while a site has unsynced changes, and signs nothing out', async () => {
    const client = createFakeClient();
    setAccountClientGetter(() => client);
    await useAccountStore.getState().refresh();
    await addSite('pending-site', { pending: true, ownerId: 'user-1' });
    await addSite('conflict-site', { status: 'conflict', ownerId: 'user-1' });
    await addSite('quiet-site', { ownerId: 'user-1' });

    const result = await useAccountStore.getState().signOut();

    expect(result).toMatchObject({ ok: false, reason: 'unsynced' });
    if (result.ok) throw new Error('expected a refusal');
    expect(result.sites.map((site) => site.siteId).sort()).toEqual([
      'conflict-site',
      'pending-site',
    ]);
    expect(result.sites[0].name).toMatch(/^Title /);
    expect(client.signOut).not.toHaveBeenCalled();
    expect(useAccountStore.getState().status).toBe('signed-in');
    await expect(servicesSyncState.listSiteIds()).resolves.toHaveLength(3);
  });

  test('a conflict shown only in the live status also blocks signOut', async () => {
    const client = createFakeClient();
    setAccountClientGetter(() => client);
    await useAccountStore.getState().refresh();
    await addSite('live-conflict', { ownerId: 'user-1' });
    useServicesSyncStore.getState().setStatus('live-conflict', { status: 'conflict' });

    await expect(useAccountStore.getState().signOut()).resolves.toMatchObject({ ok: false });
  });

  test('discardUnsynced skips the check and purges', async () => {
    await addSite('pending-site', { pending: true, ownerId: 'user-1' });
    const client = createFakeClient();
    setAccountClientGetter(() => client);
    await useAccountStore.getState().refresh();

    const result = await useAccountStore.getState().signOut({ discardUnsynced: true });

    expect(result).toEqual({ ok: true, purgeFailed: [] });
    await expect(readMetadata('siteManifests', 'pending-site')).resolves.toBeNull();
  });

  test('a deleted account clears every cloud site without a sign-out the service would refuse', async () => {
    await addSite('quiet-site', { ownerId: 'user-1' });
    await addSite('pending-site', { pending: true, ownerId: 'user-1' });
    const client = createFakeClient();
    setAccountClientGetter(() => client);
    await useAccountStore.getState().refresh();

    const result = await useAccountStore.getState().forgetDeletedAccount();

    expect(result).toEqual({ ok: true, purgeFailed: [] });
    // The sessions are already revoked, so no sign-out request is made.
    expect(client.signOut).not.toHaveBeenCalled();
    expect(useAccountStore.getState().status).toBe('signed-out');
    expect(useAccountStore.getState().email).toBeNull();
    await expect(servicesSyncState.listSiteIds()).resolves.toEqual([]);
    await expect(readMetadata('siteManifests', 'quiet-site')).resolves.toBeNull();
    await expect(readMetadata('siteManifests', 'pending-site')).resolves.toBeNull();
  });

  test('markSignedOut purges synced cloud sites and keeps ones with unsynced changes', async () => {
    await addSite('quiet-site', { ownerId: 'user-1' });
    await addSite('pending-site', { pending: true, ownerId: 'user-1' });
    await addSite('conflict-site', { status: 'conflict', ownerId: 'user-1' });
    await writeMetadata('siteManifests', 'local-only', { siteId: 'local-only', title: 'Local' });

    useAccountStore.getState().markSignedOut();

    await vi.waitFor(async () => {
      await expect(servicesSyncState.listSiteIds()).resolves.toEqual(
        expect.arrayContaining(['pending-site', 'conflict-site']),
      );
      await expect(servicesSyncState.listSiteIds()).resolves.not.toContain('quiet-site');
    });
    await expect(readMetadata('siteManifests', 'quiet-site')).resolves.toBeNull();
    await expect(readMetadata('siteManifests', 'pending-site')).resolves.not.toBeNull();
    await expect(readMetadata('siteManifests', 'local-only')).resolves.not.toBeNull();
  });

  test('an app start that finds no session purges synced cloud sites left behind', async () => {
    await addSite('left-behind', { ownerId: 'user-2' });
    await addSite('unsent', { ownerId: 'user-2', pending: true });
    const client = createFakeClient();
    client.me.mockRejectedValue(new ServiceError('unauthorized', 401));
    setAccountClientGetter(() => client);

    await useAccountStore.getState().refresh();

    expect(useAccountStore.getState().status).toBe('signed-out');
    await vi.waitFor(async () => {
      await expect(servicesSyncState.listSiteIds()).resolves.toEqual(['unsent']);
    });
    await expect(readMetadata('siteManifests', 'left-behind')).resolves.toBeNull();
  });

  test('a signOut the service does not confirm purges nothing', async () => {
    await addSite('quiet-site', { ownerId: 'user-1' });
    const client = createFakeClient();
    setAccountClientGetter(() => client);
    await useAccountStore.getState().refresh();
    client.signOut.mockRejectedValueOnce(offline());

    await expect(useAccountStore.getState().signOut()).rejects.toMatchObject({ code: 'offline' });

    await expect(readMetadata('siteManifests', 'quiet-site')).resolves.not.toBeNull();
    await expect(servicesSyncState.listSiteIds()).resolves.toEqual(['quiet-site']);
  });
});
