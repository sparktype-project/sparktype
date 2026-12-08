// src/core/services/__tests__/palette.service.test.ts

import { describe, expect, it } from 'vitest';
import type { PaletteColor } from '@/core/types';
import {
  BUILT_IN_PALETTE,
  contrastText,
  deriveBorder,
  isPaletteName,
  makeCustomColor,
  mergePalette,
  paletteCss,
} from '../palette.service';

const themePalette = (): PaletteColor[] => [
  { name: 'white', label: 'White', bg: '#ffffff', fg: '#1f2937', border: '#e5e7eb' },
  { name: 'blue', label: 'Blue', bg: '#e8f1fd', fg: '#123a63', border: '#b6d4f5' },
];

describe('isPaletteName', () => {
  it('rejects names that are not lowercase slugs', () => {
    expect(isPaletteName('Brand Blue')).toBe(false);
    expect(isPaletteName('')).toBe(false);
    expect(isPaletteName('../x')).toBe(false);
  });

  it('accepts a lowercase slug', () => {
    expect(isPaletteName('brand-2')).toBe(true);
  });
});

describe('BUILT_IN_PALETTE', () => {
  it('holds the nine current colour names in order', () => {
    expect(BUILT_IN_PALETTE.map((color) => color.name)).toEqual([
      'white',
      'grey',
      'blue',
      'green',
      'yellow',
      'red',
      'pink',
      'purple',
      'accent',
    ]);
  });

  it('uses the values from the sparksite callout variables', () => {
    expect(BUILT_IN_PALETTE.find((color) => color.name === 'blue')).toEqual({
      name: 'blue',
      label: 'Blue',
      bg: '#e8f1fd',
      fg: '#123a63',
      border: '#b6d4f5',
    });
    expect(BUILT_IN_PALETTE.find((color) => color.name === 'accent')?.bg).toContain('color-mix');
  });
});

describe('mergePalette', () => {
  it('falls back to the built-ins when the theme has no palette', () => {
    expect(mergePalette(undefined, undefined)).toEqual(BUILT_IN_PALETTE);
  });

  it('falls back to the built-ins when the theme palette is empty', () => {
    expect(mergePalette([], undefined)).toEqual(BUILT_IN_PALETTE);
  });

  it('replaces a theme colour with a site override at the same index', () => {
    const merged = mergePalette(themePalette(), [
      { name: 'blue', label: 'Blue', bg: '#0000ff', fg: '#ffffff', border: '#0000cc' },
    ]);

    expect(merged.map((color) => color.name)).toEqual(['white', 'blue']);
    expect(merged[1]).toEqual({
      name: 'blue',
      label: 'Blue',
      bg: '#0000ff',
      fg: '#ffffff',
      border: '#0000cc',
    });
  });

  it('appends a site colour whose name is not in the theme', () => {
    const merged = mergePalette(themePalette(), [
      { name: 'brand', label: 'Brand', bg: '#336699', fg: '#ffffff', border: '#2d5a87' },
    ]);

    expect(merged.map((color) => color.name)).toEqual(['white', 'blue', 'brand']);
  });

  it('keeps a site colour across a theme switch that has no matching name', () => {
    const merged = mergePalette(themePalette(), [
      { name: 'brand', label: 'Brand', bg: '#336699', fg: '#ffffff', border: '#2d5a87' },
    ]);

    expect(merged.at(-1)?.bg).toBe('#336699');
  });

  it('drops a site entry whose name is not a slug', () => {
    const merged = mergePalette(themePalette(), [
      { name: 'Brand Blue', label: 'Brand', bg: '#336699', fg: '#ffffff', border: '#2d5a87' },
    ]);

    expect(merged.map((color) => color.name)).toEqual(['white', 'blue']);
  });

  it('does not mutate the arrays it is given', () => {
    const theme = themePalette();
    mergePalette(theme, [
      { name: 'blue', label: 'Blue', bg: '#0000ff', fg: '#ffffff', border: '#0000cc' },
    ]);

    expect(theme[1].bg).toBe('#e8f1fd');
  });
});

describe('contrastText', () => {
  it('picks white text on a black background', () => {
    expect(contrastText('#000000')).toBe('#ffffff');
  });

  it('picks black text on a white background', () => {
    expect(contrastText('#ffffff')).toBe('#000000');
  });

  it('picks white text on a mid blue background', () => {
    expect(contrastText('#336699')).toBe('#ffffff');
  });
});

describe('deriveBorder', () => {
  it('returns a darker hex of the same hue', () => {
    const border = deriveBorder('#336699');

    expect(border).toMatch(/^#[0-9a-f]{6}$/);
    const channels = (hex: string) =>
      [1, 3, 5].map((index) => parseInt(hex.slice(index, index + 2), 16));
    const [br, bg, bb] = channels(border);
    const [r, g, b] = channels('#336699');

    expect(br).toBeLessThan(r);
    expect(bg).toBeLessThan(g);
    expect(bb).toBeLessThan(b);
  });
});

describe('makeCustomColor', () => {
  it('derives a readable text colour from the background', () => {
    expect(makeCustomColor('brand', 'Brand', '#336699')).toEqual({
      name: 'brand',
      label: 'Brand',
      bg: '#336699',
      fg: '#ffffff',
      border: deriveBorder('#336699'),
    });
  });

  it('returns null for a name that is not a slug', () => {
    expect(makeCustomColor('Brand', 'x', '#336699')).toBeNull();
  });

  it('returns null for a background that is not a hex colour', () => {
    expect(makeCustomColor('brand', 'Brand', 'red;}</style>')).toBeNull();
  });
});

describe('paletteCss', () => {
  it('emits one generic rule per valid colour', () => {
    const css = paletteCss([
      { name: 'blue', label: 'Blue', bg: '#e8f1fd', fg: '#123a63', border: '#b6d4f5' },
    ]);

    expect(css).toContain('.sparktype-color--blue{');
    expect(css).toContain('--sparktype-bg:#e8f1fd');
    expect(css).toContain('--sparktype-fg:#123a63');
    expect(css).toContain('--sparktype-border:#b6d4f5');
  });

  it('also sets the legacy callout variables for older custom themes', () => {
    const css = paletteCss([
      { name: 'blue', label: 'Blue', bg: '#e8f1fd', fg: '#123a63', border: '#b6d4f5' },
    ]);

    expect(css).toContain('.sparktype-color--blue{');
    expect(css).toContain('--sparktype-bg:#e8f1fd');
    expect(css).toContain('--sparktype-fg:#123a63');
    expect(css).toContain('--sparktype-border:#b6d4f5');
    expect(css).toContain('--sparktype-callout-bg:#e8f1fd');
    expect(css).toContain('--sparktype-callout-fg:#123a63');
    expect(css).toContain('--sparktype-callout-border:#b6d4f5');
  });

  it('accepts a var() value', () => {
    const css = paletteCss([
      { name: 'brand', label: 'Brand', bg: 'var(--color-primary)', fg: '#ffffff', border: 'var(--color-border)' },
    ]);

    expect(css).toContain('.sparktype-color--brand{');
    expect(css).toContain('--sparktype-bg:var(--color-primary)');
    expect(css).toContain('--sparktype-border:var(--color-border)');
  });

  it('accepts a color-mix() value built from safe tokens', () => {
    const css = paletteCss([
      {
        name: 'accent',
        label: 'Accent',
        bg: 'color-mix(in srgb, var(--color-primary, #0d6efd) 12%, #ffffff)',
        fg: 'color-mix(in srgb, var(--color-primary, #0d6efd) 80%, #000000)',
        border: 'color-mix(in srgb, var(--color-primary, #0d6efd) 40%, #ffffff)',
      },
    ]);

    expect(css).toContain('.sparktype-color--accent{');
    expect(css).toContain('color-mix(in srgb, var(--color-primary, #0d6efd) 12%, #ffffff)');
  });

  it.each([';', '{', '}', '<', '>', '"', "'", '\\'])(
    'omits a value containing the unsafe character %s',
    (character) => {
      const css = paletteCss([
        {
          name: 'brand',
          label: 'Brand',
          bg: `#336699${character}`,
          fg: '#ffffff',
          border: '#2d5a87',
        },
      ]);

      expect(css).toBe('');
    },
  );

  it('omits an entry whose value cannot safely be written to CSS', () => {
    const css = paletteCss([
      { name: 'brand', label: 'Brand', bg: 'red;}</style>', fg: '#ffffff', border: '#2d5a87' },
    ]);

    expect(css).toBe('');
  });

  it('omits an entry whose name is not a slug', () => {
    const css = paletteCss([
      { name: 'Brand Blue', label: 'Brand', bg: '#336699', fg: '#ffffff', border: '#2d5a87' },
    ]);

    expect(css).toBe('');
  });

  it('omits non-string values instead of throwing', () => {
    const entry = { name: 'brand', label: 'Brand', bg: '#336699', fg: '#ffffff', border: '#2d5a87' };
    const palette = [
      { ...entry, bg: null },
      { ...entry, bg: 123 },
      { ...entry, fg: undefined },
      { ...entry, border: undefined },
    ] as unknown as PaletteColor[];

    expect(() => paletteCss(palette)).not.toThrow();
    expect(paletteCss(palette)).toBe('');
  });

  it('skips one malformed entry but keeps a valid one', () => {
    const css = paletteCss([
      { name: 'broken', label: 'Broken', bg: null, fg: '#ffffff', border: '#2d5a87' },
      { name: 'blue', label: 'Blue', bg: '#e8f1fd', fg: '#123a63', border: '#b6d4f5' },
    ] as unknown as PaletteColor[]);

    expect(css).toContain('.sparktype-color--blue{');
    expect(css).not.toContain('.sparktype-color--broken{');
  });
});
