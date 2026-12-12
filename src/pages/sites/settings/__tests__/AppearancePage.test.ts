import { describe, expect, test } from 'vitest';
import type { PaletteColor } from '@/core/types';
import { mergePalette } from '@/core/services/palette.service';
import { buildSavedTheme } from '../appearanceSave';

const brand: PaletteColor = {
  name: 'brand',
  label: 'Brand',
  bg: '#336699',
  fg: '#ffffff',
  border: '#2d5a87',
};

const white: PaletteColor = {
  name: 'white',
  label: 'White',
  bg: '#ffffff',
  fg: '#1f2937',
  border: '#e5e7eb',
};

const blue: PaletteColor = {
  name: 'blue',
  label: 'Blue',
  bg: '#e8f1fd',
  fg: '#123a63',
  border: '#b6d4f5',
};

describe('buildSavedTheme', () => {
  test('saves the site palette entries in manifest.theme.palette', () => {
    const saved = buildSavedTheme(
      { name: 'sparksite', config: { '--color-primary': '#0d6efd' } },
      'sparksite',
      { '--color-primary': '#ff3366' },
      [brand],
    );

    expect(saved.name).toBe('sparksite');
    expect(saved.config).toEqual({ '--color-primary': '#ff3366' });
    expect(saved.palette).toEqual([brand]);
    expect(JSON.parse(JSON.stringify(saved)).palette).toEqual([brand]);
  });

  test('drops the palette when the site has no entries', () => {
    const saved = buildSavedTheme(
      { name: 'sparksite', config: {}, palette: [brand] },
      'sparksite',
      {},
      [],
    );

    expect(saved.palette).toBeUndefined();
  });

  test('a custom colour survives a theme switch', () => {
    const saved = buildSavedTheme({ name: 'sparksite', config: {} }, 'sparkdocs', {}, [brand]);
    const sparkdocsPalette = [white, blue];
    const resolved = mergePalette(sparkdocsPalette, saved.palette);

    expect(saved.name).toBe('sparkdocs');
    expect(resolved.map((color) => color.name)).toEqual(['white', 'blue', 'brand']);
    expect(resolved.find((color) => color.name === 'brand')?.bg).toBe('#336699');
  });
});
