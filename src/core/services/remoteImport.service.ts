// src/core/services/remoteImport.service.ts
import JSZip from 'jszip';
import { SIGNUM_FOLDER } from './backup/backupFormat';
import { createRemoteFetcher, type RemoteFetcher } from './import/remoteFetcher';
import { processSiteZip, type ImportResult } from './import/siteZip';

export { importSiteFromUrl } from './import/importFromUrl';
export { processSiteZip, type ImportResult } from './import/siteZip';

export interface GitHubRepoInfo {
  owner: string;
  repo: string;
  branch?: string;
}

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
