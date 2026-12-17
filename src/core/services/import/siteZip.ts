import JSZip from 'jszip';
import type { LocalSiteData, Manifest, MediaManifest, ParsedMarkdownFile, RawFile } from '@/core/types';
import { parseMarkdownString } from '@/core/libraries/markdownParser';
import { isSupportedContentEntry, SIGNUM_FOLDER } from '../backup/backupFormat';
import { importMediaManifest } from '../images/mediaManifest.service';

export type ImportResult = LocalSiteData & {
  imageAssetsToSave?: { [path: string]: Blob };
  /** Images the site lists but that couldn't be imported. Describes the import, so never saved. */
  missingImages?: string[];
};

/**
 * Processes a ZIP archive and extracts site data, similar to importSiteFromZip
 */
export async function processSiteZip(zipData: ArrayBuffer): Promise<ImportResult> {
  const zip = await JSZip.loadAsync(zipData);
  const signumFolder = zip.folder(SIGNUM_FOLDER);

  if (!signumFolder) {
    throw new Error(`Invalid site archive: ${SIGNUM_FOLDER} folder not found.`);
  }
  
  const manifestFile = signumFolder.file('manifest.json');
  if (!manifestFile) {
    throw new Error(`Invalid site archive: manifest.json is missing from ${SIGNUM_FOLDER} folder.`);
  }
  const manifest: Manifest = JSON.parse(await manifestFile.async('string'));

  const contentFiles: ParsedMarkdownFile[] = [];
  const contentFolder = signumFolder.folder('content');
  if (contentFolder) {
    // A JSZip folder's `files` lists the whole archive; `filter` stays inside the folder.
    for (const file of contentFolder.filter(() => true)) {
      const fullPath = file.name.replace(`${SIGNUM_FOLDER}/`, '');
      if (!file.dir && isSupportedContentEntry(fullPath)) {
        const rawContent = await file.async('string');
        const { frontmatter, content } = parseMarkdownString(rawContent);
        const slug = fullPath.substring(fullPath.lastIndexOf('/') + 1).replace('.md', '');
        contentFiles.push({ path: fullPath, slug, frontmatter, content });
      }
    }
  }

  const themePromises: Promise<RawFile>[] = [];
  signumFolder.folder('themes')?.forEach((_relativePath, fileObject) => {
    if (!fileObject.dir) {
      const promise = fileObject.async('string').then(content => ({
        path: fileObject.name.replace(`${SIGNUM_FOLDER}/`, ''),
        content: content,
      }));
      themePromises.push(promise);
    }
  });
  const themeFiles = await Promise.all(themePromises);

  const layoutPromises: Promise<RawFile>[] = [];
  signumFolder.folder('layouts')?.forEach((_relativePath, fileObject) => {
    if (!fileObject.dir) {
      const promise = fileObject.async('string').then(content => ({
        path: fileObject.name.replace(`${SIGNUM_FOLDER}/`, ''),
        content: content,
      }));
      layoutPromises.push(promise);
    }
  });
  const layoutFiles = await Promise.all(layoutPromises);

  const imageAssets: { [path: string]: Blob } = {};

  // IMPORTANT: Only import ORIGINAL images listed in media.json
  // Derivatives will be regenerated automatically on-demand
  // This ensures siteImageAssetsStore only contains user-uploaded originals

  // Handle data files (e.g., media.json) FIRST to know which images to import
  let mediaManifestProcessed = false;
  // Data files travel with the imported site so the caller can persist them and
  // rebuild the image registry once the site exists; the media index is the only
  // place image dimensions and alt text survive.
  const dataFiles: Record<string, string> = {};
  const dataFolder = signumFolder.folder('data');
  if (dataFolder && manifest.dataFiles?.includes('data/media.json')) {
    const mediaJsonFile = dataFolder.file('media.json');
    if (mediaJsonFile) {
      try {
        const mediaJsonContent = await mediaJsonFile.async('string');
        const mediaManifest: MediaManifest = JSON.parse(mediaJsonContent);
        dataFiles['data/media.json'] = mediaJsonContent;

        console.log(`[ZipImport] Found media.json with ${Object.keys(mediaManifest.images).length} images`);

        // Import the media manifest to rebuild the registry
        const importResult = await importMediaManifest(mediaManifest, manifest.siteId, {
          validateReferences: false, // Skip validation since we're importing
          preserveExisting: false,   // Start fresh for imports
        });

        if (importResult.success) {
          console.log(`[ZipImport] ✅ Media manifest imported: ${importResult.imagesImported} images processed`);
          mediaManifestProcessed = true;

          // Now import the actual image files listed in media.json
          console.log('[ZipImport] Importing original image files from media.json...');
          for (const imagePath of Object.keys(mediaManifest.images)) {
            const filename = imagePath.split('/').pop();
            if (!filename) continue;

            // Try to find the image file in the originals folder
            const imageFile = signumFolder.file(`assets/originals/${filename}`);
            if (imageFile && !imageFile.dir) {
              imageAssets[imagePath] = await imageFile.async('blob');
              console.log(`[ZipImport] Imported original: ${imagePath}`);
            } else {
              console.warn(`[ZipImport] Image listed in media.json not found: ${imagePath}`);
            }
          }
        } else {
          console.warn(`[ZipImport] ⚠️ Media manifest import failed:`, importResult.errors);
        }
      } catch (error) {
        console.error(`[ZipImport] ❌ Failed to process media.json:`, error);
      }
    }
  }

  // Log image import results
  const totalImages = Object.keys(imageAssets).length;
  if (mediaManifestProcessed) {
    console.log(`[ZipImport] ✅ Imported ${totalImages} original images from media.json`);
  } else {
    console.warn(`[ZipImport] ⚠️ No media.json found - no images imported. Derivatives will be regenerated on-demand.`);
  }

  return {
    siteId: manifest.siteId,
    manifest,
    // Public site files hold no private data, so any secrets.json is ignored.
    secrets: {},
    contentFiles,
    themeFiles,
    layoutFiles,
    dataFiles,
    imageAssetsToSave: imageAssets,
  };
}

/** The image paths listed in media.json, or null when it isn't usable. */
export function parseImagePaths(mediaManifestContent: string): string[] | null {
  try {
    const mediaManifest = JSON.parse(mediaManifestContent) as MediaManifest;
    return Object.keys(mediaManifest.images || {});
  } catch (error) {
    console.warn('[Import] Failed to parse media.json, continuing without original images:', error);
    return null;
  }
}

/**
 * Adds the images a site lists that didn't make it into the result. Compared
 * with the final result, so images dropped while processing count too.
 */
export function withMissingImages(result: ImportResult, imagePaths: string[] | null): ImportResult {
  const imported = new Set(Object.keys(result.imageAssetsToSave ?? {}));
  return { ...result, missingImages: (imagePaths ?? []).filter((path) => !imported.has(path)) };
}
