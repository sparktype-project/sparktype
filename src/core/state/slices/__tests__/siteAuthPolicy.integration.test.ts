import JSZip from 'jszip';
import type { StoreApi } from 'zustand';
import type { Manifest } from '@/core/types';
import { exportSiteBackup, importSiteFromZip } from '@/core/services/siteBackup.service';
import { createSiteFixture } from '@/test/support/siteFixtures';
import { resetIndexedDbForTests } from '@/test/support/storage';
import { createTestAppStore, type TestAppStore } from '@/test/support/testAppStore';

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

const PROTECTED_AUTH: NonNullable<Manifest['auth']> = {
  publicKey: 'pk-1',
  credentialId: 'cred-1',
  requiresAuth: true,
  userDisplayName: 'Site Owner',
  registeredAt: '2025-01-01T00:00:00.000Z',
};

type TestStore = StoreApi<TestAppStore>;

async function seedProtectedSite(store: TestStore, siteId: string): Promise<void> {
  const site = createSiteFixture('basicSite', { siteId });
  site.manifest.auth = { ...PROTECTED_AUTH };
  await store.getState().addSite(site);
  await store.getState().initializeSites();
}

describe('edit protection policy', () => {
  beforeEach(async () => {
    await resetIndexedDbForTests();
    localStorage.clear();
    vi.clearAllMocks();
  });

  test('keeps manifest.auth intact through export and restore', async () => {
    const site = createSiteFixture('basicSite', { siteId: 'protected-round-trip' });
    site.manifest.auth = { ...PROTECTED_AUTH };
    const originalManifestJson = JSON.stringify(site.manifest);

    const backup = await exportSiteBackup(site);
    const zip = await JSZip.loadAsync(backup);
    const exportedManifestFile = zip.file('_site/manifest.json');
    expect(exportedManifestFile).not.toBeNull();
    const exportedManifest = JSON.parse(await exportedManifestFile!.async('string'));
    expect(JSON.stringify(exportedManifest.auth)).toBe(JSON.stringify(PROTECTED_AUTH));

    const restored = await importSiteFromZip(new File([backup], 'backup.zip'));
    expect(JSON.stringify(restored.manifest.auth)).toBe(JSON.stringify(PROTECTED_AUTH));
    expect(originalManifestJson).toContain('"requiresAuth":true');
  });

  test('still requires authentication for protected sites in the browser', async () => {
    const store = createTestAppStore();
    await seedProtectedSite(store, 'protected-browser');

    await expect(store.getState().loadSite('protected-browser')).rejects.toThrow(/Authentication failed/);

    expect(store.getState().getSiteById('protected-browser')?.contentFiles).toBeUndefined();
    expect(store.getState().isAuthenticatedForSite('protected-browser')).toBe(false);
  });

  test('still loads unprotected sites in the browser', async () => {
    const store = createTestAppStore();
    const site = createSiteFixture('basicSite', { siteId: 'unprotected-browser' });
    await store.getState().addSite(site);
    await store.getState().initializeSites();

    await store.getState().loadSite('unprotected-browser');

    expect(store.getState().getSiteById('unprotected-browser')?.contentFiles).toEqual(
      site.contentFiles
    );
  });
});
