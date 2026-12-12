import { useEffect, useState } from 'react';
import type { PaletteColor, ThemeManifest } from '@/core/types';
import { getJsonAsset } from '@/core/services/config/configHelpers.service';
import { mergePalette } from '@/core/services/palette.service';
import { useAppStore } from '@/core/state/useAppStore';

/**
 * Theme palettes already loaded in this session, keyed by theme name. Cards
 * re-render often, so the theme manifest is fetched once rather than per card.
 * An empty array means "theme loaded, no palette", which still falls back to
 * the built-in nine inside `mergePalette`.
 */
const themePaletteCache = new Map<string, PaletteColor[]>();

/**
 * The palette the open site offers its cards: the active theme's palette
 * merged with the site's own entries. Returns the built-in nine until the
 * theme manifest has loaded, so a picker never renders empty.
 */
export function usePalette(siteId: string): PaletteColor[] {
  const site = useAppStore((state) => (siteId ? state.getSiteById(siteId) : undefined));
  const themeName = site?.manifest.theme.name;
  const sitePalette = site?.manifest.theme.palette;
  const [themePalette, setThemePalette] = useState<PaletteColor[] | undefined>(() =>
    themeName ? themePaletteCache.get(themeName) : undefined,
  );

  useEffect(() => {
    if (!themeName) {
      setThemePalette(undefined);
      return;
    }

    const cached = themePaletteCache.get(themeName);

    if (cached) {
      setThemePalette(cached);
      return;
    }

    let cancelled = false;

    getJsonAsset<ThemeManifest>({ siteId }, 'theme', themeName, 'theme.json')
      .then((manifest) => {
        const palette = manifest?.palette ?? [];
        themePaletteCache.set(themeName, palette);

        if (!cancelled) {
          setThemePalette(palette);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setThemePalette([]);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [siteId, themeName]);

  return mergePalette(themePalette, sitePalette);
}
