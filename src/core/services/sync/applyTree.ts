/**
 * Reads a local site as a source snapshot and writes a source snapshot back to local storage.
 *
 * `applySnapshotToLocal` is how a pull lands: it maps the tree, keeps the local device's
 * secrets, replaces content/layouts/themes/data wholesale (so files deleted on another device
 * disappear here too), prunes images that the tree no longer contains, and writes inside
 * `withChangeEventsSuppressed` so the pull is never mistaken for a local edit and pushed back.
 */
import {
  deleteImageAsset,
  getAllDataFiles,
  getAllImageAssetsForSite,
  getManifestById,
  getSiteContentFiles,
  getSiteLayoutFiles,
  getSiteThemeFiles,
  listImageAssetPaths,
  saveAllImageAssetsForSite,
  saveSite,
} from '@/core/services/localFileSystem.service';
import type { LocalSiteData } from '@/core/types';
import { withChangeEventsSuppressed } from './changeBus';
import { siteToSourceTree, sourceTreeToSite, type SkippedFile } from './treeMapper';
import type { SourceSnapshot, TreeFiles } from './types';

export async function loadLocalSnapshot(siteId: string): Promise<{
  site: LocalSiteData;
  snapshot: SourceSnapshot;
  skipped: SkippedFile[];
}> {
  const manifest = await getManifestById(siteId);

  if (!manifest) {
    throw new Error(`No local site stored for ${siteId}`);
  }

  const [contentFiles, layoutFiles, themeFiles, dataFiles, images] = await Promise.all([
    getSiteContentFiles(siteId),
    getSiteLayoutFiles(siteId),
    getSiteThemeFiles(siteId),
    getAllDataFiles(siteId),
    getAllImageAssetsForSite(siteId),
  ]);

  const site: LocalSiteData = {
    siteId,
    manifest,
    contentFiles,
    layoutFiles,
    themeFiles,
    dataFiles,
  };

  const { snapshot, skipped } = await siteToSourceTree(site, images);
  return { site, snapshot, skipped };
}

export async function applySnapshotToLocal(
  files: TreeFiles,
  previous?: LocalSiteData,
): Promise<LocalSiteData> {
  const { site: mapped, images } = sourceTreeToSite(files, previous);
  // Secrets never travel in a tree. The local device keeps its own copy when it has one.
  const site: LocalSiteData = previous?.secrets
    ? { ...mapped, secrets: previous.secrets }
    : mapped;

  return withChangeEventsSuppressed(async () => {
    // `saveSite` replaces the content, layout, theme and data collections, so a file absent
    // from the tree is removed. Images live in a separate blob namespace and are additive:
    // write the tree's images, then remove the originals the tree no longer lists.
    await saveSite(site);
    await saveAllImageAssetsForSite(site.siteId, blobsFromBytes(images));

    const existingImagePaths = await listImageAssetPaths(site.siteId);
    for (const imagePath of existingImagePaths) {
      if (!Object.prototype.hasOwnProperty.call(images, imagePath)) {
        await deleteImageAsset(site.siteId, imagePath);
      }
    }

    return site;
  });
}

function blobsFromBytes(images: Record<string, Uint8Array>): Record<string, Blob> {
  const blobs: Record<string, Blob> = {};

  for (const [path, bytes] of Object.entries(images)) {
    blobs[path] = new Blob([bytes]);
  }

  return blobs;
}
