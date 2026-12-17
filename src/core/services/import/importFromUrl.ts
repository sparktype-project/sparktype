import JSZip from 'jszip';
import type { LayoutManifest, Manifest, MediaManifest, ThemeManifest } from '@/core/types';
import { forEachWithConcurrency } from '@/core/libraries/concurrency';
import { parseMarkdownString } from '@/core/libraries/markdownParser';
import { requiresAuthentication } from '../authPolicy.service';
import {
  isSafeRelativePath,
  isSupportedContentEntry,
  MANIFEST_FILE,
  MEDIA_INDEX_PATH,
  ORIGINALS_FOLDER,
  SIGNUM_FOLDER,
} from '../backup/backupFormat';
import { importSiteFromZip } from '../siteBackup.service';
import { flattenStructure } from '../fileTree.service';
import type { AuthenticationResult, SiteAuthConfig } from '../webauthn.service';
import { createRemoteFetcher, type RemoteFetcher } from './remoteFetcher';
import { processSiteZip, type ImportResult } from './siteZip';

type AuthenticateSiteImport = (
  siteId: string,
  authConfig: SiteAuthConfig
) => Promise<AuthenticationResult>;

const MAX_CONCURRENT_REQUESTS = 6;
const HTML_SNIFF_BYTES = 1024;
const NOT_A_SITE = "This address isn't a Sparktype site. Check the address and try again.";

const NOT_A_BACKUP = "This file isn't a Sparktype backup. Check the address and try again.";
/** The start of every zip file; an empty archive begins differently. */
const ZIP_SIGNATURES = [[0x50, 0x4b, 0x03, 0x04], [0x50, 0x4b, 0x05, 0x06]];

/** Parses a typed web address; one without a scheme is read as https. */
function parseWebAddress(siteUrl: string): URL {
  const typed = siteUrl.trim();
  try {
    const parsed = new URL(/^[a-z][a-z\d+.-]*:\/\//i.test(typed) ? typed : `https://${typed}`);
    if (!/^https?:$/.test(parsed.protocol)) throw new Error('Not a web address');
    return parsed;
  } catch {
    throw new Error('Invalid site URL. Please provide a valid Sparktype site URL.');
  }
}

function isBackupAddress(address: URL): boolean {
  return address.pathname.toLowerCase().endsWith('.zip');
}

function normalizeSiteUrl(address: URL): string {
  const normalized = new URL(address);
  normalized.search = '';
  normalized.hash = '';

  if (!normalized.pathname.endsWith('/')) {
    normalized.pathname = `${normalized.pathname}/`;
  }

  return normalized.toString();
}

/**
 * True for an HTML page. Some hosts answer every unknown URL with their home
 * page and status 200. The text is checked because the proxy hides the original
 * content type. SVG and XML are not matched.
 */
function isHtmlPage(text: string): boolean {
  return /^\s*(?:<!--[\s\S]*?-->\s*)*<(?:!doctype\s+html|html)\b/i.test(text);
}

function isHtmlFile(data: ArrayBuffer): boolean {
  return isHtmlPage(new TextDecoder().decode(data.slice(0, HTML_SNIFF_BYTES)));
}

/**
 * Runs `load` for every item, several at a time, and returns the results in the
 * order of `items`. After a failure no new item starts. Items start in order, so
 * the error thrown is always the one for the earliest failing item.
 */
async function loadAll<T, R>(items: T[], load: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = [];
  const failures: { index: number; error: unknown }[] = [];

  await forEachWithConcurrency([...items.entries()], MAX_CONCURRENT_REQUESTS, async ([index, item]) => {
    if (failures.length > 0) return;
    try {
      results[index] = await load(item);
    } catch (error) {
      failures.push({ index, error });
    }
  });

  if (failures.length > 0) {
    throw failures.reduce((first, next) => (next.index < first.index ? next : first)).error;
  }
  return results;
}

/**
 * The site's own files name every other path an import requests and stores, so
 * a path that could leave its folder stops the import before it is requested.
 */
function assertSafePaths(paths: string[], isSafe: (path: string) => boolean = isSafeRelativePath): void {
  for (const path of paths) {
    // Remote JSON can hold anything, including a missing path.
    if (typeof path !== 'string' || !isSafe(path)) {
      throw new Error(`This site lists a file with an unsafe path: ${path}`);
    }
  }
}

/** Encodes each segment once, so `#`, `?` and `%2e%2e` stay part of the file's name. */
function encodePath(path: string): string {
  return path.split('/').map(encodeURIComponent).join('/');
}

/** Reads files from one published site's `_site` folder. */
function createSiteReader(siteBaseUrl: string, fetchRemote: RemoteFetcher) {
  const request = (path: string) =>
    fetchRemote(new URL(`${SIGNUM_FOLDER}/${encodePath(path)}`, siteBaseUrl).toString());

  const assertOk = (response: Response, errorMessage: string) => {
    if (!response.ok) {
      throw new Error(`${errorMessage}: ${response.status} ${response.statusText}`);
    }
  };

  return {
    async requiredText(path: string, errorMessage: string): Promise<string> {
      const response = await request(path);
      assertOk(response, errorMessage);
      const text = await response.text();
      if (!text) throw new Error(errorMessage);
      return text;
    },

    /** Null when the site doesn't have the file. */
    async optionalText(path: string, errorMessage: string): Promise<string | null> {
      const response = await request(path);
      if (response.status === 404) return null;
      assertOk(response, errorMessage);
      const text = await response.text();
      return text && !isHtmlPage(text) ? text : null;
    },

    /** Null when the image can't be fetched for any reason: an image never fails an import. */
    async image(path: string): Promise<ArrayBuffer | null> {
      try {
        const response = await request(path);
        assertOk(response, `Failed to fetch image asset "${path}"`);
        const data = await response.arrayBuffer();
        return isHtmlFile(data) ? null : data;
      } catch (error) {
        console.warn('[UrlImport] Image not imported:', error);
        return null;
      }
    },
  };
}

function getImportedContentPaths(manifest: Manifest): string[] {
  const structurePaths = flattenStructure(manifest.structure).map((node) => node.path);
  const collectionItemPaths = (manifest.collectionItems || []).map((item) => item.path);
  return [...new Set([...structurePaths, ...collectionItemPaths])];
}

function parseSiteManifest(manifestContent: string): Manifest {
  let manifest: Manifest;
  try {
    manifest = JSON.parse(manifestContent) as Manifest;
  } catch (error) {
    if (isHtmlPage(manifestContent)) throw new Error(NOT_A_SITE);
    throw new Error(`Invalid _site/manifest.json: ${(error as Error).message}`);
  }

  if (!manifest?.siteId || !manifest.title || !manifest.theme?.name) {
    throw new Error('Invalid _site/manifest.json: missing required Sparktype site fields.');
  }
  return manifest;
}

/** The image paths listed in media.json, or null when it isn't usable. */
function parseImagePaths(mediaManifestContent: string): string[] | null {
  try {
    const mediaManifest = JSON.parse(mediaManifestContent) as MediaManifest;
    return Object.keys(mediaManifest.images || {});
  } catch (error) {
    console.warn('[UrlImport] Failed to parse media.json, continuing without original image fetch:', error);
    return null;
  }
}

function startsWithZipSignature(data: ArrayBuffer): boolean {
  const head = new Uint8Array(data, 0, Math.min(4, data.byteLength));
  return ZIP_SIGNATURES.some((signature) => head.length === 4 && signature.every((byte, i) => head[i] === byte));
}

/**
 * Imports a backup .zip from its address. The archive is validated by the same
 * importer as a backup opened from a file. Backups are public downloads, so no
 * secrets come back, and a protected site's backup needs no passkey, as with a file.
 */
async function importBackupFromUrl(address: URL): Promise<ImportResult> {
  try {
    const response = await createRemoteFetcher()(address.toString());
    if (!response.ok) {
      throw new Error(`Failed to fetch the backup: ${response.status} ${response.statusText}`);
    }
    const data = await response.arrayBuffer();
    // Anything without a zip signature is a page or another file, never a damaged backup.
    if (!startsWithZipSignature(data)) throw new Error(NOT_A_BACKUP);

    let archive: JSZip | null = null;
    try {
      archive = await JSZip.loadAsync(data);
    } catch {
      // A damaged archive: importSiteFromZip explains why below.
    }
    if (archive && !archive.file(`${SIGNUM_FOLDER}/${MANIFEST_FILE}`)) throw new Error(NOT_A_BACKUP);

    const fileName = decodeURIComponent(address.pathname.split('/').pop() || 'backup.zip');
    const site = await importSiteFromZip(new File([data], fileName, { type: 'application/zip' }));
    return { ...site, secrets: {} };
  } catch (error) {
    throw new Error(`Failed to import site from URL: ${(error as Error).message}`);
  }
}

/**
 * Imports a published site from its public `_site` source files. `secrets.json`
 * is never requested: site source files hold no private data.
 */
export async function importSiteFromUrl(
  siteUrl: string,
  authenticate?: AuthenticateSiteImport
): Promise<ImportResult> {
  const address = parseWebAddress(siteUrl);
  if (isBackupAddress(address)) return importBackupFromUrl(address);

  const site = createSiteReader(normalizeSiteUrl(address), createRemoteFetcher());
  const zip = new JSZip();
  const addFile = (path: string, content: string | ArrayBuffer) => {
    zip.file(`${SIGNUM_FOLDER}/${path}`, content);
  };

  try {
    const manifestContent = await site.requiredText(MANIFEST_FILE, 'Failed to fetch _site/manifest.json');
    const manifest = parseSiteManifest(manifestContent);
    addFile(MANIFEST_FILE, manifestContent);

    // Protected sites authenticate before any of their content is fetched.
    const auth = manifest.auth;
    if (auth && requiresAuthentication(manifest)) {
      if (!authenticate) {
        throw new Error('This site is protected and requires passkey authentication before import.');
      }

      const authResult = await authenticate(manifest.siteId, auth);
      if (!authResult.success) {
        throw new Error(authResult.error || 'Authentication failed');
      }
    }

    const contentPaths = getImportedContentPaths(manifest);
    if (contentPaths.length === 0) {
      throw new Error('No content files were referenced by the imported site manifest.');
    }
    assertSafePaths(contentPaths, isSupportedContentEntry);

    /** Fetches required text files together, then adds them in list order. */
    const addRequiredFiles = async (files: { path: string; errorMessage: string }[]) => {
      assertSafePaths(files.map(({ path }) => path));
      const contents = await loadAll(files, ({ path, errorMessage }) => site.requiredText(path, errorMessage));
      files.forEach(({ path }, index) => addFile(path, contents[index]));
      return contents;
    };

    const contents = await loadAll(contentPaths, async (path) => {
      const errorMessage = `Failed to fetch required content file "${path}"`;
      const content = await site.requiredText(path, errorMessage);
      if (isHtmlPage(content)) throw new Error(errorMessage);
      return content;
    });
    const layoutIds = new Set<string>();
    contents.forEach((content, index) => {
      addFile(contentPaths[index], content);
      const { layout } = parseMarkdownString(content).frontmatter;
      if (layout && typeof layout === 'string') layoutIds.add(layout);
    });

    const themeName = manifest.theme.name;
    const themeFolder = `themes/${themeName}`;
    const [themeManifestContent] = await addRequiredFiles([
      { path: `${themeFolder}/theme.json`, errorMessage: `Failed to fetch theme manifest for "${themeName}"` },
    ]);

    let themeManifest: ThemeManifest;
    try {
      themeManifest = JSON.parse(themeManifestContent) as ThemeManifest;
    } catch (error) {
      throw new Error(`Invalid theme manifest for "${themeName}": ${(error as Error).message}`);
    }

    await addRequiredFiles(
      (themeManifest.files || [])
        .filter((file) => file.path !== 'theme.json')
        .map((file) => `${themeFolder}/${file.path}`)
        .map((path) => ({ path, errorMessage: `Failed to fetch theme file "${path}"` }))
    );

    const layouts = [...layoutIds].map((id) => ({ id, folder: `${themeFolder}/layouts/${id}` }));
    const layoutManifestContents = await addRequiredFiles(
      layouts.map(({ id, folder }) => ({
        path: `${folder}/layout.json`,
        errorMessage: `Failed to fetch layout manifest for "${id}"`,
      }))
    );

    const layoutFilePaths = layouts.flatMap(({ id, folder }, index) => {
      let layoutManifest: LayoutManifest;
      try {
        layoutManifest = JSON.parse(layoutManifestContents[index]) as LayoutManifest;
      } catch (error) {
        throw new Error(`Invalid layout manifest for "${id}": ${(error as Error).message}`);
      }
      return (layoutManifest.files || [])
        .filter((file) => file.path !== 'layout.json')
        .map((file) => `${folder}/${file.path}`);
    });
    await addRequiredFiles(
      layoutFilePaths.map((path) => ({ path, errorMessage: `Failed to fetch layout file "${path}"` }))
    );

    const mediaManifestContent = await site.optionalText(
      MEDIA_INDEX_PATH,
      'Failed to fetch _site/data/media.json'
    );
    const imagePaths = mediaManifestContent ? parseImagePaths(mediaManifestContent) : null;

    if (mediaManifestContent && imagePaths) {
      assertSafePaths(imagePaths);
      addFile(MEDIA_INDEX_PATH, mediaManifestContent);

      const originalPath = (imagePath: string) => `${ORIGINALS_FOLDER}${imagePath.split('/').pop()}`;
      const images = await loadAll(imagePaths, (imagePath) => site.image(originalPath(imagePath)));
      images.forEach((image, index) => {
        if (image) addFile(originalPath(imagePaths[index]), image);
      });
    }

    // Already compressed images gain nothing from DEFLATE, and the archive never leaves memory.
    const zipData = await zip.generateAsync({ type: 'arraybuffer' });
    const result = await processSiteZip(zipData);
    // Compared with the final result, so images dropped while processing count too.
    const imported = new Set(Object.keys(result.imageAssetsToSave ?? {}));
    return { ...result, missingImages: (imagePaths ?? []).filter((path) => !imported.has(path)) };
  } catch (error) {
    throw new Error(`Failed to import site from URL: ${(error as Error).message}`);
  }
}
