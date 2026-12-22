/**
 * Reads a local site as a source snapshot and writes a source snapshot back to local storage.
 *
 * `applySnapshotToLocal` is how a pull lands: it maps the tree, keeps the local device's
 * secrets, replaces content/layouts/themes/data wholesale (so files deleted on another device
 * disappear here too), prunes images that the tree no longer contains, and writes inside
 * `withChangeEventsSuppressed` so the pull is never mistaken for a local edit and pushed back.
 */
import {
  deleteImageAssetWithinLock,
  getAllDataFiles,
  getAllImageAssetsForSite,
  getManifestById,
  getSiteContentFiles,
  getSiteLayoutFiles,
  getSiteThemeFiles,
  listImageAssetPaths,
  runExclusiveForSite,
  saveAllImageAssetsForSiteWithinLock,
  saveSiteWithinLock,
} from '@/core/services/localFileSystem.service';
import type { LocalSiteData } from '@/core/types';
import {
  getAllCustomThemeFiles,
  getAllCustomThemes,
  replaceCustomThemesWithinLock,
} from '@/core/services/assetStorage.service';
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

  // Read the uploaded theme bundles after the site collections: the store is per site and only
  // touched by the sync mapper, so it is read sequentially rather than in the batch above.
  const customThemeNames = await getAllCustomThemes(siteId);
  const customThemeEntries = await Promise.all(
    customThemeNames.map(async (themeName) => [
      themeName,
      await getAllCustomThemeFiles(siteId, themeName),
    ] as const),
  );

  const site: LocalSiteData = {
    siteId,
    manifest,
    contentFiles,
    layoutFiles,
    themeFiles,
    dataFiles,
    customThemes: Object.fromEntries(customThemeEntries),
  };

  const { snapshot, skipped } = await siteToSourceTree(site, images);
  return { site, snapshot, skipped };
}

export async function applySnapshotToLocal(
  files: TreeFiles,
  previous?: LocalSiteData,
  options: { keep?: SkippedFile[]; alreadyLocked?: boolean } = {},
): Promise<LocalSiteData> {
  const { site: mapped, images } = sourceTreeToSite(files, previous);
  // Files the source tree could not carry (too large, invalid path) are not part of the tree.
  // Without this, applying a pulled tree would delete them locally even though sync still lists
  // them as skipped. Put them back from the previous local site instead of losing them.
  restoreSkippedCollections(mapped, previous, options.keep ?? []);
  // Secrets never travel in a tree. The local device keeps its own copy when it has one.
  const site: LocalSiteData = previous?.secrets
    ? { ...mapped, secrets: previous.secrets }
    : mapped;

  const keptImagePaths = new Set(
    (options.keep ?? [])
      .filter((file) => file.origin?.kind === 'image')
      .map((file) => file.origin!.key),
  );

  const write = () =>
    withChangeEventsSuppressed(async () => {
      // `saveSite` replaces the content, layout, theme and data collections, so a file absent
      // from the tree is removed. Uploaded themes live in their own per-site store, so the pulled
      // set replaces the record wholesale (a theme deleted elsewhere disappears here).
      await saveSiteWithinLock(site);
      await replaceCustomThemesWithinLock(site.siteId, site.customThemes ?? {});
      // Images live in a separate blob namespace and are additive: write the tree's images, then
      // remove the originals the tree no longer lists.
      await saveAllImageAssetsForSiteWithinLock(site.siteId, blobsFromBytes(images));

      const existingImagePaths = await listImageAssetPaths(site.siteId);
      for (const imagePath of existingImagePaths) {
        if (
          !Object.prototype.hasOwnProperty.call(images, imagePath) &&
          !keptImagePaths.has(imagePath)
        ) {
          await deleteImageAssetWithinLock(site.siteId, imagePath);
        }
      }

      return site;
    });

  // The engine calls this while already holding the site's local write lock, so its generation
  // check and the write cannot be split by another save. Every other caller gets the lock here.
  if (options.alreadyLocked) return write();
  return runExclusiveForSite(site.siteId, async () => write());
}

function ownValue<T>(record: Record<string, T> | undefined, key: string): T | undefined {
  return record && Object.prototype.hasOwnProperty.call(record, key) ? record[key] : undefined;
}

function setOwn<T>(record: Record<string, T>, key: string, value: T): void {
  Object.defineProperty(record, key, {
    value,
    enumerable: true,
    writable: true,
    configurable: true,
  });
}

/** Re-adds local content, layout, theme and data files that `siteToSourceTree` skipped. */
function restoreSkippedCollections(
  site: Omit<LocalSiteData, 'secrets'>,
  previous: LocalSiteData | undefined,
  keep: SkippedFile[],
): void {
  if (!previous || keep.length === 0) return;

  for (const file of keep) {
    const origin = file.origin;
    if (!origin) continue;

    if (origin.kind === 'content') {
      const kept = previous.contentFiles?.find((entry) => entry.path === origin.key);
      if (!kept) continue;
      site.contentFiles ??= [];
      if (!site.contentFiles.some((entry) => entry.path === kept.path)) {
        site.contentFiles.push(kept);
      }
    } else if (origin.kind === 'layout') {
      const kept = previous.layoutFiles?.find((entry) => entry.path === origin.key);
      if (!kept) continue;
      site.layoutFiles ??= [];
      if (!site.layoutFiles.some((entry) => entry.path === kept.path)) {
        site.layoutFiles.push(kept);
      }
    } else if (origin.kind === 'theme') {
      const kept = previous.themeFiles?.find((entry) => entry.path === origin.key);
      if (!kept) continue;
      site.themeFiles ??= [];
      if (!site.themeFiles.some((entry) => entry.path === kept.path)) {
        site.themeFiles.push(kept);
      }
    } else if (origin.kind === 'data') {
      const kept = ownValue(previous.dataFiles, origin.key);
      if (kept === undefined) continue;
      site.dataFiles ??= {};
      if (!Object.prototype.hasOwnProperty.call(site.dataFiles, origin.key)) {
        setOwn(site.dataFiles, origin.key, kept);
      }
    } else if (origin.kind === 'customTheme') {
      // Key is `<themeName>/<filePath>`; a key with no folder or no file part cannot be restored.
      const slash = origin.key.indexOf('/');
      if (slash <= 0 || slash === origin.key.length - 1) continue;

      const themeName = origin.key.slice(0, slash);
      const filePath = origin.key.slice(slash + 1);
      const previousTheme = ownValue(previous.customThemes, themeName);
      const kept = ownValue(previousTheme, filePath);
      if (kept === undefined) continue;

      site.customThemes ??= {};
      let themeFiles = ownValue(site.customThemes, themeName);
      if (!themeFiles) {
        themeFiles = {};
        setOwn(site.customThemes, themeName, themeFiles);
      }
      if (!Object.prototype.hasOwnProperty.call(themeFiles, filePath)) {
        setOwn(themeFiles, filePath, kept);
      }
    }
    // Images are preserved by not pruning them above; their bytes were never written by the
    // pull and so stay exactly as they were.
  }
}

function blobsFromBytes(images: Record<string, Uint8Array>): Record<string, Blob> {
  const blobs: Record<string, Blob> = {};

  for (const [path, bytes] of Object.entries(images)) {
    setOwn(blobs, path, new Blob([bytes]));
  }

  return blobs;
}
