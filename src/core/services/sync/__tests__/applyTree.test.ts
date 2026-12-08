import { createSiteFixture } from '@/test/support/siteFixtures';
import { resetIndexedDbForTests } from '@/test/support/storage';
import { resetInMemoryBlobStore } from '@/test/support/blobStorageStub';
import type * as StorageModule from '@/core/services/storage/siteStorage.service';
import type { LocalSiteData } from '@/core/types';
import { onSiteChange } from '@/core/services/sync/changeBus';
import { siteToSourceTree } from '@/core/services/sync/treeMapper';
import {
  getAllDataFiles,
  getAllImageAssetsForSite,
  getSiteContentFiles,
  getSiteLayoutFiles,
  getSiteThemeFiles,
  listImageAssetPaths,
  saveAllImageAssetsForSite,
  saveSite,
} from '@/core/services/localFileSystem.service';
import { applySnapshotToLocal, loadLocalSnapshot } from '../applyTree';

// Image bytes need a Blob-preserving blob namespace; see the stub for why.
vi.mock('@/core/services/storage/siteStorage.service', async (importOriginal) => {
  const { stubBlobBackend } = await import('@/test/support/blobStorageStub');
  return stubBlobBackend(() => importOriginal<typeof StorageModule>());
});

const decoder = new TextDecoder();
const encoder = new TextEncoder();

const IMAGES = {
  'assets/originals/hero.png': new Blob([new Uint8Array([1, 2, 3, 4])], { type: 'image/png' }),
  'assets/originals/logo.svg': new Blob([encoder.encode('<svg>logo</svg>')], {
    type: 'image/svg+xml',
  }),
};

function richSite(siteId: string): LocalSiteData {
  const base = createSiteFixture('customThemeSite', { siteId });

  return {
    ...base,
    layoutFiles: [{ path: 'layouts/landing.hbs', content: '<section>{{{content}}}</section>' }],
    dataFiles: {
      'data/media.json': '{"items":[{"path":"assets/originals/hero.png"}]}',
      'settings.json': '{"feature":true}',
    },
    manifest: {
      ...base.manifest,
      settings: {
        ...(base.manifest.settings ?? {}),
        imageProviders: { cloudinary: { cloudName: 'device-local-cloud' } },
      },
      auth: {
        publicKey: 'device-public-key',
        credentialId: 'device-credential',
        requiresAuth: true,
        registeredAt: '2025-01-01T00:00:00.000Z',
      },
    },
  };
}

async function blobBytes(blob: Blob): Promise<Uint8Array> {
  return new Uint8Array(await blob.arrayBuffer());
}

/** Compares two file maps byte by byte, independent of which realm made the arrays. */
function expectSameFiles(actual: Map<string, Uint8Array>, expected: Map<string, Uint8Array>): void {
  expect([...actual.keys()].sort()).toEqual([...expected.keys()].sort());
  for (const [path, bytes] of expected) {
    expect(Array.from(actual.get(path) ?? [])).toEqual(Array.from(bytes));
  }
}

describe('applyTree', () => {
  beforeEach(async () => {
    resetInMemoryBlobStore();
    await resetIndexedDbForTests();
  });

  test('loadLocalSnapshot reads local storage and maps it exactly like siteToSourceTree', async () => {
    const site = richSite('load-site');
    await saveSite(site);
    await saveAllImageAssetsForSite(site.siteId, IMAGES);

    const loaded = await loadLocalSnapshot(site.siteId);
    const expected = await siteToSourceTree(site, IMAGES);

    expect(loaded.site.siteId).toBe('load-site');
    expect(loaded.site.contentFiles).toEqual(site.contentFiles);
    expect(loaded.snapshot.index).toEqual(expected.snapshot.index);
    expectSameFiles(loaded.snapshot.files, expected.snapshot.files);
    expect(loaded.skipped).toEqual([]);
  });

  test('loadLocalSnapshot rejects a site id that is not stored', async () => {
    await expect(loadLocalSnapshot('missing-site')).rejects.toThrow('missing-site');
  });

  test('applySnapshotToLocal writes a pulled tree so reloading gives the same site and images', async () => {
    const site = richSite('apply-site');
    const { snapshot } = await siteToSourceTree(site, IMAGES);

    const applied = await applySnapshotToLocal(snapshot.files);

    expect(applied.siteId).toBe('apply-site');
    expect(applied.secrets).toBeUndefined();

    const reloaded = await loadLocalSnapshot('apply-site');
    const expected = await siteToSourceTree(site, IMAGES);
    expect(reloaded.snapshot.index).toEqual(expected.snapshot.index);
    expectSameFiles(reloaded.snapshot.files, expected.snapshot.files);

    const storedImages = await getAllImageAssetsForSite('apply-site');
    expect(Object.keys(storedImages).sort()).toEqual(Object.keys(IMAGES).sort());
    for (const [path, blob] of Object.entries(IMAGES)) {
      expect(await blobBytes(storedImages[path])).toEqual(await blobBytes(blob));
    }
  });

  test('applySnapshotToLocal emits no change event', async () => {
    const site = richSite('quiet-site');
    const { snapshot } = await siteToSourceTree(site, IMAGES);
    const events: Array<[string, string]> = [];
    const unsubscribe = onSiteChange((siteId, reason) => events.push([siteId, reason]));

    try {
      await applySnapshotToLocal(snapshot.files);
      expect(events).toEqual([]);

      // The bus still works after the suppression window closes.
      const other = createSiteFixture('basicSite', { siteId: 'after-apply-site' });
      await saveSite(other);
      expect(events).toEqual([['after-apply-site', 'site']]);
    } finally {
      unsubscribe();
    }
  });

  test('applySnapshotToLocal keeps the previous secrets and never takes them from the tree', async () => {
    const site = richSite('secrets-site');
    const { snapshot } = await siteToSourceTree(site, IMAGES);
    const secrets = {
      publishing: { netlify: { apiToken: 'device-local-api-token' } },
      imageProviders: { cloudinary: { apiKey: 'device-local-api-key' } },
    };
    const previous: LocalSiteData = { ...site, secrets };

    const applied = await applySnapshotToLocal(snapshot.files, previous);

    expect(applied.secrets).toBe(secrets);
    for (const bytes of snapshot.files.values()) {
      expect(decoder.decode(bytes)).not.toContain('device-local-api-token');
      expect(decoder.decode(bytes)).not.toContain('device-local-api-key');
    }
  });

  test('applySnapshotToLocal deletes local content that is absent from the applied tree', async () => {
    const site = createSiteFixture('basicSite', { siteId: 'delete-content' });
    site.contentFiles = [
      ...(site.contentFiles ?? []),
      {
        path: 'content/extra.md',
        slug: 'extra',
        frontmatter: { title: 'Extra', layout: 'page' },
        content: 'Extra page',
      },
    ];
    await saveSite(site);

    const reduced: LocalSiteData = {
      ...site,
      contentFiles: (site.contentFiles ?? []).filter((file) => file.path !== 'content/extra.md'),
    };
    const { snapshot } = await siteToSourceTree(reduced, {});

    await applySnapshotToLocal(snapshot.files, site);

    const stored = await getSiteContentFiles(site.siteId);
    expect(stored.map((file) => file.path)).toEqual(['content/home.md']);
  });

  test('applySnapshotToLocal deletes local layouts that are absent from the applied tree', async () => {
    const site = createSiteFixture('basicSite', { siteId: 'delete-layouts' });
    site.layoutFiles = [{ path: 'layouts/extra.hbs', content: '<div>{{{content}}}</div>' }];
    await saveSite(site);

    const reduced: LocalSiteData = { ...site, layoutFiles: [] };
    const { snapshot } = await siteToSourceTree(reduced, {});

    await applySnapshotToLocal(snapshot.files, site);

    await expect(getSiteLayoutFiles(site.siteId)).resolves.toEqual([]);
  });

  test('applySnapshotToLocal deletes local themes that are absent from the applied tree', async () => {
    const site = createSiteFixture('basicSite', { siteId: 'delete-themes' });
    await saveSite(site);

    const reduced: LocalSiteData = { ...site, themeFiles: [] };
    const { snapshot } = await siteToSourceTree(reduced, {});

    await applySnapshotToLocal(snapshot.files, site);

    await expect(getSiteThemeFiles(site.siteId)).resolves.toEqual([]);
  });

  test('applySnapshotToLocal deletes local data files that are absent from the applied tree', async () => {
    const site = createSiteFixture('basicSite', { siteId: 'delete-data' });
    site.dataFiles = { 'data/keep.json': '{"keep":true}', 'data/drop.json': '{"drop":true}' };
    await saveSite(site);

    const reduced: LocalSiteData = { ...site, dataFiles: { 'data/keep.json': '{"keep":true}' } };
    const { snapshot } = await siteToSourceTree(reduced, {});

    await applySnapshotToLocal(snapshot.files, site);

    await expect(getAllDataFiles(site.siteId)).resolves.toEqual({ 'data/keep.json': '{"keep":true}' });
  });

  test('applySnapshotToLocal deletes local images that are absent from the applied tree', async () => {
    const site = createSiteFixture('basicSite', { siteId: 'delete-images' });
    await saveSite(site);
    await saveAllImageAssetsForSite(site.siteId, IMAGES);

    const { snapshot } = await siteToSourceTree(site, {});

    await applySnapshotToLocal(snapshot.files, site);

    await expect(listImageAssetPaths(site.siteId)).resolves.toEqual([]);
  });
});
