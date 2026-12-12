// src/core/services/themePalette.ts

import type { ThemeManifest } from '@/core/types';

/** What a theme can show about itself without a preview image: its default colours and fonts. */
export interface ThemePalette {
  swatches: string[];
  background: string;
  headingColor: string;
  headingFontName?: string;
  bodyFontName?: string;
}

interface SchemaProperty {
  format?: string;
  default?: unknown;
  enum?: unknown[];
  enumNames?: unknown[];
}

const HEX_COLOUR = /^#(?:[0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i;
const HEADING_COLOUR_KEYS = ['--color-headings', '--color-heading', '--color-text'];
const HEADING_FONT_KEYS = ['--font-headings', '--font-display'];
const BODY_FONT_KEYS = ['--font-body'];

function fontName(property: SchemaProperty | undefined): string | undefined {
  if (!property || !Array.isArray(property.enum) || !Array.isArray(property.enumNames)) return undefined;
  const index = property.enum.indexOf(property.default);
  const name = index === -1 ? undefined : property.enumNames[index];
  return typeof name === 'string' ? name : undefined;
}

/** Reads a theme's default colours and font names from its `appearanceSchema`. */
export function buildThemePalette(manifest: ThemeManifest): ThemePalette {
  const properties = (manifest.appearanceSchema?.properties ?? {}) as Record<string, SchemaProperty>;

  const colourOf = (key: string): string | undefined => {
    const value = properties[key]?.default;
    return typeof value === 'string' && HEX_COLOUR.test(value) ? value : undefined;
  };

  const swatches = Object.entries(properties)
    .filter(([, property]) => property.format === 'color')
    .map(([, property]) => property.default)
    .filter((value): value is string => typeof value === 'string' && HEX_COLOUR.test(value));

  const headingColor = HEADING_COLOUR_KEYS.map(colourOf).find(Boolean) ?? '#18181b';
  const headingFontName = HEADING_FONT_KEYS.map((key) => fontName(properties[key])).find(Boolean);
  const bodyFontName = BODY_FONT_KEYS.map((key) => fontName(properties[key])).find(Boolean);

  return {
    swatches,
    background: colourOf('--color-background') ?? '#ffffff',
    headingColor,
    ...(headingFontName ? { headingFontName } : {}),
    ...(bodyFontName ? { bodyFontName } : {}),
  };
}
