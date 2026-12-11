// src/core/services/themePreview.ts

import type { ThemeManifest } from '@/core/types';
import { getJsonAsset, isCoreTheme } from './config/configHelpers.service';
import { getAllCustomThemeFiles } from './assetStorage.service';
import { buildThemePalette, type ThemePalette } from './themePalette';

export interface ThemePreview {
  palette: ThemePalette;
  /** Where the image can be loaded from, when the theme has one. */
  thumbnailUrl?: string;
  /** Gives back the temporary address made for an uploaded theme's image. Call it when done. */
  dispose: () => void;
}

/**
 * What the picker and the Theme page show for a theme: its palette, and its thumbnail when it has
 * one. A bundled theme's image is a file under /themes; an uploaded theme's image is read from
 * storage and shown through a temporary address.
 */
export async function loadThemePreview(siteId: string, themeId: string): Promise<ThemePreview | null> {
  const manifest = await getJsonAsset<ThemeManifest>({ siteId }, 'theme', themeId, 'theme.json');
  if (!manifest) return null;

  const palette = buildThemePalette(manifest);
  const thumbnail = typeof manifest.thumbnail === 'string' ? manifest.thumbnail.replace(/^\/+/, '') : undefined;
  let thumbnailUrl: string | undefined;
  let dispose = () => {};

  if (thumbnail) {
    if (isCoreTheme(themeId)) {
      thumbnailUrl = `/themes/${themeId}/${thumbnail}`;
    } else {
      const content = (await getAllCustomThemeFiles(siteId, themeId))[thumbnail];
      if (content instanceof Blob) {
        const url = URL.createObjectURL(content);
        thumbnailUrl = url;
        dispose = () => URL.revokeObjectURL(url);
      }
    }
  }

  return { palette, thumbnailUrl, dispose };
}
