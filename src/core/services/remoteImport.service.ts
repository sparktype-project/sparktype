// src/core/services/remoteImport.service.ts
import JSZip from 'jszip';
import type {
  LocalSiteData,
  Manifest,
  ParsedMarkdownFile,
  RawFile,
  MediaManifest,
} from '@/core/types';
import { parseMarkdownString } from '@/core/libraries/markdownParser';
import { importMediaManifest } from './images/mediaManifest.service';
import { createRemoteFetcher, type RemoteFetcher } from './import/remoteFetcher';

const SIGNUM_FOLDER = '_site';

export { importSiteFromUrl } from './import/importFromUrl';

export interface GitHubRepoInfo {
  owner: string;
  repo: string;
  branch?: string;
}

export type ImportResult = LocalSiteData & {
  imageAssetsToSave?: { [path: string]: Blob };
  /** Images the site lists but that couldn't be fetched. Describes the import, so never saved. */
  missingImages?: string[];
};

/**
 * Parses a GitHub URL to extract owner, repo, and optional branch information
 */
export function parseGitHubUrl(url: string): GitHubRepoInfo | null {
  try {
    const urlObj = new URL(url);
    if (urlObj.hostname !== 'github.com') {
      return null;
    }

    const pathParts = urlObj.pathname.split('/').filter(part => part.length > 0);
    if (pathParts.length < 2) {
      return null;
    }

    const owner = pathParts[0];
    const repo = pathParts[1];
    
    // Check if there's a branch specified in the URL
    let branch: string | undefined;
    if (pathParts.length >= 4 && pathParts[2] === 'tree') {
      branch = pathParts.slice(3).join('/');
    }

    return { owner, repo, branch };
  } catch {
    return null;
  }
}

/**
 * Downloads data from a URL
 */
async function downloadData(fetchRemote: RemoteFetcher, url: string): Promise<ArrayBuffer> {
  try {
    const response = await fetchRemote(url);

    if (!response.ok) {
      throw new Error(`Failed to download from ${url}: ${response.status} ${response.statusText}`);
    }

    return await response.arrayBuffer();
  } catch (error) {
    console.error('Failed to download data:', error);
    throw new Error(`Failed to download from ${url}: ${(error as Error).message}`);
  }
}

/**
 * Processes a ZIP archive and extracts site data, similar to importSiteFromZip
 * Exported for testing purposes.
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
      if (!file.dir && typeof file.name === 'string') {
        const fullPath = file.name.replace(`${SIGNUM_FOLDER}/`, '');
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



/**
 * Imports a site from a GitHub repository
 * Downloads the repository archive and extracts the _site folder
 */
export async function importSiteFromGitHub(repoUrl: string, branch?: string): Promise<ImportResult> {

  const repoInfo = parseGitHubUrl(repoUrl);
  if (!repoInfo) {
    throw new Error('Invalid GitHub URL. Please provide a valid GitHub repository URL.');
  }

  const fetchRemote = createRemoteFetcher();
  const targetBranch = branch || repoInfo.branch || 'main';
  
  try {
    // Use GitHub's API to download repository archive
    const archiveUrl = `https://github.com/${repoInfo.owner}/${repoInfo.repo}/archive/refs/heads/${targetBranch}.zip`;
    
    let zipData: ArrayBuffer;
    try {
      zipData = await downloadData(fetchRemote, archiveUrl);
    } catch {
      // If main branch doesn't exist, try master
      if (targetBranch === 'main') {
        const masterUrl = `https://github.com/${repoInfo.owner}/${repoInfo.repo}/archive/refs/heads/master.zip`;
        zipData = await downloadData(fetchRemote, masterUrl);
      } else {
        throw new Error(`Branch '${targetBranch}' not found`);
      }
    }

    // GitHub archives come with a root folder named {repo}-{branch}
    // We need to look for the _site folder within this structure
    const zip = await JSZip.loadAsync(zipData);
    
    // Find the repository root folder
    const rootFolderName = Object.keys(zip.files).find(name => 
      name.endsWith('/') && name.includes(`${repoInfo.repo}-`)
    );
    
    if (!rootFolderName) {
      throw new Error('Could not find repository root folder in GitHub archive');
    }

    // Look for _site folder within the repository
    const siteFolderPath = `${rootFolderName}${SIGNUM_FOLDER}/`;
    const hasSiteFolder = Object.keys(zip.files).some(name => name.startsWith(siteFolderPath));
    
    if (!hasSiteFolder) {
      throw new Error(`No ${SIGNUM_FOLDER} folder found in the repository. Make sure the repository contains a built Sparktype site.`);
    }

    // Create a new zip with just the _site folder contents, restructured to match expected format
    const newZip = new JSZip();
    const signumFolder = newZip.folder(SIGNUM_FOLDER);

    if (!signumFolder) {
      throw new Error('Failed to create site folder structure');
    }

    // Copy files from GitHub archive to new structure
    for (const [path, file] of Object.entries(zip.files)) {
      if (path.startsWith(siteFolderPath) && !file.dir) {
        const relativePath = path.substring(siteFolderPath.length);

        // Handle binary files (images) vs text files
        if (relativePath.match(/\.(jpg|jpeg|png|gif|webp|svg|pdf)$/i)) {
          const content = await file.async('arraybuffer');
          signumFolder.file(relativePath, content);
        } else {
          const content = await file.async('string');
          signumFolder.file(relativePath, content);
        }
      }
    }

    // Generate the restructured zip
    const restructuredZipData = await newZip.generateAsync({ 
      type: 'arraybuffer',
      compression: 'DEFLATE',
      compressionOptions: { level: 6 }
    });

    return await processSiteZip(restructuredZipData);
  } catch (error) {
    throw new Error(`Failed to import site from GitHub: ${(error as Error).message}`);
  }
}
