/**
 * Backup restore integration test through the dashboard.
 *
 * Nothing about backup reading or writing is stubbed here: a real site is
 * exported with `exportSiteBackup`, handed to the dashboard's file input, and
 * imported. The assertion is the piece a backup restore used to lose entirely —
 * image metadata (dimensions, alt text, references) reaching the image registry,
 * not just the original bytes.
 */

import { act, fireEvent, render, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { MemoryRouter } from 'react-router-dom';
import JSZip from 'jszip';
import HomePageDashboard from '../HomePageDashboard';
import { toast } from 'sonner';
import { useAppStore } from '@/core/state/useAppStore';
import { exportSiteBackup } from '@/core/services/siteBackup.service';
import {
  deleteSite,
  getAllDataFiles,
  getAllImageAssetsForSite,
  getManifestById,
  saveAllImageAssetsForSite,
  saveSite,
} from '@/core/services/localFileSystem.service';
import { deleteSiteSecretsFromDb, loadSiteSecretsFromDb, saveSiteSecretsToDb } from '@/core/services/siteSecrets.service';
import { createEmptyRegistry, getImageRegistry, saveImageRegistry } from '@/core/services/images/imageRegistry.service';
import type * as StorageModule from '@/core/services/storage/siteStorage.service';
import { resetInMemoryBlobStore } from '@/test/support/blobStorageStub';
import { createSiteFixture } from '@/test/support/siteFixtures';

const SITE_ID = 'restore-site';
const HERO_PATH = 'assets/originals/hero.jpg';

// Image bytes need a Blob-preserving blob namespace; see the stub for why.
vi.mock('@/core/services/storage/siteStorage.service', async (importOriginal) => {
  const { stubBlobBackend } = await import('@/test/support/blobStorageStub');
  return stubBlobBackend(() => importOriginal<typeof StorageModule>());
});

vi.mock('sonner', () => ({
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() },
}));

vi.mock('@/features/sites/CreateSiteDialog', () => ({
  CreateSiteDialog: () => null,
}));

// Keep the account store offline and signed out: these tests are about backup restore.
vi.mock('@/core/services/sync/accountStore', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/core/services/sync/accountStore')>();
  const state = {
    ...actual.initialAccountState,
    status: 'signed-out' as const,
    refresh: vi.fn().mockResolvedValue(undefined),
    refreshRemoteSites: vi.fn().mockResolvedValue(undefined),
    signOut: vi.fn().mockResolvedValue(undefined),
  };
  return {
    ...actual,
    useAccountStore: Object.assign(
      (selector: (value: typeof state) => unknown) => selector(state),
      { getState: () => state },
    ),
  };
});

vi.mock('@/core/components/UnifiedHeader', () => ({
  default: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}));

vi.mock('@/core/components/ImportModal', () => ({
  __esModule: true,
  default: () => null,
}));

describe('backup restore through the dashboard', () => {
  const { addSite: realAddSite, deleteSiteAndState: realDeleteSiteAndState } = useAppStore.getState();

  beforeEach(async () => {
    vi.mocked(toast.success).mockClear();
    vi.mocked(toast.error).mockClear();
    resetInMemoryBlobStore();
    useAppStore.setState({
      sites: [],
      loadingSites: new Set<string>(),
      addSite: realAddSite,
      deleteSiteAndState: realDeleteSiteAndState,
    });
    await deleteSite(SITE_ID);
  });

  test('restores image metadata into the registry from the archive media index', { timeout: 15000 }, async () => {
    const site = createSiteFixture('imageHeavySite', { siteId: SITE_ID });
    await saveAllImageAssetsForSite(SITE_ID, {
      [HERO_PATH]: new Blob(['hero-bytes'], { type: 'image/jpeg' }),
    });
    const registry = createEmptyRegistry(SITE_ID);
    registry.images[HERO_PATH] = {
      originalPath: HERO_PATH,
      derivativePaths: [],
      referencedIn: ['content/home.md'],
      lastAccessed: Date.now(),
      sizeBytes: 1234,
      width: 640,
      height: 480,
      alt: 'Hero image',
      createdAt: Date.now(),
    };
    await saveImageRegistry(registry);

    const backup = await exportSiteBackup(site);
    // Start from a clean slate, as a restore into fresh storage would.
    await deleteSite(SITE_ID);
    expect(await getManifestById(SITE_ID)).toBeNull();

    render(
      <MemoryRouter>
        <HomePageDashboard />
      </MemoryRouter>
    );
    const fileInput = document.querySelector('input[type="file"]') as HTMLInputElement;
    fireEvent.change(fileInput, {
      target: { files: [new File([backup], 'backup.zip', { type: 'application/zip' })] },
    });

    await waitFor(async () => {
      expect((await getManifestById(SITE_ID))?.title).toBe('Basic Site');
    }, { timeout: 3000 });

    await waitFor(async () => {
      const restoredRegistry = await getImageRegistry(SITE_ID);
      expect(restoredRegistry.images[HERO_PATH]).toMatchObject({
        originalPath: HERO_PATH,
        referencedIn: ['content/home.md'],
        sizeBytes: 1234,
        width: 640,
        height: 480,
        alt: 'Hero image',
      });
    }, { timeout: 3000 });

    // The site, its original bytes and its data files all came across too.
    expect(Object.keys(await getAllImageAssetsForSite(SITE_ID))).toEqual([HERO_PATH]);
    expect(Object.keys(JSON.parse((await getAllDataFiles(SITE_ID))['data/media.json']).images)).toEqual([
      HERO_PATH,
    ]);
  });

  describe('publishing secrets', () => {
    const DEVICE_SECRETS = { publishing: { netlify: { apiToken: 'device-token' } } };

    async function restoreOverSavedSite(backup: Blob) {
      const site = createSiteFixture('basicSite', { siteId: SITE_ID });
      await saveSite(site);
      await saveSiteSecretsToDb(SITE_ID, DEVICE_SECRETS);

      render(
        <MemoryRouter>
          <HomePageDashboard />
        </MemoryRouter>
      );
      const fileInput = document.querySelector('input[type="file"]') as HTMLInputElement;
      fireEvent.change(fileInput, {
        target: { files: [new File([backup], 'backup.zip', { type: 'application/zip' })] },
      });
      await waitFor(() => expect(toast.success).toHaveBeenCalledWith(expect.stringContaining('imported successfully')), {
        timeout: 3000,
      });
    }

    test('keeps the secrets saved on this device when the backup has none', { timeout: 15000 }, async () => {
      const backup = await exportSiteBackup(createSiteFixture('basicSite', { siteId: SITE_ID }));

      await restoreOverSavedSite(backup);

      expect(await loadSiteSecretsFromDb(SITE_ID)).toEqual(DEVICE_SECRETS);
      expect(useAppStore.getState().getSiteById(SITE_ID)?.secrets).toEqual(DEVICE_SECRETS);
    });

    async function backupWithSecrets(secrets: unknown): Promise<Blob> {
      const zip = await JSZip.loadAsync(await exportSiteBackup(createSiteFixture('basicSite', { siteId: SITE_ID })));
      zip.file('_site/secrets.json', JSON.stringify(secrets));
      return zip.generateAsync({ type: 'blob' });
    }

    test('adds the GitHub token from an older backup and keeps the device Netlify token', { timeout: 15000 }, async () => {
      const backup = await backupWithSecrets({ publishing: { github: { accessToken: 'old-backup-token' } } });
      const merged = {
        publishing: { netlify: { apiToken: 'device-token' }, github: { accessToken: 'old-backup-token' } },
      };

      await restoreOverSavedSite(backup);

      expect(await loadSiteSecretsFromDb(SITE_ID)).toEqual(merged);
      expect(useAppStore.getState().getSiteById(SITE_ID)?.secrets).toEqual(merged);
    });

    test('keeps the device secrets entirely when the backup only has legacy proxySettings', { timeout: 15000 }, async () => {
      const backup = await backupWithSecrets({
        publishing: { netlify: { proxySettings: { proxyUrl: 'https://old.example.com' } } },
      });

      await restoreOverSavedSite(backup);

      expect(await loadSiteSecretsFromDb(SITE_ID)).toEqual(DEVICE_SECRETS);
      expect(useAppStore.getState().getSiteById(SITE_ID)?.secrets).toEqual(DEVICE_SECRETS);
    });

    test('replaces the device Netlify token with one from the backup, dropping proxySettings', { timeout: 15000 }, async () => {
      const backup = await backupWithSecrets({
        publishing: { netlify: { apiToken: 'backup-token', proxySettings: { proxyUrl: 'https://old.example.com' } } },
      });
      const expected = { publishing: { netlify: { apiToken: 'backup-token' } } };

      await restoreOverSavedSite(backup);

      expect(await loadSiteSecretsFromDb(SITE_ID)).toEqual(expected);
      expect(useAppStore.getState().getSiteById(SITE_ID)?.secrets).toEqual(expected);
    });

    test('a retry after a failed save still carries the device secrets, in storage and in memory', { timeout: 15000 }, async () => {
      const backup = await exportSiteBackup(createSiteFixture('basicSite', { siteId: SITE_ID }));
      await saveSite(createSiteFixture('basicSite', { siteId: SITE_ID }));
      await saveSiteSecretsToDb(SITE_ID, DEVICE_SECRETS);

      // First import: the old site is cleared, then saving the new one fails
      // before any manifest is stored.
      useAppStore.setState({ addSite: vi.fn().mockRejectedValue(new Error('disk full')) });

      render(
        <MemoryRouter>
          <HomePageDashboard />
        </MemoryRouter>
      );
      const fileInput = document.querySelector('input[type="file"]') as HTMLInputElement;
      const pick = () =>
        fireEvent.change(fileInput, {
          target: { files: [new File([backup], 'backup.zip', { type: 'application/zip' })] },
        });
      pick();
      await waitFor(() => expect(toast.error).toHaveBeenCalled(), { timeout: 3000 });
      expect(await getManifestById(SITE_ID)).toBeNull();

      // Second import succeeds; no manifest existed, but the tokens did.
      await act(async () => {
        useAppStore.setState({ addSite: realAddSite });
      });
      pick();
      await waitFor(() => expect(toast.success).toHaveBeenCalledWith(expect.stringContaining('imported successfully')), {
        timeout: 3000,
      });

      expect(await loadSiteSecretsFromDb(SITE_ID)).toEqual(DEVICE_SECRETS);
      expect(useAppStore.getState().getSiteById(SITE_ID)?.secrets).toEqual(DEVICE_SECRETS);
    });

    test('puts the saved secrets back when clearing the old site fails part way', { timeout: 15000 }, async () => {
      const backup = await exportSiteBackup(createSiteFixture('basicSite', { siteId: SITE_ID }));
      await saveSite(createSiteFixture('basicSite', { siteId: SITE_ID }));
      await saveSiteSecretsToDb(SITE_ID, DEVICE_SECRETS);

      // The delete removes the secrets and then rejects.
      useAppStore.setState({
        deleteSiteAndState: vi.fn(async (siteId: string) => {
          await deleteSiteSecretsFromDb(siteId);
          throw new Error('delete failed');
        }),
      });

      render(
        <MemoryRouter>
          <HomePageDashboard />
        </MemoryRouter>
      );
      const fileInput = document.querySelector('input[type="file"]') as HTMLInputElement;
      fireEvent.change(fileInput, {
        target: { files: [new File([backup], 'backup.zip', { type: 'application/zip' })] },
      });
      await waitFor(() => expect(toast.error).toHaveBeenCalledWith(expect.stringContaining('delete failed')), {
        timeout: 3000,
      });

      expect(await loadSiteSecretsFromDb(SITE_ID)).toEqual(DEVICE_SECRETS);
    });
  });
});
