import { createSiteFixture } from '@/test/support/siteFixtures';
import { resetIndexedDbForTests } from '@/test/support/storage';
import { createTestAppStore } from '@/test/support/testAppStore';
import { saveSite } from '@/core/services/localFileSystem.service';
import { saveSiteSecretsToDb } from '@/core/services/siteSecrets.service';
import type { LocalSiteData } from '@/core/types';

vi.mock('sonner', () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
    info: vi.fn(),
    warning: vi.fn(),
  },
}));

describe('siteSlice.refreshSiteFromStorage', () => {
  beforeEach(async () => {
    await resetIndexedDbForTests();
    localStorage.clear();
  });

  test('replaces manifest, content, layout, theme and secrets in the store with what storage holds', async () => {
    const store = createTestAppStore();
    const siteId = 'refresh-site';
    const site = createSiteFixture('basicSite', { siteId });

    await store.getState().addSite(site);
    await store.getState().loadSite(siteId);

    // A marker for a field refresh must not touch: data files are not part of its contract.
    store.setState((state) => ({
      sites: state.sites.map((entry) =>
        entry.siteId === siteId ? { ...entry, dataFiles: { 'data/keep.json': '{"kept":true}' } } : entry,
      ),
    }));

    const pulled: LocalSiteData = {
      ...site,
      manifest: { ...site.manifest, title: 'Pulled title' },
      contentFiles: [
        {
          path: 'content/home.md',
          slug: 'home',
          frontmatter: { title: 'Home', layout: 'page', homepage: true },
          content: 'pulled body',
        },
      ],
      layoutFiles: [{ path: 'layouts/pulled.hbs', content: '<main>{{{content}}}</main>' }],
      themeFiles: [{ path: 'themes/pulled.css', content: 'body { color: red; }' }],
      dataFiles: { 'data/pulled.json': '{"pulled":true}' },
    };
    await saveSite(pulled);
    const secrets = { cloudinary: { uploadPreset: 'pulled-preset' } };
    await saveSiteSecretsToDb(siteId, secrets);

    await store.getState().refreshSiteFromStorage(siteId);

    const refreshed = store.getState().getSiteById(siteId)!;
    expect(refreshed.manifest).toEqual(pulled.manifest);
    expect(refreshed.contentFiles).toEqual(pulled.contentFiles);
    expect(refreshed.layoutFiles).toEqual(pulled.layoutFiles);
    expect(refreshed.themeFiles).toEqual(pulled.themeFiles);
    expect(refreshed.secrets).toEqual(secrets);
    // Replaced, not merged: the file that vanished from storage is gone from the store too.
    expect(refreshed.contentFiles?.map((file) => file.path)).not.toContain('content/about.md');
    // Fields storage does not refresh for this action keep their in-memory value.
    expect(refreshed.dataFiles).toEqual({ 'data/keep.json': '{"kept":true}' });
  });

  test('does nothing when the site is not in the store', async () => {
    const store = createTestAppStore();
    await saveSite(createSiteFixture('basicSite', { siteId: 'not-loaded-site' }));

    await expect(store.getState().refreshSiteFromStorage('not-loaded-site')).resolves.toBeUndefined();
    expect(store.getState().sites).toEqual([]);
  });
});
