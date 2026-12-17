import JSZip from 'jszip';
import type { MediaManifest } from '@/core/types';
import { isSafeRelativePath, MEDIA_INDEX_PATH, SECRETS_FILE, SIGNUM_FOLDER } from '../backup/backupFormat';
import { encodePath, loadAll } from './loadAll';
import { processSiteZip, type ImportResult } from './siteZip';

const API_ROOT = 'https://api.github.com/repos';
const RAW_ROOT = 'https://raw.githubusercontent.com';
const SYMLINK_MODE = '120000';

const NOT_FOUND = "Repository or branch not found. Private repositories can't be imported.";
const RATE_LIMITED = "GitHub's hourly limit has been reached. Try again later.";
const EMPTY_REPOSITORY = 'This repository is empty. There is no site to import.';
const NO_SITE_FOLDER = `No ${SIGNUM_FOLDER} folder found in this repository. Make sure it contains a published Sparktype site.`;
const TOO_MANY_FILES = 'This site has too many files to import from GitHub. Import it from its web address instead.';

export interface GitHubRepoInfo {
  owner: string;
  repo: string;
  branch?: string;
}

interface TreeEntry {
  path: string;
  type: string;
  mode: string;
  sha: string;
}

interface TreeResponse {
  tree: TreeEntry[];
  truncated?: boolean;
}

interface CommitResponse {
  sha: string;
  commit: { tree: { sha: string } };
}

/**
 * Parses a GitHub URL to extract owner, repo, and optional branch information.
 * A clone URL's `.git` suffix is not part of the repository's name.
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
    const repo = pathParts[1].replace(/\.git$/i, '');
    if (!repo) return null;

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

/** Plain, credential-free request. GitHub's API and raw hosts both allow cross-origin reads. */
async function request(url: string, notFoundMessage: string, subject = 'the request'): Promise<Response> {
  const response = await fetch(url, { credentials: 'omit' });
  if (response.ok) return response;

  if (response.status === 404) throw new Error(notFoundMessage);
  if (response.status === 409) throw new Error(EMPTY_REPOSITORY);
  if (response.status === 429) throw new Error(RATE_LIMITED);
  if (response.status === 403) {
    // A 403 is only the hourly limit when the allowance is used up.
    const remaining = Number(response.headers.get('x-ratelimit-remaining'));
    if (response.headers.get('x-ratelimit-remaining') !== null && remaining > 0) {
      throw new Error(`GitHub refused ${subject} (${response.status}).`);
    }
    throw new Error(RATE_LIMITED);
  }
  throw new Error(`GitHub failed on ${subject} (${response.status}).`);
}

async function requestJson<T>(url: string): Promise<T> {
  return (await request(url, NOT_FOUND)).json() as Promise<T>;
}

function parseImagePaths(mediaContent: string): string[] {
  try {
    return Object.keys((JSON.parse(mediaContent) as MediaManifest).images || {});
  } catch {
    return [];
  }
}

/**
 * Imports a site from a public GitHub repository's `_site` folder, reading the
 * files one by one from a single commit. No token and no proxy: api.github.com
 * and raw.githubusercontent.com both allow cross-origin reads.
 */
export async function importSiteFromGitHub(repoUrl: string, branch?: string): Promise<ImportResult> {
  const repoInfo = parseGitHubUrl(repoUrl);
  if (!repoInfo) {
    throw new Error('Invalid GitHub URL. Please provide a valid GitHub repository URL.');
  }

  try {
    const owner = encodeURIComponent(repoInfo.owner);
    const repo = encodeURIComponent(repoInfo.repo);
    const apiBase = `${API_ROOT}/${owner}/${repo}`;
    const ref = encodeURIComponent(branch || repoInfo.branch || 'HEAD');

    const commit = await requestJson<CommitResponse>(`${apiBase}/commits/${ref}`);
    const root = await requestJson<TreeResponse>(`${apiBase}/git/trees/${commit.commit.tree.sha}`);
    const siteEntry = root.tree.find((entry) => entry.path === SIGNUM_FOLDER && entry.type === 'tree');
    if (!siteEntry) throw new Error(NO_SITE_FOLDER);

    const siteTree = await requestJson<TreeResponse>(`${apiBase}/git/trees/${siteEntry.sha}?recursive=1`);
    if (siteTree.truncated) throw new Error(TOO_MANY_FILES);

    const paths = siteTree.tree
      .filter((entry) => entry.type === 'blob' && entry.mode !== SYMLINK_MODE)
      .map((entry) => entry.path)
      .filter((path) => path !== SECRETS_FILE);
    for (const path of paths) {
      if (!isSafeRelativePath(path)) throw new Error(`This repository lists a file with an unsafe path: ${path}`);
    }

    const rawBase = `${RAW_ROOT}/${owner}/${repo}/${commit.sha}/${SIGNUM_FOLDER}`;
    const files = await loadAll(paths, async (path) => {
      const response = await request(`${rawBase}/${encodePath(path)}`, `Failed to download "${path}".`, `"${path}"`);
      return response.arrayBuffer();
    });

    const zip = new JSZip();
    paths.forEach((path, index) => zip.file(`${SIGNUM_FOLDER}/${path}`, files[index]));
    const result = await processSiteZip(await zip.generateAsync({ type: 'arraybuffer' }));

    const mediaIndex = paths.indexOf(MEDIA_INDEX_PATH);
    const imagePaths = mediaIndex >= 0 ? parseImagePaths(new TextDecoder().decode(files[mediaIndex])) : [];
    const imported = new Set(Object.keys(result.imageAssetsToSave ?? {}));
    return { ...result, missingImages: imagePaths.filter((path) => !imported.has(path)) };
  } catch (error) {
    throw new Error(`Failed to import site from GitHub: ${(error as Error).message}`);
  }
}
