import type { LocalSiteData, Manifest, ParsedMarkdownFile, RawFile } from '@/core/types';
import { parseMarkdownString, stringifyToMarkdown } from '@/core/libraries/markdownParser';
import { sha256Hex } from './hash';
import type { SourceSnapshot, TreeEntry, TreeFiles } from './types';

/**
 * Maps a local site to the service's source tree and back.
 *
 * Layout (site-relative paths that already carry their own folder stay where they are):
 * - `manifest.json` — the manifest without device-local secrets, pretty-printed with sorted keys
 * - `content/...md` — frontmatter and body from `stringifyToMarkdown`
 * - `layouts/...`, `themes/...`, `data/...` — the raw files as stored
 * - `custom-themes/<themeName>/<filePath>` — uploaded theme files from the `customThemeFiles`
 *   store, kept under their own prefix so they never collide with the `themes/` tree files
 * - `images/<image path>` — original image bytes, so they never collide with other trees
 *
 * `LocalSiteData.secrets` is never read. `manifest.auth`, `manifest.publishingConfig` and
 * `manifest.settings.imageProviders` are device-local: they are stripped on the way out and
 * restored from the local device on the way in. A pull always keeps the linked local site's id,
 * whatever siteId the tree's manifest carries.
 */

export const MAX_FILE_BYTES = 25 * 1024 * 1024;

const CUSTOM_THEMES_PREFIX = 'custom-themes/';

/** Extensions that come back as strings; anything else comes back as a Blob. */
const TEXT_EXTENSIONS = new Set([
  'json',
  'hbs',
  'css',
  'js',
  'html',
  'md',
  'txt',
  'svg',
  'xml',
  'yml',
  'yaml',
]);

const FILE_MIME_TYPES: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  avif: 'image/avif',
  ico: 'image/x-icon',
  bmp: 'image/bmp',
  woff: 'font/woff',
  woff2: 'font/woff2',
  ttf: 'font/ttf',
  otf: 'font/otf',
  eot: 'application/vnd.ms-fontobject',
  pdf: 'application/pdf',
  zip: 'application/zip',
};

const fatalUtf8Decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });

export interface SkippedFileOrigin {
  kind: 'content' | 'layout' | 'theme' | 'customTheme' | 'data' | 'image';
  /** The original stored key or path the skipped tree file came from. */
  key: string;
}

export interface SkippedFile {
  path: string;
  reason: 'too_large' | 'invalid_path';
  size?: number;
  /**
   * Where the file lives locally. Set for every file `siteToSourceTree` skips, so an apply can
   * put back the local file a source tree could not carry. Build outputs have no local origin.
   */
  origin?: SkippedFileOrigin;
}

const IMAGES_PREFIX = 'images/';
const MANIFEST_PATH = 'manifest.json';

const encoder = new TextEncoder();
const decoder = new TextDecoder();

/** Own-property read: synced path segments must never resolve through a prototype. */
function ownValue<T>(record: Record<string, T> | undefined, key: string): T | undefined {
  return record && Object.prototype.hasOwnProperty.call(record, key) ? record[key] : undefined;
}

/** Own data-property write: even a `__proto__` key stays an ordinary own property. */
function setOwn<T>(record: Record<string, T>, key: string, value: T): void {
  Object.defineProperty(record, key, {
    value,
    enumerable: true,
    writable: true,
    configurable: true,
  });
}

export async function siteToSourceTree(
  site: LocalSiteData,
  images: Record<string, Blob>
): Promise<{ snapshot: SourceSnapshot; skipped: SkippedFile[] }> {
  const files: TreeFiles = new Map();
  const index: Record<string, TreeEntry> = {};
  const skipped: SkippedFile[] = [];

  const addFile = async (
    sourcePath: string,
    data: Uint8Array,
    origin: SkippedFileOrigin
  ): Promise<void> => {
    const path = normalizeTreePath(sourcePath);
    if (!path) {
      skipped.push({ path: sourcePath, reason: 'invalid_path', origin });
      return;
    }

    if (data.length > MAX_FILE_BYTES) {
      skipped.push({ path, reason: 'too_large', size: data.length, origin });
      return;
    }

    files.set(path, data);
    index[path] = { hash: await sha256Hex(data), size: data.length };
  };

  for (const file of site.contentFiles ?? []) {
    await addFile(file.path, encodeContentFile(file), { kind: 'content', key: file.path });
  }

  const manifestJson = `${JSON.stringify(sortJsonValue(manifestForTree(site.manifest)), null, 2)}\n`;
  await addFile(MANIFEST_PATH, encoder.encode(manifestJson), {
    kind: 'data',
    key: MANIFEST_PATH,
  });

  for (const file of site.layoutFiles ?? []) {
    await addFile(file.path, encoder.encode(file.content), { kind: 'layout', key: file.path });
  }

  for (const file of site.themeFiles ?? []) {
    await addFile(file.path, encoder.encode(file.content), { kind: 'theme', key: file.path });
  }

  for (const [path, content] of Object.entries(site.dataFiles ?? {})) {
    await addFile(path, encoder.encode(content), { kind: 'data', key: path });
  }

  for (const [themeName, themeFiles] of Object.entries(site.customThemes ?? {})) {
    for (const [filePath, content] of Object.entries(themeFiles)) {
      const treePath = `${CUSTOM_THEMES_PREFIX}${themeName}/${filePath}`;
      const origin: SkippedFileOrigin = { kind: 'customTheme', key: `${themeName}/${filePath}` };

      if (typeof content === 'string') {
        await addFile(treePath, encoder.encode(content), origin);
        continue;
      }

      const path = normalizeTreePath(treePath);
      if (!path) {
        skipped.push({ path: treePath, reason: 'invalid_path', origin });
        continue;
      }

      // Check the declared size before reading a multi-megabyte blob into memory.
      if (content.size > MAX_FILE_BYTES) {
        skipped.push({ path, reason: 'too_large', size: content.size, origin });
        continue;
      }

      await addFile(path, new Uint8Array(await content.arrayBuffer()), origin);
    }
  }

  for (const [imagePath, blob] of Object.entries(images)) {
    const treePath = `${IMAGES_PREFIX}${imagePath}`;
    const origin: SkippedFileOrigin = { kind: 'image', key: imagePath };
    const path = normalizeTreePath(treePath);
    if (!path) {
      skipped.push({ path: treePath, reason: 'invalid_path', origin });
      continue;
    }

    // Check the declared size before reading a multi-megabyte blob into memory.
    if (blob.size > MAX_FILE_BYTES) {
      skipped.push({ path, reason: 'too_large', size: blob.size, origin });
      continue;
    }

    const data = new Uint8Array(await blob.arrayBuffer());
    await addFile(path, data, origin);
  }

  return { snapshot: { index, files }, skipped };
}

export function sourceTreeToSite(
  files: TreeFiles,
  previous?: LocalSiteData
): { site: Omit<LocalSiteData, 'secrets'>; images: Record<string, Uint8Array> } {
  const manifest = readManifest(files, !previous);
  if (previous) {
    manifest.siteId = previous.siteId;
  }
  keepLocalDeviceFields(manifest, previous);

  const contentFiles: ParsedMarkdownFile[] = [];
  const layoutFiles: RawFile[] = [];
  const themeFiles: RawFile[] = [];
  const dataFiles: Record<string, string> = {};
  const images: Record<string, Uint8Array> = {};
  const customThemes: Record<string, Record<string, string | Blob>> = {};

  for (const [path, bytes] of files) {
    if (path === MANIFEST_PATH) {
      continue;
    }

    if (path.startsWith(IMAGES_PREFIX)) {
      setOwn(images, path.slice(IMAGES_PREFIX.length), bytes);
      continue;
    }

    if (path.startsWith(CUSTOM_THEMES_PREFIX)) {
      const rest = path.slice(CUSTOM_THEMES_PREFIX.length);
      const slash = rest.indexOf('/');
      // A path with no theme folder or no file part after it carries no file.
      if (slash <= 0 || slash === rest.length - 1) continue;

      const themeName = rest.slice(0, slash);
      const filePath = rest.slice(slash + 1);
      let themeFiles = ownValue(customThemes, themeName);
      if (!themeFiles) {
        themeFiles = {};
        setOwn(customThemes, themeName, themeFiles);
      }
      setOwn(themeFiles, filePath, themeFileContent(filePath, bytes));
      continue;
    }

    const content = decoder.decode(bytes);

    if (path.startsWith('content/')) {
      const { frontmatter, content: body } = parseMarkdownString(content);
      contentFiles.push({ slug: slugFromContentPath(path), path, frontmatter, content: body });
    } else if (path.startsWith('layouts/')) {
      layoutFiles.push({ path, content });
    } else if (path.startsWith('themes/')) {
      themeFiles.push({ path, content });
    } else {
      // `data/...` and any path without a known folder stay raw data files, keyed by their
      // tree path so a non-prefixed key survives the round trip.
      setOwn(dataFiles, path, content);
    }
  }

  return {
    site: {
      siteId: previous?.siteId ?? manifest.siteId,
      manifest,
      contentFiles,
      layoutFiles,
      themeFiles,
      dataFiles,
      ...(Object.keys(customThemes).length > 0 ? { customThemes } : {}),
    },
    images,
  };
}

/**
 * NFC-normalises a tree path. Returns `null` for a path the service would reject: empty,
 * ill-formed UTF-16, a control character, or `__proto__` as a key or folder.
 */
export function normalizeTreePath(path: string): string | null {
  if (!path || !isWellFormedUtf16(path)) {
    return null;
  }

  const normalized = path.normalize('NFC');

  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f-\u009f]/.test(normalized)) {
    return null;
  }

  if (normalized.split('/').includes('__proto__')) {
    return null;
  }

  return normalized;
}

function encodeContentFile(file: ParsedMarkdownFile): Uint8Array {
  // `parseMarkdownString` trims the body, so trimming here as well keeps a second mapping of
  // the same file byte-identical. Without it a trailing newline would produce a different hash
  // on every mapping and a file would look changed forever.
  return encoder.encode(stringifyToMarkdown(file.frontmatter, (file.content ?? '').trim()));
}

function slugFromContentPath(path: string): string {
  return path.replace(/^content\//, '').replace(/\.md$/, '');
}

/**
 * Restores one uploaded theme file. A file is a string again only when its bytes are valid UTF-8
 * and its extension names a text type; everything else becomes a Blob with a best-effort mime
 * type. Both forms round trip byte for byte: UTF-8 encode/decode for strings, raw bytes for Blobs.
 */
function themeFileContent(filePath: string, bytes: Uint8Array): string | Blob {
  if (TEXT_EXTENSIONS.has(fileExtension(filePath))) {
    try {
      return fatalUtf8Decoder.decode(bytes);
    } catch {
      // Not valid UTF-8 after all; keep the exact bytes.
    }
  }

  return new Blob([bytes], { type: themeFileMimeType(filePath) });
}

function fileExtension(filePath: string): string {
  const name = filePath.slice(filePath.lastIndexOf('/') + 1);
  const dot = name.lastIndexOf('.');
  return dot === -1 ? '' : name.slice(dot + 1).toLowerCase();
}

function themeFileMimeType(filePath: string): string {
  return ownValue(FILE_MIME_TYPES, fileExtension(filePath)) ?? 'application/octet-stream';
}

/**
 * Removes the device-local fields from a parsed manifest object in place: `auth`,
 * `publishingConfig` and `settings.imageProviders`. Shared by the built tree and the manifest
 * merge so these fields never travel in a tree or cause a merge conflict.
 */
export function stripDeviceLocalManifestFields(manifest: Record<string, unknown>): void {
  delete manifest.auth;
  delete manifest.publishingConfig;

  if (
    typeof manifest.settings === 'object' &&
    manifest.settings !== null &&
    !Array.isArray(manifest.settings)
  ) {
    const settings = { ...(manifest.settings as Record<string, unknown>) };
    delete settings.imageProviders;

    if (Object.keys(settings).length > 0) {
      manifest.settings = settings;
    } else {
      delete manifest.settings;
    }
  }
}

function manifestForTree(manifest: Manifest): Manifest {
  const copy: Manifest = { ...manifest, settings: manifest.settings ? { ...manifest.settings } : undefined };

  delete copy.auth;
  delete copy.publishingConfig;

  if (copy.settings) {
    delete copy.settings.imageProviders;
  } else {
    delete copy.settings;
  }

  return copy;
}

function keepLocalDeviceFields(manifest: Manifest, previous?: LocalSiteData): void {
  if (previous?.manifest.auth) {
    manifest.auth = previous.manifest.auth;
  } else {
    delete manifest.auth;
  }

  if (previous?.manifest.publishingConfig) {
    manifest.publishingConfig = previous.manifest.publishingConfig;
  } else {
    delete manifest.publishingConfig;
  }

  const imageProviders = previous?.manifest.settings?.imageProviders;

  if (imageProviders) {
    manifest.settings = { ...(manifest.settings ?? {}), imageProviders };
  } else if (manifest.settings) {
    delete manifest.settings.imageProviders;
  }
}

function readManifest(files: TreeFiles, requireSiteId = true): Manifest {
  const bytes = files.get(MANIFEST_PATH);

  if (!bytes) {
    throw new Error('Source tree is missing manifest.json');
  }

  let parsed: unknown;

  try {
    parsed = JSON.parse(decoder.decode(bytes));
  } catch {
    throw new Error('Source tree manifest.json is not valid JSON');
  }

  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new Error('Source tree manifest.json is not a JSON object');
  }

  const { siteId } = parsed as { siteId?: unknown };

  if (requireSiteId && (typeof siteId !== 'string' || siteId.length === 0)) {
    throw new Error('Source tree manifest.json is missing a siteId');
  }

  return parsed as Manifest;
}

/** Sorts object keys at every level so identical manifests serialise to identical bytes. */
function sortJsonValue(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(sortJsonValue);
  }

  if (value instanceof Date) {
    return value;
  }

  if (value !== null && typeof value === 'object') {
    const source = value as Record<string, unknown>;
    const sorted: Record<string, unknown> = {};

    for (const key of Object.keys(source).sort()) {
      if (source[key] === undefined) {
        continue;
      }

      setOwn(sorted, key, sortJsonValue(source[key]));
    }

    return sorted;
  }

  return value;
}

/** True when every surrogate is part of a valid pair, i.e. the string is well-formed UTF-16. */
function isWellFormedUtf16(value: string): boolean {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);

    if (code >= 0xd800 && code <= 0xdbff) {
      const next = value.charCodeAt(index + 1);

      if (!(next >= 0xdc00 && next <= 0xdfff)) {
        return false;
      }

      index += 1;
    } else if (code >= 0xdc00 && code <= 0xdfff) {
      return false;
    }
  }

  return true;
}
