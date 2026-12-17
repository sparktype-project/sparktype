import { beforeEach, describe, expect, test, vi } from 'vitest';
import { createSiteFixture } from '@/test/support/siteFixtures';
import { resetIndexedDbForTests } from '@/test/support/storage';
import { createTestAppStore } from '@/test/support/testAppStore';
import { getListingPages } from '@/core/services/collectionPage.service';
import * as localSiteFs from '@/core/services/localFileSystem.service';
import type { LocalSiteData } from '@/core/types';

vi.mock('sonner', () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
    info: vi.fn(),
    warning: vi.fn(),
  },
}));

vi.mock('@/core/services/siteSecrets.service', () => ({
  loadSiteSecretsFromDb: vi.fn(async () => ({})),
  deleteSiteSecretsFromDb: vi.fn(async () => undefined),
}));

vi.mock('@/core/services/images/imageRegistry.service', () => ({
  updateImageReferences: vi.fn(async () => undefined),
  deleteImageRegistry: vi.fn(async () => undefined),
}));

vi.mock('@/core/services/images/imageReferenceFinder.service', () => ({
  findImagesInContentFile: vi.fn(() => []),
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

vi.mock('@/core/services/collectionLayout.service', () => ({
  getDefaultCollectionLayout: vi.fn(async () => ({
    id: 'list-view',
    name: 'List view',
    description: 'Displays a list of items.',
  })),
  getAvailableCollectionLayouts: vi.fn(async () => []),
  getCollectionLayoutById: vi.fn(async () => null),
}));

function newsSite(siteId: string): LocalSiteData {
  const site = createSiteFixture('basicSite', { siteId });
  site.manifest.collections = [
    {
      id: 'news',
      name: 'News',
      contentPath: 'content/news',
      defaultItemLayout: 'post',
    },
  ];
  return site;
}

async function storeWithSite(siteId: string) {
  const store = createTestAppStore();
  await store.getState().addSite(newsSite(siteId));
  return store;
}

beforeEach(async () => {
  await resetIndexedDbForTests();
  localStorage.clear();
  vi.clearAllMocks();
});

describe('createCollectionPage', () => {
  test('creates the default draft listing with only the new fields and adds it to the structure', async () => {
    const store = await storeWithSite('cp-default');
    const siteId = 'cp-default';

    const result = await store.getState().createCollectionPage(siteId, { collectionId: 'news' });

    expect(result).toEqual({ ok: true, path: 'content/news.md', slug: 'news' });

    const site = store.getState().getSiteById(siteId)!;
    const file = site.contentFiles?.find((candidate) => candidate.path === 'content/news.md');
    expect(file).toBeDefined();
    expect(file!.frontmatter).toMatchObject({
      title: 'News',
      published: false,
      layout: 'list-view',
      layoutConfig: { collectionId: 'news', layout: 'post' },
    });
    expect(file!.frontmatter).not.toHaveProperty('collection');
    expect(file!.frontmatter).not.toHaveProperty('displayCollection');
    expect(file!.content).toBe('');
    expect(site.manifest.structure.some((node) => node.path === 'content/news.md')).toBe(true);
  });

  test('a second listing with another slug succeeds and both show in the collection', async () => {
    const store = await storeWithSite('cp-second');
    const siteId = 'cp-second';

    await store.getState().createCollectionPage(siteId, { collectionId: 'news' });
    const second = await store.getState().createCollectionPage(siteId, {
      collectionId: 'news',
      title: 'Featured news',
      slug: 'featured-news',
    });

    expect(second).toEqual({ ok: true, path: 'content/featured-news.md', slug: 'featured-news' });

    const site = store.getState().getSiteById(siteId)!;
    expect(getListingPages(site, 'news')).toEqual([
      { path: 'content/news.md', slug: 'news', title: 'News' },
      { path: 'content/featured-news.md', slug: 'featured-news', title: 'Featured news' },
    ]);
  });

  test('refuses a duplicate default address and changes nothing', async () => {
    const store = await storeWithSite('cp-duplicate');
    const siteId = 'cp-duplicate';
    await store.getState().createCollectionPage(siteId, { collectionId: 'news' });
    const before = store.getState().getSiteById(siteId)!;
    const fileCount = before.contentFiles?.length;
    const structureCount = before.manifest.structure.length;

    const result = await store.getState().createCollectionPage(siteId, { collectionId: 'news' });

    expect(result).toEqual({ ok: false, reason: 'address-taken' });
    const after = store.getState().getSiteById(siteId)!;
    expect(after.contentFiles?.length).toBe(fileCount);
    expect(after.manifest.structure.length).toBe(structureCount);
  });

  test('refuses an address an ordinary page uses and leaves its file untouched', async () => {
    const store = createTestAppStore();
    const site = newsSite('cp-ordinary');
    site.manifest.structure.push({
      type: 'page',
      title: 'News page',
      slug: 'news',
      path: 'content/news.md',
      navOrder: 1,
      children: [],
    });
    site.contentFiles!.push({
      path: 'content/news.md',
      slug: 'news',
      frontmatter: { title: 'News page', layout: 'page' },
      content: 'Original body',
    });
    await store.getState().addSite(site);

    const result = await store.getState().createCollectionPage('cp-ordinary', { collectionId: 'news' });

    expect(result).toEqual({ ok: false, reason: 'address-taken' });
    const after = store.getState().getSiteById('cp-ordinary')!;
    const file = after.contentFiles?.find((candidate) => candidate.path === 'content/news.md');
    expect(file?.content).toBe('Original body');
    expect(file?.frontmatter.title).toBe('News page');
  });

  test('refuses an address an old collection page owns', async () => {
    const store = createTestAppStore();
    const site = newsSite('cp-legacy-address');
    site.manifest.structure.push({
      type: 'page',
      title: 'Blog',
      slug: 'blog',
      path: 'content/blog.md',
      navOrder: 1,
      children: [],
    });
    site.contentFiles!.push({
      path: 'content/blog.md',
      slug: 'blog',
      frontmatter: { title: 'Blog', layout: 'page', collection: 'news' },
      content: 'Old collection page',
    });
    await store.getState().addSite(site);

    const result = await store.getState().createCollectionPage('cp-legacy-address', {
      collectionId: 'news',
    });

    expect(result).toEqual({ ok: false, reason: 'address-taken' });
    const after = store.getState().getSiteById('cp-legacy-address')!;
    expect(after.contentFiles?.some((file) => file.path === 'content/news.md')).toBe(false);
  });

  test('refuses an unknown collection', async () => {
    const store = await storeWithSite('cp-unknown');
    const before = store.getState().getSiteById('cp-unknown')!;
    const contentCount = before.contentFiles?.length;

    const result = await store.getState().createCollectionPage('cp-unknown', { collectionId: 'nope' });

    expect(result).toEqual({ ok: false, reason: 'no-such-collection' });
    expect(store.getState().getSiteById('cp-unknown')!.contentFiles?.length).toBe(contentCount);
  });

  test('reports save-failed when saving the page fails', async () => {
    const store = await storeWithSite('cp-save-fails');
    const saveSpy = vi
      .spyOn(localSiteFs, 'saveContentFile')
      .mockRejectedValueOnce(new Error('disk full'));

    const result = await store.getState().createCollectionPage('cp-save-fails', { collectionId: 'news' });

    saveSpy.mockRestore();
    expect(result).toEqual({ ok: false, reason: 'save-failed' });
  });

  test('refuses a slug containing a slash and changes nothing', async () => {
    const store = await storeWithSite('cp-not-item');
    const siteId = 'cp-not-item';
    const before = store.getState().getSiteById(siteId)!;
    const fileCount = before.contentFiles?.length;
    const structureCount = before.manifest.structure.length;

    const result = await store.getState().createCollectionPage(siteId, {
      collectionId: 'news',
      title: 'Featured news',
      slug: 'news/featured',
    });

    expect(result).toEqual({ ok: false, reason: 'invalid-address' });
    const after = store.getState().getSiteById(siteId)!;
    expect(after.contentFiles?.length).toBe(fileCount);
    expect(after.manifest.structure.length).toBe(structureCount);
  });

  test('cleans the address before the clash check and before saving', async () => {
    const store = await storeWithSite('cp-cleaned-address');
    const siteId = 'cp-cleaned-address';

    const spaced = await store.getState().createCollectionPage(siteId, {
      collectionId: 'news',
      title: 'News Archive',
      slug: 'News Archive',
    });
    expect(spaced).toEqual({ ok: true, path: 'content/news-archive.md', slug: 'news-archive' });

    const leadingSlash = await store.getState().createCollectionPage(siteId, {
      collectionId: 'news',
      title: 'News',
      slug: '/news',
    });
    expect(leadingSlash).toEqual({ ok: true, path: 'content/news.md', slug: 'news' });

    const clash = await store.getState().createCollectionPage(siteId, {
      collectionId: 'news',
      title: 'Another archive',
      slug: 'News Archive',
    });
    expect(clash).toEqual({ ok: false, reason: 'address-taken' });
  });
});
