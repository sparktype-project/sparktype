// src/core/services/palette.service.ts

import type { PaletteColor } from '@/core/types';

/**
 * The colours cards offered before themes owned them. Every theme that ships
 * without a `palette` falls back to this list so existing `color="blue"`
 * content keeps its colour.
 *
 * Values are copied from the `--sparktype-callout-<name>-*` variables in
 * `public/themes/sparksite/styles.css`.
 */
export const BUILT_IN_PALETTE: readonly PaletteColor[] = [
  { name: 'white', label: 'White', bg: '#ffffff', fg: '#1f2937', border: '#e5e7eb' },
  { name: 'grey', label: 'Grey', bg: '#f3f4f6', fg: '#1f2937', border: '#d1d5db' },
  { name: 'blue', label: 'Blue', bg: '#e8f1fd', fg: '#123a63', border: '#b6d4f5' },
  { name: 'green', label: 'Green', bg: '#e9f7ef', fg: '#14532d', border: '#b7e4c7' },
  { name: 'yellow', label: 'Yellow', bg: '#fef7dd', fg: '#664d03', border: '#f7e08a' },
  { name: 'red', label: 'Red', bg: '#fdecec', fg: '#7f1d1d', border: '#f5b5b5' },
  { name: 'pink', label: 'Pink', bg: '#fdeef5', fg: '#831843', border: '#f6bcd6' },
  { name: 'purple', label: 'Purple', bg: '#f3edfd', fg: '#4c1d95', border: '#d6c6f5' },
  {
    name: 'accent',
    label: 'Accent',
    bg: 'color-mix(in srgb, var(--color-primary, #0d6efd) 12%, #ffffff)',
    fg: 'color-mix(in srgb, var(--color-primary, #0d6efd) 80%, #000000)',
    border: 'color-mix(in srgb, var(--color-primary, #0d6efd) 40%, #ffffff)',
  },
];

const PALETTE_NAME_PATTERN = /^[a-z0-9-]+$/;
const HEX_COLOR_PATTERN = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i;
const SIX_DIGIT_HEX_PATTERN = /^#[0-9a-f]{6}$/i;

/** True when a value can be used as a palette name and a CSS class suffix. */
export function isPaletteName(value: unknown): value is string {
  return typeof value === 'string' && PALETTE_NAME_PATTERN.test(value);
}

/**
 * Resolve a theme palette and a site's palette entries into the list cards
 * offer. A site entry with a matching name replaces the theme colour in place;
 * a new name is appended as a custom colour. Theme colours whose names are not
 * slugs are dropped, as are site entries with invalid names.
 */
export function mergePalette(
  themePalette: PaletteColor[] | undefined,
  sitePalette: PaletteColor[] | undefined,
): PaletteColor[] {
  const base: readonly PaletteColor[] =
    themePalette && themePalette.length > 0 ? themePalette : BUILT_IN_PALETTE;

  const merged = base
    .filter((color) => isPaletteName(color.name))
    .map((color) => ({ ...color }));

  for (const entry of sitePalette ?? []) {
    if (!isPaletteName(entry.name)) continue;

    const index = merged.findIndex((color) => color.name === entry.name);
    if (index >= 0) {
      merged[index] = { ...entry };
    } else {
      merged.push({ ...entry });
    }
  }

  return merged;
}

function hexToRgb(hex: string): [number, number, number] | null {
  if (!HEX_COLOR_PATTERN.test(hex)) return null;

  const digits =
    hex.length === 4 ? hex.slice(1).split('').map((digit) => digit + digit).join('') : hex.slice(1);

  return [
    parseInt(digits.slice(0, 2), 16),
    parseInt(digits.slice(2, 4), 16),
    parseInt(digits.slice(4, 6), 16),
  ];
}

function toLinear(channel: number): number {
  const value = channel / 255;
  return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
}

function relativeLuminance([red, green, blue]: [number, number, number]): number {
  return 0.2126 * toLinear(red) + 0.7152 * toLinear(green) + 0.0722 * toLinear(blue);
}

function contrastRatio(luminance: number, other: number): number {
  const lighter = Math.max(luminance, other);
  const darker = Math.min(luminance, other);
  return (lighter + 0.05) / (darker + 0.05);
}

/**
 * The text colour with the better WCAG contrast against `bg`: black or white.
 * Falls back to black when `bg` is not a hex colour.
 */
export function contrastText(bg: string): '#000000' | '#ffffff' {
  const rgb = hexToRgb(bg);
  if (!rgb) return '#000000';

  const luminance = relativeLuminance(rgb);
  return contrastRatio(luminance, 1) >= contrastRatio(luminance, 0) ? '#ffffff' : '#000000';
}

/** Darken a hex colour by about 12%, for a border derived from a background. */
export function deriveBorder(bg: string): string {
  const rgb = hexToRgb(bg);
  if (!rgb) return bg;

  const darkened = rgb.map((channel) => Math.round(channel * 0.88));
  return `#${darkened.map((channel) => channel.toString(16).padStart(2, '0')).join('')}`;
}

/**
 * Build a custom colour from the one value an owner picks. Text colour is
 * chosen for contrast and the border is derived from the background. Returns
 * null when the name is not a slug or the background is not `#rrggbb`.
 */
export function makeCustomColor(name: string, label: string, bg: string): PaletteColor | null {
  if (!isPaletteName(name) || !SIX_DIGIT_HEX_PATTERN.test(bg)) return null;

  return {
    name,
    label,
    bg,
    fg: contrastText(bg),
    border: deriveBorder(bg),
  };
}

/** Characters a palette value may use: colour syntax and `var()`/`color-mix()`. */
const CSS_VALUE_CHARSET_PATTERN = /^[A-Za-z0-9 #%,.\-()]+$/;
const VAR_VALUE_PATTERN = /^var\(--[a-z0-9-]+\)$/i;

/**
 * True when a value can safely be written as a CSS custom property value.
 * Accepts hex colours and the two expression forms the built-in palette uses:
 * `var(--name)` and `color-mix(...)`, as long as both are built only from
 * letters, digits, spaces, `#`, `%`, `,`, `.`, `-`, `(` and `)`. Anything with
 * `;`, `{`, `}`, `<`, `>`, quotes or a backslash is rejected, so a value from
 * the site can never break out of the style block.
 */
function isCssColor(value: unknown): boolean {
  if (typeof value !== 'string') return false;
  if (HEX_COLOR_PATTERN.test(value)) return true;
  if (!CSS_VALUE_CHARSET_PATTERN.test(value)) return false;
  if (VAR_VALUE_PATTERN.test(value)) return true;

  return value.toLowerCase().startsWith('color-mix(') && value.endsWith(')');
}

/**
 * Emit one generic colour rule per palette entry. Entries whose name is not a
 * slug or whose values are not a safe colour value are skipped, so a value
 * from the site can never break out of the style block.
 *
 * Each rule also sets the legacy `--sparktype-callout-*` properties. Older
 * custom themes still read those on the element, so their callout colours keep
 * working when the theme predates the palette; current theme CSS reads the
 * generic properties and ignores the legacy ones.
 */
export function paletteCss(palette: PaletteColor[]): string {
  return palette
    .filter(
      (color) =>
        isPaletteName(color.name) &&
        isCssColor(color.bg) &&
        isCssColor(color.fg) &&
        isCssColor(color.border),
    )
    .map((color) => {
      const values = [
        `--sparktype-bg:${color.bg}`,
        `--sparktype-fg:${color.fg}`,
        `--sparktype-border:${color.border}`,
        `--sparktype-callout-bg:${color.bg}`,
        `--sparktype-callout-fg:${color.fg}`,
        `--sparktype-callout-border:${color.border}`,
      ].join(';');

      return `.sparktype-color--${color.name}{${values}}`;
    })
    .join('\n');
}
