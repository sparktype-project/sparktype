import { createSiteFixture } from '@/test/support/siteFixtures';
import { resetIndexedDbForTests } from '@/test/support/storage';
import { clearMetadataStore } from '@/core/services/storage/siteStorage.service';
import { getManifestById, saveSite } from '@/core/services/localFileSystem.service';
import { useAppStore } from '@/core/state/useAppStore';
import { isForeignCloudSite, purgeCloudSites } from '../cloudCache';
import { useServicesSyncStore } from '../servicesSyncStore';
import {
  isForeignOwner,
  pendingRemoteDeletes,
  servicesSyncState,
  type ServicesSyncState,
} from '../syncState';

function record(siteId: string, over: Partial<ServicesSyncState> = {}): ServicesSyncState {
  return {
    siteId,
    remoteSiteId: `remote-${siteId}`,
    lastSyncedRevision: 1,
    baseIndex: {},
    lastBuiltHash: null,
    pending: false,
    status: 'synced',
    lastError: null,
    lastSyncedAt: 1,
    ...over,
  };
}

async function addSite(siteId: string, linked: Partial<ServicesSyncState> | null): Promise<void> {
  await saveSite(createSiteFixture('basicSite', { siteId, title: siteId }));
  if (linked) await servicesSyncState.save(record(siteId, linked));
}

describe('purgeCloudSites', () => {
  const realDelete = useAppStore.getState().deleteSiteAndState;

  beforeAll(async () => {
    await resetIndexedDbForTests();
  });

  beforeEach(async () => {
    await clearMetadataStore('servicesSyncState');
    useServicesSyncStore.setState({ statuses: {} });
    useAppStore.setState({ deleteSiteAndState: realDelete, activeSiteId: null });
  });

  afterAll(() => {
    useAppStore.setState({ deleteSiteAndState: realDelete });
  });

  test('removes only synced sites and keeps local-only sites untouched', async () => {
    await addSite('cloud-1', {});
    await addSite('cloud-2', {});
    await addSite('local-only', null);
    useServicesSyncStore.getState().setStatus('cloud-1', { status: 'synced' });

    const result = await purgeCloudSites();

    expect(result.purged.sort()).toEqual(['cloud-1', 'cloud-2']);
    expect(result.failed).toEqual([]);
    await expect(getManifestById('cloud-1')).resolves.toBeNull();
    await expect(getManifestById('cloud-2')).resolves.toBeNull();
    await expect(getManifestById('local-only')).resolves.not.toBeNull();
    await expect(servicesSyncState.listSiteIds()).resolves.toEqual([]);
    expect(useServicesSyncStore.getState().statuses['cloud-1']).toBeUndefined();
  });

  test('one failing site does not stop the rest, and it keeps its record for a retry', async () => {
    await addSite('cloud-1', {});
    await addSite('cloud-2', {});
    await addSite('cloud-3', {});
    const failure = new Error('storage is locked');
    useAppStore.setState({
      deleteSiteAndState: async (siteId: string) => {
        if (siteId === 'cloud-2') throw failure;
        await realDelete(siteId);
      },
    });

    const result = await purgeCloudSites();

    expect(result.purged.sort()).toEqual(['cloud-1', 'cloud-3']);
    expect(result.failed).toEqual([{ siteId: 'cloud-2', error: failure }]);
    await expect(getManifestById('cloud-2')).resolves.not.toBeNull();
    await expect(servicesSyncState.listSiteIds()).resolves.toEqual(['cloud-2']);
  });

  test('keep retains a site and its record', async () => {
    await addSite('mine', { ownerId: 'user-a' });
    await addSite('theirs', { ownerId: 'user-b' });

    const result = await purgeCloudSites({ keep: (entry) => entry.ownerId === 'user-a' });

    expect(result.purged).toEqual(['theirs']);
    await expect(getManifestById('mine')).resolves.not.toBeNull();
    await expect(servicesSyncState.listSiteIds()).resolves.toEqual(['mine']);
  });

  test('clears the queued remote deletes only when purging everything', async () => {
    await addSite('cloud-1', {});
    await pendingRemoteDeletes.add('orphan');

    await purgeCloudSites({ keep: () => true });
    await expect(pendingRemoteDeletes.list()).resolves.toEqual(['orphan']);

    await purgeCloudSites();
    await expect(pendingRemoteDeletes.list()).resolves.toEqual([]);
  });

  test('does not leave the open site pointing at a deleted site', async () => {
    await addSite('cloud-1', {});
    await addSite('local-only', null);
    useAppStore.setState({ activeSiteId: 'cloud-1' });

    await purgeCloudSites();
    expect(useAppStore.getState().activeSiteId).toBeNull();

    useAppStore.setState({ activeSiteId: 'local-only' });
    await purgeCloudSites();
    expect(useAppStore.getState().activeSiteId).toBe('local-only');
  });
});

describe('foreign owner checks', () => {
  beforeEach(async () => {
    await clearMetadataStore('servicesSyncState');
  });

  test('only a known, different signed-in user makes a site foreign', () => {
    expect(isForeignOwner('user-a', 'user-b')).toBe(true);
    expect(isForeignOwner('user-a', 'user-a')).toBe(false);
    expect(isForeignOwner('user-a', null)).toBe(false);
    expect(isForeignOwner(undefined, 'user-b')).toBe(false);
  });

  test('isForeignCloudSite reads the stored owner', async () => {
    await servicesSyncState.save(record('owned', { ownerId: 'user-a' }));
    await servicesSyncState.save(record('legacy'));

    await expect(isForeignCloudSite('owned', 'user-b')).resolves.toBe(true);
    await expect(isForeignCloudSite('owned', 'user-a')).resolves.toBe(false);
    await expect(isForeignCloudSite('owned', null)).resolves.toBe(false);
    await expect(isForeignCloudSite('legacy', 'user-b')).resolves.toBe(false);
    await expect(isForeignCloudSite('missing', 'user-b')).resolves.toBe(false);
  });
});
