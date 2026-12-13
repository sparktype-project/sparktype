/**
 * One account's cloud sites must not show to the next account in the same browser.
 *
 * The account store, the sync engine, local storage (fake IndexedDB) and the fake service are
 * real. The builder is replaced by a small deterministic bundle, as in the engine tests.
 */
import { createSiteFixture } from '@/test/support/siteFixtures';
import { resetIndexedDbForTests } from '@/test/support/storage';
import { resetInMemoryBlobStore } from '@/test/support/blobStorageStub';
import type * as StorageModule from '@/core/services/storage/siteStorage.service';
import type { LocalSiteData } from '@/core/types';
import {
  getManifestById,
  getSiteContentFiles,
  saveSite,
} from '@/core/services/localFileSystem.service';
import { buildSiteRows } from '@/features/sites/siteRows';
import { useAppStore } from '@/core/state/useAppStore';
import {
  initialAccountState,
  setAccountClientGetter,
  useAccountStore,
} from '../accountStore';
import { useServicesSyncStore } from '../servicesSyncStore';
import { servicesSyncState } from '../syncState';
import { createSyncEngine, type SyncEngine } from '../syncEngine';
import { createFakeServiceClient, type FakeServiceClient } from './fakeServiceClient';

vi.mock('@/core/services/storage/siteStorage.service', async (importOriginal) => {
  const { stubBlobBackend } = await import('@/test/support/blobStorageStub');
  return stubBlobBackend(() => importOriginal<typeof StorageModule>());
});

vi.mock('@/features/sync/engineInstance', () => ({
  getServiceClient: vi.fn(() => {
    throw new Error('the real service client must not be used in these tests');
  }),
  setDevToken: vi.fn(async () => {}),
}));

vi.mock('@/core/services/siteBuilder.service', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/core/services/siteBuilder.service')>();
  const { createPublicSiteSnapshot } = await import('@/core/services/builder/publication');

  return {
    ...actual,
    buildSiteBundle: vi.fn(async (site: LocalSiteData): Promise<Record<string, string>> => {
      const publicSite = createPublicSiteSnapshot(site);
      const bundle: Record<string, string> = { '404.html': '<html><body>Not found</body></html>' };
      for (const file of publicSite.contentFiles ?? []) {
        bundle[`${file.slug}/index.html`] = `<html><body>${file.content ?? ''}</body></html>`;
      }
      bundle['_site/manifest.json'] = JSON.stringify(publicSite.manifest);
      return bundle;
    }),
  };
});

const USER_A = { id: 'user-a', email: 'a@example.test' };
const USER_B = { id: 'user-b', email: 'b@example.test' };

async function signInAs(fake: FakeServiceClient, user: { id: string; email: string }) {
  fake.user = user;
  await useAccountStore.getState().refresh({ force: true });
}

async function addLocalSite(siteId: string): Promise<LocalSiteData> {
  const site = createSiteFixture('basicSite', { siteId, title: `Site ${siteId}` });
  await saveSite(site);
  return site;
}

async function editFirstPage(siteId: string, body: string): Promise<void> {
  const manifest = await getManifestById(siteId);
  const files = await getSiteContentFiles(siteId);
  if (!manifest || files.length === 0) throw new Error('fixture site has no page');
  files[0] = { ...files[0], content: body };
  await saveSite({ siteId, manifest, contentFiles: files });
}

describe('cloud sites and account changes', () => {
  let fake: FakeServiceClient;
  let engine: SyncEngine;

  beforeAll(async () => {
    await resetIndexedDbForTests();
  });

  beforeEach(async () => {
    resetInMemoryBlobStore();
    useServicesSyncStore.setState({ statuses: {} });
    useAccountStore.setState({ ...initialAccountState });
    fake = createFakeServiceClient();
    engine = createSyncEngine({ client: fake });
    setAccountClientGetter(() => fake);
  });

  afterEach(async () => {
    setAccountClientGetter(null);
    for (const siteId of await servicesSyncState.listSiteIds()) {
      await servicesSyncState.clear(siteId);
    }
  });

  test('B never sees A’s cloud sites, and a local-only site survives everything', async () => {
    await signInAs(fake, USER_A);
    await addLocalSite('cloud-a');
    await addLocalSite('local-only');
    await engine.connect('cloud-a');

    // The record names the account that linked the site.
    await expect(servicesSyncState.get('cloud-a')).resolves.toMatchObject({ ownerId: 'user-a' });

    const signedOut = await useAccountStore.getState().signOut();
    expect(signedOut).toEqual({ ok: true, purgeFailed: [] });
    await expect(getManifestById('cloud-a')).resolves.toBeNull();
    await expect(servicesSyncState.listSiteIds()).resolves.toEqual([]);
    await expect(getManifestById('local-only')).resolves.not.toBeNull();

    await signInAs(fake, USER_B);
    expect(useAccountStore.getState().userId).toBe('user-b');
    await expect(getManifestById('cloud-a')).resolves.toBeNull();
    await expect(getManifestById('local-only')).resolves.not.toBeNull();

    const rows = buildSiteRows({
      localSites: (await Promise.all(['cloud-a', 'local-only'].map((id) => getManifestById(id))))
        .filter((manifest) => manifest !== null)
        .map((manifest) => ({ id: manifest.siteId, name: manifest.title })),
      syncStates: {},
      remoteSites: useAccountStore.getState().remoteSites,
      account: { status: 'signed-in', billingBanner: null },
      userId: 'user-b',
      now: new Date(),
    });
    expect(rows.map((row) => row.kind)).toEqual(['local']);
  });

  test('switching account without signing out (an expired session) purges the previous account', async () => {
    await signInAs(fake, USER_A);
    await addLocalSite('cloud-a');
    await addLocalSite('local-only');
    await engine.connect('cloud-a');

    // The session ended elsewhere and B signed in; no sign-out ran here.
    await signInAs(fake, USER_B);

    await expect(getManifestById('cloud-a')).resolves.toBeNull();
    await expect(servicesSyncState.listSiteIds()).resolves.toEqual([]);
    await expect(getManifestById('local-only')).resolves.not.toBeNull();
  });

  test('a pending change blocks sign-out, and Sync now lets it through', async () => {
    await signInAs(fake, USER_A);
    await addLocalSite('cloud-a');
    await engine.connect('cloud-a');

    await editFirstPage('cloud-a', 'changed while offline');
    const record = await servicesSyncState.get('cloud-a');
    if (!record) throw new Error('no sync record');
    await servicesSyncState.save({ ...record, pending: true });

    const blocked = await useAccountStore.getState().signOut();
    expect(blocked).toEqual({
      ok: false,
      reason: 'unsynced',
      sites: [{ siteId: 'cloud-a', name: 'Site cloud-a' }],
    });
    expect(fake.calls.signOut).toBe(0);
    expect(useAccountStore.getState().status).toBe('signed-in');
    await expect(getManifestById('cloud-a')).resolves.not.toBeNull();

    await engine.syncNow('cloud-a');
    await expect(servicesSyncState.get('cloud-a')).resolves.toMatchObject({ pending: false });

    await expect(useAccountStore.getState().signOut()).resolves.toMatchObject({ ok: true });
    expect(fake.calls.signOut).toBe(1);
    await expect(getManifestById('cloud-a')).resolves.toBeNull();
  });

  test('discarding unsynced changes signs out and purges', async () => {
    await signInAs(fake, USER_A);
    await addLocalSite('cloud-a');
    await engine.connect('cloud-a');
    const record = await servicesSyncState.get('cloud-a');
    if (!record) throw new Error('no sync record');
    await servicesSyncState.save({ ...record, pending: true });

    await expect(
      useAccountStore.getState().signOut({ discardUnsynced: true }),
    ).resolves.toMatchObject({ ok: true });
    await expect(getManifestById('cloud-a')).resolves.toBeNull();
  });

  test('the engine stamps the owner when a site is opened from the account', async () => {
    await signInAs(fake, USER_A);
    await addLocalSite('cloud-a');
    await engine.connect('cloud-a');
    const remoteSiteId = (await servicesSyncState.get('cloud-a'))?.remoteSiteId;
    if (!remoteSiteId) throw new Error('no remote site');

    // Another browser: the local copy is gone, the remote site is not.
    useAppStore.setState({ sites: [] });
    await servicesSyncState.clear('cloud-a');
    const { deleteSite } = await import('@/core/services/localFileSystem.service');
    await deleteSite('cloud-a');

    const opened = await engine.openRemote(remoteSiteId);
    await expect(servicesSyncState.get(opened.siteId)).resolves.toMatchObject({
      ownerId: 'user-a',
    });
  });
});
