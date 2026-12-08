import type { PaletteColor, ThemeConfig } from '@/core/types';

/**
 * The theme block the appearance page saves. Keeps any existing theme fields,
 * writes the chosen theme and config, and stores the site palette entries.
 * Lives outside the page so it can be tested without the page's UI imports.
 */
export function buildSavedTheme(
  current: ThemeConfig,
  name: string,
  config: ThemeConfig['config'],
  sitePalette: PaletteColor[],
): ThemeConfig {
  return {
    ...current,
    name,
    config,
    palette: sitePalette.length > 0 ? sitePalette : undefined,
  };
}
