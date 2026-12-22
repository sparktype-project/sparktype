import { createSiteFixture } from '@/test/support/siteFixtures';
import { resetIndexedDbForTests } from '@/test/support/storage';
import { resetInMemoryBlobStore } from '@/test/support/blobStorageStub';
import type * as StorageModule from '@/core/services/storage/siteStorage.service';
import type { LocalSiteData } from '@/core/types';
import { onSiteChange } from '@/core/services/sync/changeBus';
import { siteToSourceTree } from '@/core/services/sync/treeMapper';
import { MAX_FILE_BYTES } from '@/core/services/sync/treeMapper';
import {
  getAllCustomThemeFiles,
  getAllCustomThemes,
  getCustomThemeFileContent,
  saveCustomThemeBundle,
} from '@/core/services/assetStorage.service';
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

  test('applySnapshotToLocal installs uploaded themes so they can be read back from storage', async () => {
    const site = createSiteFixture('basicSite', { siteId: 'theme-apply' });
    site.customThemes = {
      editorial: {
        'theme.json': JSON.stringify({ name: 'editorial' }),
        'layouts/page/index.hbs': '<main class="thé">{{{content}}}</main>',
        'styles/theme.css': 'body::after { content: "— ünïcode"; }',
      },
    };
    const { snapshot } = await siteToSourceTree(site, {});

    await applySnapshotToLocal(snapshot.files);

    expect(await getAllCustomThemes('theme-apply')).toEqual(['editorial']);
    await expect(
      getCustomThemeFileContent('theme-apply', 'editorial', 'theme.json'),
    ).resolves.toBe(JSON.stringify({ name: 'editorial' }));
    await expect(
      getCustomThemeFileContent('theme-apply', 'editorial', 'layouts/page/index.hbs'),
    ).resolves.toBe('<main class="thé">{{{content}}}</main>');
    await expect(
      getCustomThemeFileContent('theme-apply', 'editorial', 'styles/theme.css'),
    ).resolves.toBe('body::after { content: "— ünïcode"; }');

    const files = await getAllCustomThemeFiles('theme-apply', 'editorial');
    expect(Object.keys(files).sort()).toEqual([
      'layouts/page/index.hbs',
      'styles/theme.css',
      'theme.json',
    ]);
  });

  test('a pull removes an uploaded theme deleted on another device', async () => {
    const siteId = 'theme-delete';
    const site = createSiteFixture('basicSite', { siteId });
    site.customThemes = { editorial: { 'theme.json': '{"name":"editorial"}' } };
    const { snapshot: withTheme } = await siteToSourceTree(site, {});

    await applySnapshotToLocal(withTheme.files);
    expect(await getAllCustomThemes(siteId)).toEqual(['editorial']);

    const withoutTheme = { ...site, customThemes: undefined };
    const { snapshot: without } = await siteToSourceTree(withoutTheme, {});

    await applySnapshotToLocal(without.files, site);

    expect(await getAllCustomThemes(siteId)).toEqual([]);
    await expect(
      getCustomThemeFileContent(siteId, 'editorial', 'theme.json'),
    ).resolves.toBeNull();
  });

  test('a pull preserves an over-limit uploaded theme file named in keep', async () => {
    const siteId = 'theme-keep-skipped';
    const site = createSiteFixture('basicSite', { siteId });
    const hugeText = 'x'.repeat(MAX_FILE_BYTES + 1);

    await saveSite(site);
    await saveCustomThemeBundle(siteId, 'editorial', {
      'theme.json': '{"name":"editorial"}',
      'notes/huge.txt': hugeText,
    });

    const previous = await loadLocalSnapshot(siteId);
    expect(previous.skipped).toEqual([
      {
        path: 'custom-themes/editorial/notes/huge.txt',
        reason: 'too_large',
        size: MAX_FILE_BYTES + 1,
        origin: { kind: 'customTheme', key: 'editorial/notes/huge.txt' },
      },
    ]);

    // The other device's tree carries the theme without the file it could not send.
    const remote = {
      ...site,
      customThemes: { editorial: { 'theme.json': '{"name":"editorial"}' } },
    };
    const { snapshot: remoteTree } = await siteToSourceTree(remote, {});

    await applySnapshotToLocal(remoteTree.files, previous.site, { keep: previous.skipped });

    const files = await getAllCustomThemeFiles(siteId, 'editorial');
    expect(Object.keys(files).sort()).toEqual(['notes/huge.txt', 'theme.json']);
    expect(files['notes/huge.txt']).toBe(hugeText);
  });

  test('a pull preserves the files its source tree could not carry when they are named in keep', async () => {
    const siteId = 'keep-skipped';
    const site = createSiteFixture('basicSite', { siteId });
    site.contentFiles = [
      ...(site.contentFiles ?? []),
      {
        path: 'content/bad\u0000name.md',
        slug: 'bad',
        frontmatter: { title: 'Bad', layout: 'page' },
        content: 'not carried anywhere',
      },
    ];
    site.dataFiles = {
      'data/good.json': '{"good":true}',
      'data/bad\u0000file.json': '{"bad":true}',
    };
    await saveSite(site);
    await saveAllImageAssetsForSite(siteId, {
      ...IMAGES,
      'assets/originals/huge.png': new Blob([new Uint8Array(MAX_FILE_BYTES + 1)]),
    });

    const previous = await loadLocalSnapshot(siteId);
    expect(previous.skipped.map((entry) => entry.origin?.kind).sort()).toEqual([
      'content',
      'data',
      'image',
    ]);

    // A pull from another device carries only the files the sync could send.
    const remote: LocalSiteData = {
      ...site,
      contentFiles: (site.contentFiles ?? []).filter((file) => file.path === 'content/home.md'),
      dataFiles: { 'data/good.json': '{"good":true,"changed":true}' },
    };
    const { snapshot: remoteTree } = await siteToSourceTree(remote, IMAGES);

    await applySnapshotToLocal(remoteTree.files, previous.site, { keep: previous.skipped });

    const storedContent = await getSiteContentFiles(siteId);
    expect(storedContent.map((file) => file.path)).toEqual(
      expect.arrayContaining(['content/home.md', 'content/bad\u0000name.md']),
    );
    expect(storedContent.find((file) => file.path === 'content/bad\u0000name.md')?.content).toBe(
      'not carried anywhere',
    );

    const storedData = await getAllDataFiles(siteId);
    expect(storedData['data/bad\u0000file.json']).toBe('{"bad":true}');
    expect(storedData['data/good.json']).toBe('{"good":true,"changed":true}');

    const storedImages = await listImageAssetPaths(siteId);
    expect(storedImages.sort()).toEqual(
      ['assets/originals/hero.png', 'assets/originals/huge.png', 'assets/originals/logo.svg'],
    );
  });

  test('applySnapshotToLocal ignores a pulled manifest siteId and changes only the linked site', async () => {
    const linked = createSiteFixture('basicSite', { siteId: 'linked-site', title: 'Linked Before' });
    await saveSite(linked);
    const other = createSiteFixture('basicSite', { siteId: 'other-site', title: 'Other Site' });
    other.contentFiles = [
      {
        path: 'content/home.md',
        slug: 'home',
        frontmatter: { title: 'Other home', layout: 'page' },
        content: 'Other site stays put',
      },
    ];
    await saveSite(other);

    const pulled = createSiteFixture('basicSite', { siteId: 'linked-site', title: 'Pulled Title' });
    pulled.contentFiles = [
      {
        path: 'content/home.md',
        slug: 'home',
        frontmatter: { title: 'Home', layout: 'page' },
        content: 'Pulled content',
      },
    ];
    const { snapshot } = await siteToSourceTree(pulled, {});
    const files = new Map(snapshot.files);
    const manifest = JSON.parse(decoder.decode(files.get('manifest.json')!));
    manifest.siteId = 'other-site';
    files.set('manifest.json', encoder.encode(JSON.stringify(manifest)));

    const applied = await applySnapshotToLocal(files, linked);

    expect(applied.siteId).toBe('linked-site');
    expect(applied.manifest.siteId).toBe('linked-site');
    expect(applied.manifest.title).toBe('Pulled Title');
    expect(applied.contentFiles?.[0]?.content).toBe('Pulled content');

    const otherLoaded = await loadLocalSnapshot('other-site');
    expect(otherLoaded.site.manifest.title).toBe('Other Site');
    expect(otherLoaded.site.contentFiles?.[0]?.content).toBe('Other site stays put');
  });

  test('applySnapshotToLocal keeps the device publishingConfig and drops a pulled one', async () => {
    const site = createSiteFixture('basicSite', { siteId: 'publishing-site' });
    site.manifest.publishingConfig = {
      provider: 'github',
      github: { owner: 'device-owner', repo: 'device-repo' },
    };
    await saveSite(site);

    const previous = await loadLocalSnapshot('publishing-site');
    const { snapshot } = await siteToSourceTree(site, {});
    const files = new Map(snapshot.files);
    const manifest = JSON.parse(decoder.decode(files.get('manifest.json')!));
    manifest.publishingConfig = { provider: 'netlify', netlify: { siteId: 'pulled-target' } };
    files.set('manifest.json', encoder.encode(JSON.stringify(manifest)));

    const applied = await applySnapshotToLocal(files, previous.site);

    expect(applied.manifest.publishingConfig).toEqual(site.manifest.publishingConfig);
    const loaded = await loadLocalSnapshot('publishing-site');
    expect(loaded.site.manifest.publishingConfig).toEqual(site.manifest.publishingConfig);
  });
});
