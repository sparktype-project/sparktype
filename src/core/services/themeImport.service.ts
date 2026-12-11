// src/core/services/themeImport.service.ts

import JSZip from 'jszip';
import { SECURITY_CONFIG } from '@/config/editorConfig';
import { validateThemePackage, sanitizeCSS } from './themeValidation.service';
import { checkThemeArchive } from './themeArchiveChecks';
import { listZipEntries } from './zipCentralDirectory';
import { saveCustomThemeBundle } from './assetStorage.service';
import type { ThemeInfo } from '@/core/types';

interface ZipEntryInternalData {
  compressedSize?: number;
  uncompressedSize?: number;
}

type ZipEntryWithInternalData = JSZip.JSZipObject & {
  _data?: ZipEntryInternalData;
};

type ThemeFileContent = string | Blob;

/** Files that are images, so they are read as bytes. Reading them as text would corrupt them. */
const BINARY_EXTENSIONS: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
};

function binaryTypeOf(path: string): string | undefined {
  const dot = path.lastIndexOf('.');
  return dot === -1 ? undefined : BINARY_EXTENSIONS[path.slice(dot).toLowerCase()];
}

/** Reads a zip entry: an image as bytes, anything else as text. */
async function readZipEntry(zipEntry: JSZip.JSZipObject, path: string): Promise<ThemeFileContent> {
  const binaryType = binaryTypeOf(path);
  if (!binaryType) return zipEntry.async('string');
  return new Blob([await zipEntry.async('uint8array') as BlobPart], { type: binaryType });
}

/**
 * Result of a theme import operation.
 */
export interface ThemeImportResult {
  success: boolean;
  themeName?: string;
  themeInfo?: ThemeInfo;
  errors?: string[];
  warnings?: string[];
}

/**
 * Normalizes ZIP paths so theme packages can be uploaded either:
 * - with files at archive root (theme.json, base.hbs, ...)
 * - or inside a single top-level directory (my-theme/theme.json, ...)
 */
function normalizeThemePackagePaths(files: Map<string, ThemeFileContent>): Map<string, ThemeFileContent> {
  const cleaned = new Map<string, ThemeFileContent>();

  // Remove common metadata files/folders from archives.
  for (const [path, content] of files.entries()) {
    if (path.startsWith('__MACOSX/')) continue;
    if (path.endsWith('.DS_Store')) continue;
    cleaned.set(path.replace(/^\.\//, ''), content);
  }

  // Already rooted correctly.
  if (cleaned.has('theme.json')) return cleaned;

  // Detect a single folder prefix containing theme.json.
  const candidateRoots = Array.from(cleaned.keys())
    .filter(path => path.endsWith('/theme.json'))
    .map(path => path.slice(0, -'theme.json'.length));

  const uniqueRoots = Array.from(new Set(candidateRoots));
  if (uniqueRoots.length !== 1) return cleaned;

  const rootPrefix = uniqueRoots[0];
  const normalized = new Map<string, ThemeFileContent>();

  for (const [path, content] of cleaned.entries()) {
    if (!path.startsWith(rootPrefix)) continue;
    const relativePath = path.slice(rootPrefix.length);
    if (!relativePath) continue;
    normalized.set(relativePath, content);
  }

  return normalized;
}

/**
 * Converts a file size in bytes to a human-readable string.
 */
function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(2)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

/**
 * Opens a theme ZIP after the central-directory checks (file count, sizes, hostile names and
 * types) pass, so nothing is decompressed for an archive that must be rejected.
 */
async function openCheckedZip(file: File): Promise<{ zip: JSZip } | { errors: string[] }> {
  let buffer: ArrayBuffer;
  try {
    buffer = await file.arrayBuffer();
  } catch (error) {
    return { errors: [`Failed to read ZIP file: ${(error as Error).message}`] };
  }

  const listing = listZipEntries(buffer, SECURITY_CONFIG.THEME_IMPORT_LIMITS.MAX_FILE_COUNT);
  if (listing) {
    const problems = checkThemeArchive(listing);
    if (problems.length > 0) return { errors: problems };
  }

  try {
    return { zip: await JSZip.loadAsync(buffer) };
  } catch (error) {
    return { errors: [`Failed to load ZIP file: ${(error as Error).message}`] };
  }
}

/**
 * Imports a theme from a ZIP file.
 *
 * @param file The ZIP file to import
 * @param siteId The ID of the site to import the theme for
 * @returns Result of the import operation with theme info or errors
 */
export async function importThemeFromZip(
  file: File,
  siteId: string
): Promise<ThemeImportResult> {
  try {
    console.log(`[Theme Import] Starting import for site ${siteId}, file: ${file.name}`);

    // 1. Load ZIP
    const opened = await openCheckedZip(file);
    if ('errors' in opened) return { success: false, errors: opened.errors };
    const zip = opened.zip;

    // 2. Check file count
    const fileCount = Object.keys(zip.files).length;
    if (fileCount > SECURITY_CONFIG.THEME_IMPORT_LIMITS.MAX_FILE_COUNT) {
      return {
        success: false,
        errors: [
          `Too many files in theme package: ${fileCount}. ` +
          `Maximum allowed: ${SECURITY_CONFIG.THEME_IMPORT_LIMITS.MAX_FILE_COUNT}`
        ]
      };
    }

    console.log(`[Theme Import] ZIP contains ${fileCount} files`);

    // 3. Extract files to Map
    const files = new Map<string, ThemeFileContent>();
    let totalSize = 0;

    for (const [path, zipEntry] of Object.entries(zip.files)) {
      // Skip directories
      if (zipEntry.dir) continue;

      // Get compression info from internal data (if available)
      const zipEntryWithData = zipEntry as ZipEntryWithInternalData;
      const compressedSize = zipEntryWithData._data?.compressedSize || 0;
      const uncompressedSize = zipEntryWithData._data?.uncompressedSize || 0;

      // Check decompression ratio (zip bomb protection)
      if (compressedSize > 0 && uncompressedSize > 0) {
        const ratio = uncompressedSize / compressedSize;
        if (ratio > SECURITY_CONFIG.THEME_IMPORT_LIMITS.MAX_DECOMPRESSION_RATIO) {
          return {
            success: false,
            errors: [
              `Suspicious compression ratio detected in "${path}": ${ratio.toFixed(1)}:1. ` +
              `Maximum allowed: ${SECURITY_CONFIG.THEME_IMPORT_LIMITS.MAX_DECOMPRESSION_RATIO}:1. ` +
              `This may indicate a zip bomb attack.`
            ]
          };
        }
      }

      const content = await readZipEntry(zipEntry, path);
      const fileSize = typeof content === 'string' ? content.length : content.size;

      // Check per-file size limit
      if (fileSize > SECURITY_CONFIG.THEME_IMPORT_LIMITS.MAX_FILE_SIZE) {
        return {
          success: false,
          errors: [
            `File too large: "${path}" (${formatFileSize(fileSize)}). ` +
            `Maximum allowed: ${formatFileSize(SECURITY_CONFIG.THEME_IMPORT_LIMITS.MAX_FILE_SIZE)}`
          ]
        };
      }

      // Declared sizes can lie, so the real total is enforced while extracting.
      totalSize += fileSize;
      if (totalSize > SECURITY_CONFIG.THEME_IMPORT_LIMITS.MAX_TOTAL_SIZE) break;
      files.set(path, content);
    }

    // 4. Check total size limit
    if (totalSize > SECURITY_CONFIG.THEME_IMPORT_LIMITS.MAX_TOTAL_SIZE) {
      return {
        success: false,
        errors: [
          `Total theme size too large: ${formatFileSize(totalSize)}. ` +
          `Maximum allowed: ${formatFileSize(SECURITY_CONFIG.THEME_IMPORT_LIMITS.MAX_TOTAL_SIZE)}`
        ]
      };
    }

    console.log(`[Theme Import] Extracted ${files.size} files, total size: ${formatFileSize(totalSize)}`);

    // 4.5 Normalize paths to support single-folder zip packages
    const normalizedFiles = normalizeThemePackagePaths(files);
    console.log(`[Theme Import] Normalized package paths: ${normalizedFiles.size} files`);

    // 5. Validate theme package
    console.log('[Theme Import] Validating theme package...');
    const validation = await validateThemePackage(normalizedFiles);

    if (!validation.valid) {
      console.error('[Theme Import] Validation failed:', validation.errors);
      return {
        success: false,
        errors: validation.errors,
        warnings: validation.warnings
      };
    }

    if (!validation.manifest) {
      return {
        success: false,
        errors: ['Theme validation succeeded but manifest is missing']
      };
    }

    console.log('[Theme Import] Validation passed');

    // 6. Sanitize CSS files
    console.log('[Theme Import] Sanitizing CSS files...');
    for (const [path, content] of normalizedFiles.entries()) {
      if (path.endsWith('.css') && typeof content === 'string') {
        const sanitized = sanitizeCSS(content);
        if (sanitized !== content) {
          console.log(`[Theme Import] Sanitized CSS: ${path}`);
          normalizedFiles.set(path, sanitized);
        }
      }
    }

    // 7. Generate theme ID from name
    const themeName = validation.manifest.name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-') // Replace non-alphanumeric with hyphens
      .replace(/^-+|-+$/g, '');     // Trim hyphens from start/end

    if (!themeName) {
      return {
        success: false,
        errors: ['Theme name could not be converted to valid ID']
      };
    }

    console.log(`[Theme Import] Theme ID: ${themeName}`);

    // 8. Save to storage
    console.log('[Theme Import] Saving to storage...');
    // Save the sanitised files, leaving out a thumbnail that validation dropped.
    const kept = validation.files ?? normalizedFiles;
    const fileMap: Record<string, ThemeFileContent> = {};
    normalizedFiles.forEach((content, path) => {
      if (!kept.has(path)) return;
      fileMap[path] = content;
    });

    await saveCustomThemeBundle(siteId, themeName, fileMap);

    // 9. Create theme info for manifest registration
    const themeInfo: ThemeInfo = {
      id: themeName,
      name: validation.manifest.name,
      path: themeName
    };

    console.log('[Theme Import] Import successful');

    return {
      success: true,
      themeName,
      themeInfo,
      warnings: validation.warnings
    };

  } catch (error) {
    console.error('[Theme Import] Import failed with exception:', error);
    return {
      success: false,
      errors: [`Theme import failed: ${(error as Error).message}`]
    };
  }
}

/**
 * Imports a theme from a GitHub repository.
 * (Future implementation)
 *
 * @param repoInfo Repository information (owner, repo, branch)
 * @param themePath Path within the repository to the theme directory
 * @param siteId The ID of the site to import the theme for
 */
export async function importThemeFromGitHub(
  _repoInfo: { owner: string; repo: string; branch?: string },
  _themePath: string,
  _siteId: string
): Promise<ThemeImportResult> {
  void _repoInfo;
  void _themePath;
  void _siteId;
  // TODO: Phase 2 implementation
  return {
    success: false,
    errors: ['GitHub import not yet implemented. Please use ZIP upload.']
  };
}

/**
 * Imports a theme from a URL (direct ZIP download).
 * (Future implementation)
 *
 * @param url URL to the theme ZIP file
 * @param siteId The ID of the site to import the theme for
 */
export async function importThemeFromUrl(
  _url: string,
  _siteId: string
): Promise<ThemeImportResult> {
  void _url;
  void _siteId;
  // TODO: Phase 2 implementation
  return {
    success: false,
    errors: ['URL import not yet implemented. Please use ZIP upload.']
  };
}

/**
 * Validates a theme package without importing it.
 * Useful for providing feedback before actual import.
 *
 * @param file The ZIP file to validate
 * @returns Validation result with errors and warnings
 */
export async function validateThemeZip(file: File): Promise<ThemeImportResult> {
  try {
    const opened = await openCheckedZip(file);
    if ('errors' in opened) return { success: false, errors: opened.errors };
    const zip = opened.zip;

    // Extract files: images as bytes, everything else as text.
    const files = new Map<string, ThemeFileContent>();
    for (const [path, zipEntry] of Object.entries(zip.files)) {
      if (!zipEntry.dir) files.set(path, await readZipEntry(zipEntry, path));
    }

    // Validate
    const validation = await validateThemePackage(files);

    if (!validation.valid) {
      return {
        success: false,
        errors: validation.errors,
        warnings: validation.warnings
      };
    }

    return {
      success: true,
      themeName: validation.manifest?.name,
      warnings: validation.warnings
    };

  } catch (error) {
    return {
      success: false,
      errors: [`Validation failed: ${(error as Error).message}`]
    };
  }
}
