// src/core/services/renderer/themeStylesheets.ts

import type { ThemeManifest } from '@/core/types';
import {
  getThemeAssetBytes,
  getThemeAssetContent,
  isCoreTheme,
} from '@/core/services/config/configHelpers.service';
import type { RenderOptions } from './render.types';

/**
 * Stylesheet addresses for a page's `<head>`.
 *
 * An export links the published files, and a built-in theme is served by the app, so both have a
 * real address. An imported theme exists only in browser storage, so its preview has none: the
 * stylesheet goes into the page as a `data:` URL, along with any theme files it refers to. A
 * `blob:` URL would not do, because the preview frame is sandboxed and cannot read the app's blobs.
 */

type Site = { siteId: string };
type Stylesheet = NonNullable<ThemeManifest['stylesheets']>[number];

const MIME_TYPES: Record<string, string> = {
  woff2: 'font/woff2',
  woff: 'font/woff',
  ttf: 'font/ttf',
  otf: 'font/otf',
  svg: 'image/svg+xml',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
};

function toBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary);
}

/** The theme file a CSS reference points at, or null when it is not a file in the theme. */
function resolveThemePath(fromFile: string, reference: string): string | null {
  if (!reference || /^(?:[a-z][a-z0-9+.-]*:|\/|#)/i.test(reference)) return null;
  const segments = fromFile.split('/').slice(0, -1);
  for (const segment of reference.replace(/[?#].*$/, '').split('/')) {
    if (segment === '..') {
      if (segments.length === 0) return null;
      segments.pop();
    } else if (segment && segment !== '.') {
      segments.push(segment);
    }
  }
  return segments.join('/');
}

async function replaceAsync(
  text: string,
  pattern: RegExp,
  replacer: (match: RegExpMatchArray) => Promise<string>,
): Promise<string> {
  const matches = Array.from(text.matchAll(pattern));
  const replacements = await Promise.all(matches.map(replacer));
  let result = '';
  let position = 0;
  matches.forEach((match, index) => {
    result += text.slice(position, match.index) + replacements[index];
    position = match.index! + match[0].length;
  });
  return result + text.slice(position);
}

/** `parents` holds the files being read, so stylesheets that import each other stop. */
async function stylesheetToDataUrl(
  site: Site,
  themeName: string,
  path: string,
  parents: string[] = [],
): Promise<string | null> {
  if (parents.includes(path)) return null;
  const css = await getThemeAssetContent(site, themeName, path);
  if (css === null) return null;

  const embed = async (reference: string): Promise<string | null> => {
    const target = resolveThemePath(path, reference);
    if (!target) return null;
    const extension = target.split('.').pop()?.toLowerCase() ?? '';
    if (extension === 'css') return stylesheetToDataUrl(site, themeName, target, [...parents, path]);

    const blob = await getThemeAssetBytes(site, themeName, target);
    if (!blob) return null;
    const type = MIME_TYPES[extension] ?? (blob.type || 'application/octet-stream');
    return `data:${type};base64,${toBase64(new Uint8Array(await blob.arrayBuffer()))}`;
  };

  let embedded = await replaceAsync(
    css,
    /url\(\s*(?:"([^"]*)"|'([^']*)'|([^"')\s]*))\s*\)/gi,
    async (match) => {
      const url = await embed(match[1] ?? match[2] ?? match[3] ?? '');
      return url ? `url("${url}")` : match[0];
    },
  );
  embedded = await replaceAsync(embedded, /@import\s+(["'])([^"']+)\1/gi, async (match) => {
    const url = await embed(match[2]);
    return url ? `@import "${url}"` : match[0];
  });

  return `data:text/css;charset=utf-8;base64,${toBase64(new TextEncoder().encode(embedded))}`;
}

export async function resolveThemeStylesheets(
  site: Site,
  themeName: string,
  themeManifest: ThemeManifest | null,
  options: RenderOptions,
): Promise<Array<Stylesheet & { href: string }>> {
  const stylesheets: Stylesheet[] = themeManifest?.stylesheets ?? [{ path: 'styles.css', type: 'main' }];

  return Promise.all(stylesheets.map(async (stylesheet) => {
    if (options.isExport) {
      return {
        ...stylesheet,
        href: `${options.relativeAssetPath ?? ''}_site/themes/${themeName}/${stylesheet.path}`,
      };
    }
    const embedded = isCoreTheme(themeName)
      ? null
      : await stylesheetToDataUrl(site, themeName, stylesheet.path);
    return { ...stylesheet, href: embedded ?? `/themes/${themeName}/${stylesheet.path}` };
  }));
}
