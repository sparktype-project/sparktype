import { beforeEach, describe, expect, test, vi } from 'vitest';
import { createSiteFixture } from '@/test/support/siteFixtures';
import { resetInMemoryBlobStore } from '@/test/support/blobStorageStub';
import { resetIndexedDbForTests } from '@/test/support/storage';
import type * as StorageModule from '@/core/services/storage/siteStorage.service';
import { MEDIA_INDEX_PATH } from '@/core/services/backup/backupFormat';
import {
  getAllCustomThemeFiles,
  getAllCustomThemes,
  saveCustomThemeBundle,
} from '@/core/services/assetStorage.service';
import {
  getAllDataFiles,
  getAllImageAssetsForSite,
  getManifestById,
  getSiteContentFiles,
  getSiteLayoutFiles,
  getSiteThemeFiles,
  saveAllImageAssetsForSite,
  saveContentFile,
  saveSite,
} from '@/core/services/localFileSystem.service';
import { loadSiteSecretsFromDb, saveSiteSecretsToDb } from '@/core/services/siteSecrets.service';
import { servicesSyncState } from '@/core/services/sync/syncState';
import { useAppStore } from '@/core/state/useAppStore';
import { duplicateSiteAsLocal } from '../duplicateSiteAsLocal';

vi.mock('@/core/services/storage/siteStorage.service', async (importOriginal) => {
  const { stubBlobBackend } = await import('@/test/support/blobStorageStub');
  return stubBlobBackend(() => importOriginal<typeof StorageModule>());
});

const SOURCE_ID = 'source-site';
const ORIGINAL_ID = 'another-site';
const HERO_PATH = 'assets/originals/photos/hero.jpg';

function sourceSite() {
  const site = createSiteFixture('basicSite', { siteId: SOURCE_ID, title: 'Harbour Cafe' });

  site.layoutFiles = [
    { path: 'layouts/landing/index.hbs', content: '<main data-layout="landing">{{{content}}}</main>' },
  ];
  site.dataFiles = {
    'data/categories.json': JSON.stringify({ categories: ['news'] }),
    [MEDIA_INDEX_PATH]: JSON.stringify({
      version: 1,
      providerId: 'local',
      images: {
        [HERO_PATH]: {
          referencedIn: ['content/home.md'],
          metadata: { width: 10, height: 10, sizeBytes: 4, alt: 'Hero' },
        },
      },
    }),
  };
  site.manifest = {
    ...site.manifest,
    auth: {
      publicKey: 'public-key',
      credentialId: 'credential-id',
      requiresAuth: true,
      registeredAt: '2026-01-01T00:00:00.000Z',
    },
    settings: {
      imageProviders: { local: { cloudName: 'device-only' } },
    },
    publishingConfig: { provider: 'github', github: { owner: 'me', repo: 'cafe' } },
  };

  return site;
}

async function seedSource(): Promise<void> {
  await saveSite(sourceSite());
  await saveAllImageAssetsForSite(SOURCE_ID, {
    [HERO_PATH]: new Blob(['hero'], { type: 'image/jpeg' }),
  });
  await saveCustomThemeBundle(SOURCE_ID, 'editorial', {
    'theme.json': JSON.stringify({ name: 'editorial' }),
    'base.hbs': '<html><body>{{{body}}}</body></html>',
  });
  await saveSiteSecretsToDb(SOURCE_ID, {
    cloudinary: { uploadPreset: 'device-preset' },
    imageProviders: { local: { apiKey: 'device-key' } },
    publishing: { github: { accessToken: 'device-token' } },
  });
}

async function storedSnapshot(siteId: string) {
  return {
    manifest: await getManifestById(siteId),
    content: await getSiteContentFiles(siteId),
    layouts: await getSiteLayoutFiles(siteId),
    themes: await getSiteThemeFiles(siteId),
    data: await getAllDataFiles(siteId),
  };
}

describe('duplicateSiteAsLocal', () => {
  beforeEach(async () => {
    await resetIndexedDbForTests();
    resetInMemoryBlobStore();
    useAppStore.setState({ sites: [] });
    await seedSource();
  });

  test('creates a separate, unsynced local copy with a new id and a "(copy)" name', async () => {
    const originalBefore = await storedSnapshot(SOURCE_ID);

    const result = await duplicateSiteAsLocal(SOURCE_ID);

    expect(result.siteId).not.toBe(SOURCE_ID);
    expect(result.name).toBe('Harbour Cafe (copy)');

    const manifest = await getManifestById(result.siteId);
    expect(manifest).toMatchObject({ siteId: result.siteId, title: 'Harbour Cafe (copy)' });

    // No sync state means no remote id and nothing to sync.
    await expect(servicesSyncState.get(result.siteId)).resolves.toBeNull();

    // Registered with the store the way an import is, so it appears in the list.
    expect(useAppStore.getState().getSiteById(result.siteId)?.manifest.title).toBe(
      'Harbour Cafe (copy)',
    );

    // The original is unchanged.
    expect(await storedSnapshot(SOURCE_ID)).toEqual(originalBefore);
  });

  test('copies content, layouts, theme payloads, data files, uploaded themes and original images', async () => {
    const { siteId } = await duplicateSiteAsLocal(SOURCE_ID);

    const original = await storedSnapshot(SOURCE_ID);
    const copy = await storedSnapshot(siteId);
    expect(copy.content).toEqual(original.content);
    expect(copy.layouts).toEqual(original.layouts);
    expect(copy.themes).toEqual(original.themes);
    expect(copy.data).toEqual(original.data);

    expect(await getAllCustomThemes(siteId)).toEqual(['editorial']);
    expect(await getAllCustomThemeFiles(siteId, 'editorial')).toEqual({
      'theme.json': JSON.stringify({ name: 'editorial' }),
      'base.hbs': '<html><body>{{{body}}}</body></html>',
    });

    const images = await getAllImageAssetsForSite(siteId);
    expect(Object.keys(images)).toEqual([HERO_PATH]);
    expect(new TextDecoder().decode(await images[HERO_PATH].arrayBuffer())).toBe('hero');
  });

  test('does not copy secrets, manifest auth or image provider settings', async () => {
    const { siteId } = await duplicateSiteAsLocal(SOURCE_ID);

    const manifest = await getManifestById(siteId);
    expect(manifest?.auth).toBeUndefined();
    expect(manifest?.settings?.imageProviders).toBeUndefined();
    expect(manifest?.publishingConfig).toEqual({ provider: 'github', github: { owner: 'me', repo: 'cafe' } });
    await expect(loadSiteSecretsFromDb(siteId)).resolves.toEqual({});
  });

  test('the copy is independent of the original', async () => {
    const { siteId } = await duplicateSiteAsLocal(SOURCE_ID);

    await saveContentFile(SOURCE_ID, 'content/home.md', 'Changed on the original');

    const copyContent = await getSiteContentFiles(siteId);
    expect(copyContent[0].content).toContain('Sparktype');
    expect(copyContent[0].content).not.toContain('Changed on the original');
  });

  test('a second copy of the same name becomes "(copy 2)"', async () => {
    const first = await duplicateSiteAsLocal(SOURCE_ID);
    const second = await duplicateSiteAsLocal(SOURCE_ID);
    const third = await duplicateSiteAsLocal(SOURCE_ID);

    expect(first.name).toBe('Harbour Cafe (copy)');
    expect(second.name).toBe('Harbour Cafe (copy 2)');
    expect(third.name).toBe('Harbour Cafe (copy 3)');
    expect(new Set([first.siteId, second.siteId, third.siteId]).size).toBe(3);
  });

  test('the name collision check considers sites other than the source', async () => {
    const other = createSiteFixture('basicSite', {
      siteId: ORIGINAL_ID,
      title: 'Harbour Cafe (copy)',
    });
    await saveSite(other);

    const copy = await duplicateSiteAsLocal(SOURCE_ID);

    expect(copy.name).toBe('Harbour Cafe (copy 2)');
  });
});
