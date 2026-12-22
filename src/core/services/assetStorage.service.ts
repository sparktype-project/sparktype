// src/core/services/assetStorage.service.ts
import { emitSiteChange } from '@/core/services/sync/changeBus';
import { runExclusiveForSite } from '@/core/services/localFileSystem.service';
import { readMetadata, removeMetadata, writeMetadata } from '@/core/services/storage/siteStorage.service';

// `localFileSystem.service.ts` imports this module only inside `deleteSiteWithinLock` (a dynamic
// import), so importing its lock here creates no static cycle. Theme writes take the same per-site
// lock as every other write and emit a site change, which is what makes an import push. The sync
// apply calls `replaceCustomThemesWithinLock` instead: it already holds the lock and its writes are
// suppressed so a pull is not pushed back.

/**
 * Represents the storage structure for a single asset bundle.
 * The key is the asset's path (e.g., "my_callout"), and the value is a
 * record of file paths to their content.
 */
type AssetBundle = Record<string, string | Blob>;

/** Own-property read: a theme or file key must never resolve to a built-in property. */
function ownValue<T>(record: Record<string, T> | null | undefined, key: string): T | undefined {
  return record && Object.prototype.hasOwnProperty.call(record, key) ? record[key] : undefined;
}

/** Own data-property write: a `__proto__` key stays an ordinary key. */
function setOwn<T>(record: Record<string, T>, key: string, value: T): void {
  Object.defineProperty(record, key, {
    value,
    enumerable: true,
    writable: true,
    configurable: true,
  });
}

// ============================================================================
// BLOCK STORAGE
// ============================================================================

/**
 * Saves all files for a single custom block bundle to its dedicated store.
 *
 * @param siteId The ID of the site the custom block belongs to.
 * @param blockPath The unique path/directory name for the block (e.g., "my_callout_block").
 * @param files A record mapping file paths within the bundle to their content.
 */
export async function saveCustomBlockBundle(siteId: string, blockPath: string, files: AssetBundle): Promise<void> {
  const siteStorage = await readMetadata<Record<string, AssetBundle>>('customBlockFiles', siteId) || {};
  siteStorage[blockPath] = files;
  await writeMetadata('customBlockFiles', siteId, siteStorage);
}

/**
 * Retrieves the raw text content of a single file from a custom block bundle.
 *
 * @param siteId The ID of the site.
 * @param blockPath The path/directory of the custom block.
 * @param filePath The path of the file to retrieve from within the block's bundle.
 * @returns A promise that resolves to the file's string content, or null if not found.
 */
export async function getCustomBlockFileContent(siteId: string, blockPath: string, filePath: string): Promise<string | null> {
  const siteStorage = await readMetadata<Record<string, AssetBundle>>('customBlockFiles', siteId);
  const fileContent = siteStorage?.[blockPath]?.[filePath];

  if (typeof fileContent === 'string') return fileContent;
  if (fileContent instanceof Blob) return fileContent.text();
  return null;
}

/**
 * Retrieves all custom block files for a given site. Used by the site export service.
 *
 * @param siteId The ID of the site.
 * @returns A promise that resolves to a record of all custom blocks and their files.
 */
export async function getAllCustomBlockFiles(siteId: string): Promise<Record<string, AssetBundle>> {
  return (await readMetadata<Record<string, AssetBundle>>('customBlockFiles', siteId)) || {};
}

// ============================================================================
// THEME STORAGE
// ============================================================================

/**
 * Saves all files for a single custom theme bundle to its dedicated store.
 *
 * @param siteId The ID of the site the custom theme belongs to.
 * @param themeName The unique name/directory for the theme (e.g., "my_theme").
 * @param files A record mapping file paths within the bundle to their content.
 */
export function saveCustomThemeBundle(siteId: string, themeName: string, files: AssetBundle): Promise<void> {
  return runExclusiveForSite(siteId, async () => {
    const siteStorage = await readMetadata<Record<string, AssetBundle>>('customThemeFiles', siteId) || {};
    setOwn(siteStorage, themeName, files);
    await writeMetadata('customThemeFiles', siteId, siteStorage);

    emitSiteChange(siteId, 'site');
  });
}

/**
 * Replaces every uploaded theme for a site with `themes` in one write.
 *
 * Used when a pulled source tree is applied: themes deleted on another device disappear here, so
 * the record is replaced rather than merged. The caller must already hold the site's
 * `runExclusiveForSite` lock, and must not emit a change event for the write (a pull is not a
 * local edit). An empty record removes the store entry.
 */
export async function replaceCustomThemesWithinLock(
  siteId: string,
  themes: Record<string, AssetBundle>
): Promise<void> {
  if (Object.keys(themes).length === 0) {
    await removeMetadata('customThemeFiles', siteId);
    return;
  }

  await writeMetadata('customThemeFiles', siteId, themes);
}

/**
 * Retrieves the raw text content of a single file from a custom theme bundle.
 *
 * @param siteId The ID of the site.
 * @param themeName The name/directory of the custom theme.
 * @param filePath The path of the file to retrieve from within the theme's bundle.
 * @returns A promise that resolves to the file's string content, or null if not found.
 */
export async function getCustomThemeFileContent(siteId: string, themeName: string, filePath: string): Promise<string | null> {
  const siteStorage = await readMetadata<Record<string, AssetBundle>>('customThemeFiles', siteId);
  const fileContent = ownValue(ownValue(siteStorage, themeName), filePath);

  if (typeof fileContent === 'string') return fileContent;
  if (fileContent instanceof Blob) return fileContent.text();
  return null;
}

/**
 * Retrieves a file of a custom theme as bytes, for files that are not text (images, fonts).
 * A file stored as text comes back as a Blob of that text.
 */
export async function getCustomThemeFileBlob(siteId: string, themeName: string, filePath: string): Promise<Blob | null> {
  const siteStorage = await readMetadata<Record<string, AssetBundle>>('customThemeFiles', siteId);
  const fileContent = ownValue(ownValue(siteStorage, themeName), filePath);

  if (fileContent instanceof Blob) return fileContent;
  if (typeof fileContent === 'string') return new Blob([fileContent]);
  return null;
}

/**
 * Retrieves all custom themes for a given site.
 *
 * @param siteId The ID of the site.
 * @returns A promise that resolves to an array of theme names.
 */
export async function getAllCustomThemes(siteId: string): Promise<string[]> {
  const siteStorage = await readMetadata<Record<string, AssetBundle>>('customThemeFiles', siteId);
  return Object.keys(siteStorage || {});
}

/**
 * Deletes a custom theme from storage.
 *
 * @param siteId The ID of the site.
 * @param themeName The name of the theme to delete.
 */
export function deleteCustomTheme(siteId: string, themeName: string): Promise<void> {
  return runExclusiveForSite(siteId, async () => {
    const siteStorage = await readMetadata<Record<string, AssetBundle>>('customThemeFiles', siteId);
    if (!siteStorage) return;

    delete siteStorage[themeName];
    await writeMetadata('customThemeFiles', siteId, siteStorage);

    emitSiteChange(siteId, 'site');
  });
}

/**
 * Retrieves all files for a custom theme. Used for export or backup.
 *
 * @param siteId The ID of the site.
 * @param themeName The name of the theme.
 * @returns A promise that resolves to a record of all theme files.
 */
export async function getAllCustomThemeFiles(siteId: string, themeName: string): Promise<AssetBundle> {
  const siteStorage = await readMetadata<Record<string, AssetBundle>>('customThemeFiles', siteId);
  return ownValue(siteStorage, themeName) || {};
}

// ============================================================================
// CLEANUP (Called when a site is deleted)
// ============================================================================

export async function deleteCustomAssetsForSite(siteId: string): Promise<void> {
  await Promise.all([
    removeMetadata('customThemeFiles', siteId),
    removeMetadata('customLayoutFiles', siteId),
    removeMetadata('customBlockFiles', siteId),
  ]);
}
