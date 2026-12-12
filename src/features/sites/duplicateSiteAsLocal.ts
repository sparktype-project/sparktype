/**
 * "Download a local copy": clone a site stored in this browser into a separate local site.
 *
 * The copy has a new site id, "`<name>` (copy)" as its name, and no sync state, so it is a plain
 * local site that never talks to Sparktype Cloud. The original is read only. Everything the copy
 * needs to open and build is copied: the manifest (without the device-local edits), Markdown
 * content, layouts, theme payloads, data files (the media index included), uploaded theme bundles
 * and every original image. Secrets, `manifest.auth` and `manifest.settings.imageProviders` are
 * deliberately left behind, matching what sync never carries to another device. Derivatives and
 * caches are not copied; they are rebuilt from the originals on demand.
 */
import { generateSiteId } from '@/core/libraries/utils';
import { MEDIA_INDEX_PATH } from '@/core/services/backup/backupFormat';
import { restoreImportedImageRegistry } from '@/core/services/backup/backupImport';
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
  loadAllSiteManifests,
  saveAllImageAssetsForSite,
} from '@/core/services/localFileSystem.service';
import { useAppStore } from '@/core/state/useAppStore';
import type { LocalSiteData, Manifest } from '@/core/types';

export interface LocalCopy {
  siteId: string;
  name: string;
}

function cloneManifest(manifest: Manifest): Manifest {
  return JSON.parse(JSON.stringify(manifest)) as Manifest;
}

/**
 * The name for a copy: "`<name>` (copy)", then "`<name>` (copy 2)" and so on when the first is
 * already taken. Only names stored in this browser are consulted.
 */
function copyNameFor(name: string, existingNames: Set<string>): string {
  const base = `${name} (copy)`;
  if (!existingNames.has(base)) return base;

  let suffix = 2;
  while (existingNames.has(`${name} (copy ${suffix})`)) {
    suffix += 1;
  }
  return `${name} (copy ${suffix})`;
}

/** A site id that is not already stored. `generateSiteId` has a random tail, so this is a guard. */
function uniqueSiteId(name: string, existingIds: Set<string>): string {
  let siteId = generateSiteId(name);
  while (existingIds.has(siteId)) {
    siteId = generateSiteId(name);
  }
  return siteId;
}

/** Removes the fields that belong to this device only. */
function stripDeviceLocalManifestFields(manifest: Manifest): void {
  delete manifest.auth;

  if (!manifest.settings) return;

  delete manifest.settings.imageProviders;
  if (Object.keys(manifest.settings).length === 0) {
    delete manifest.settings;
  }
}

export async function duplicateSiteAsLocal(siteId: string): Promise<LocalCopy> {
  const sourceManifest = await getManifestById(siteId);
  if (!sourceManifest) {
    throw new Error(`No local site stored for ${siteId}`);
  }

  const manifests = await loadAllSiteManifests();
  const existingNames = new Set(manifests.map((manifest) => manifest.title));
  const existingIds = new Set(manifests.map((manifest) => manifest.siteId));
  const sourceName = sourceManifest.title?.trim() || 'Untitled site';
  const name = copyNameFor(sourceName, existingNames);
  const newSiteId = uniqueSiteId(name, existingIds);

  const [contentFiles, layoutFiles, themeFiles, dataFiles, imageAssets, customThemeNames] =
    await Promise.all([
      getSiteContentFiles(siteId),
      getSiteLayoutFiles(siteId),
      getSiteThemeFiles(siteId),
      getAllDataFiles(siteId),
      getAllImageAssetsForSite(siteId),
      getAllCustomThemes(siteId),
    ]);

  const customThemes = await Promise.all(
    customThemeNames.map(async (themeName) => ({
      themeName,
      files: await getAllCustomThemeFiles(siteId, themeName),
    })),
  );

  const manifest = cloneManifest(sourceManifest);
  manifest.siteId = newSiteId;
  manifest.title = name;
  stripDeviceLocalManifestFields(manifest);

  const copy: LocalSiteData = {
    siteId: newSiteId,
    manifest,
    contentFiles,
    layoutFiles,
    themeFiles,
    dataFiles,
  };

  // Registers the copy in the store the same way an import does: `addSite` writes the manifest,
  // content, layouts, theme payload and data files, then adds the entry to the site list.
  await useAppStore.getState().addSite(copy);

  try {
    if (Object.keys(imageAssets).length > 0) {
      await saveAllImageAssetsForSite(newSiteId, imageAssets);
    }

    for (const { themeName, files } of customThemes) {
      await saveCustomThemeBundle(newSiteId, themeName, files);
    }

    // The media index carries image metadata (dimensions, alt text, references). Rebuild the
    // copy's registry from it so the copy behaves exactly like the original; without one, the
    // registry is rebuilt from the stored originals on first use.
    const mediaIndexJson = dataFiles[MEDIA_INDEX_PATH];
    if (mediaIndexJson) {
      await restoreImportedImageRegistry(newSiteId, mediaIndexJson);
    }
  } catch (error) {
    // Do not leave a half-written copy behind if the bytes could not all be stored.
    await useAppStore
      .getState()
      .deleteSiteAndState(newSiteId)
      .catch(() => undefined);
    throw error;
  }

  return { siteId: newSiteId, name };
}
