vi.mock('@/core/services/siteSecrets.service', () => ({
  deleteSiteSecretsFromDb: vi.fn(async () => undefined),
}));

vi.mock('@/core/services/images/imageRegistry.service', () => ({
  deleteImageRegistry: vi.fn(async () => undefined),
}));

vi.mock('@/core/services/assetStorage.service', () => ({
  deleteCustomAssetsForSite: vi.fn(async () => undefined),
}));

vi.mock('@/core/services/publishing/gitSync.service', () => ({
  gitSyncService: {
    clearSyncState: vi.fn(async () => undefined),
  },
}));

vi.mock('@/core/services/images/derivativeCache.service', () => ({
  clearSiteDerivativeCache: vi.fn(async () => undefined),
}));

vi.mock('@/core/services/publishing/history/publishHistory.service', () => ({
  clearPublishHistory: vi.fn(async () => undefined),
}));

vi.mock('@/core/services/backup/backupTracking.service', () => ({
  clearBackupRecord: vi.fn(async () => undefined),
}));

import { resetIndexedDbForTests } from '@/test/support/storage';
import { onSiteChange, type SiteChangeReason } from '../sync/changeBus';
import { servicesSyncState } from '../sync/syncState';
import {
  deleteContentFile,
  deleteImageAsset,
  deleteSite,
  getSiteContentFiles,
  moveContentFiles,
  saveAllImageAssetsForSite,
  saveContentFile,
  saveDataFile,
  saveImageAsset,
  saveManifest,
  saveSite,
} from '../localFileSystem.service';

type Received = [string, SiteChangeReason];

function subscribe(): { received: Received[]; unsubscribe: () => void } {
  const received: Received[] = [];
  const unsubscribe = onSiteChange((siteId, reason) => {
    received.push([siteId, reason]);
  });
  return { received, unsubscribe };
}

function imageBlob(content = 'image'): Blob {
  return new Blob([content], { type: 'image/png' });
}

describe('localFileSystem change events', () => {
  // One reset per file: repeated `deleteDatabase` calls in a single file can leave a blocked
  // deletion in fake-indexeddb and stall later writes. Distinct site ids keep tests isolated.
  let subscription: { received: Received[]; unsubscribe: () => void } | null = null;

  beforeAll(async () => {
    await resetIndexedDbForTests();
  });

  beforeEach(() => {
    subscription = subscribe();
  });

  afterEach(() => {
    subscription?.unsubscribe();
    subscription = null;
  });

  test('saveContentFile emits content after the file is stored', async () => {
    const readsStartedDuringEvent: Promise<unknown>[] = [];
    const unsubscribeExtra = onSiteChange(() => {
      readsStartedDuringEvent.push(getSiteContentFiles('content-site'));
    });

    await saveContentFile('content-site', 'content/a.md', '# A');

    unsubscribeExtra();
    expect(subscription!.received).toEqual([['content-site', 'content']]);
    expect(readsStartedDuringEvent).toHaveLength(1);
    await expect(readsStartedDuringEvent[0]).resolves.toMatchObject([{ path: 'content/a.md' }]);
  });

  test('deleteContentFile emits content', async () => {
    await saveContentFile('delete-content-site', 'content/a.md', '# A');
    subscription!.received.length = 0;

    await deleteContentFile('delete-content-site', 'content/a.md');

    expect(subscription!.received).toEqual([['delete-content-site', 'content']]);
  });

  test('moveContentFiles emits content', async () => {
    await saveContentFile('move-site', 'content/a.md', '# A');
    subscription!.received.length = 0;

    await moveContentFiles('move-site', [{ oldPath: 'content/a.md', newPath: 'content/b.md' }]);

    expect(subscription!.received).toEqual([['move-site', 'content']]);
  });

  test('saveManifest emits manifest', async () => {
    const manifest = { siteId: 'manifest-site', title: 'Site' } as Parameters<typeof saveManifest>[1];

    await saveManifest('manifest-site', manifest);

    expect(subscription!.received).toEqual([['manifest-site', 'manifest']]);
  });

  test('saveSite emits site', async () => {
    await saveSite({
      siteId: 'save-site',
      manifest: { siteId: 'save-site', title: 'Site' } as Parameters<typeof saveSite>[0]['manifest'],
      contentFiles: [],
    });

    expect(subscription!.received).toEqual([['save-site', 'site']]);
  });

  test('saveImageAsset emits image', async () => {
    await saveImageAsset('image-site', 'images/hero.png', imageBlob());

    expect(subscription!.received).toEqual([['image-site', 'image']]);
  });

  test('saveAllImageAssetsForSite emits image', async () => {
    await saveAllImageAssetsForSite('image-bulk-site', { 'images/hero.png': imageBlob() });

    expect(subscription!.received).toEqual([['image-bulk-site', 'image']]);
  });

  test('deleteImageAsset emits image', async () => {
    await saveImageAsset('delete-image-site', 'images/hero.png', imageBlob());
    subscription!.received.length = 0;

    await deleteImageAsset('delete-image-site', 'images/hero.png');

    expect(subscription!.received).toEqual([['delete-image-site', 'image']]);
  });

  test('saveDataFile emits data', async () => {
    await saveDataFile('data-site', 'data/media.json', '{}');

    expect(subscription!.received).toEqual([['data-site', 'data']]);
  });

  test('a write that throws emits nothing', async () => {
    await expect(saveImageAsset('throwing-site', '../escape.png', imageBlob())).rejects.toThrow();

    expect(subscription!.received).toEqual([]);
  });

  test('deleteSite clears the site sync state', async () => {
    await servicesSyncState.save({
      siteId: 'deleted-site',
      remoteSiteId: 'remote-1',
      lastSyncedRevision: 2,
      baseIndex: {},
      lastBuiltHash: null,
      pending: false,
      status: 'synced',
      lastError: null,
      lastSyncedAt: 1,
    });

    await deleteSite('deleted-site');

    await expect(servicesSyncState.get('deleted-site')).resolves.toBeNull();
  });
});
