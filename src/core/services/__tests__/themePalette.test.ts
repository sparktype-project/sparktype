import sparksite from '../../../../public/themes/sparksite/theme.json';
import sparkdocs from '../../../../public/themes/sparkdocs/theme.json';
import type { ThemeManifest } from '@/core/types';
import { buildThemePalette } from '../themePalette';

describe('buildThemePalette', () => {
  test('takes the swatches, background, heading colour and font names from Sparktype theme', () => {
    const palette = buildThemePalette(sparksite as unknown as ThemeManifest);
    expect(palette.swatches).toEqual(['#f8f9fa', '#212529', '#000000', '#0d6efd']);
    expect(palette.background).toBe('#f8f9fa');
    expect(palette.headingColor).toBe('#000000');
    expect(palette.headingFontName).toBe('Inter');
    expect(palette.bodyFontName).toBe('Gentium Book Plus');
  });

  test('copes with Sparkdocs, which has six colours and differently named options', () => {
    const palette = buildThemePalette(sparkdocs as unknown as ThemeManifest);
    expect(palette.swatches).toEqual(['#ffffff', '#1f2937', '#111827', '#3b82f6', '#e5e7eb', '#ffffff']);
    expect(palette.headingColor).toBe('#111827');
    expect(palette.headingFontName).toBe('Inter (Sans)');
    expect(palette.bodyFontName).toBe('Gentium Book Plus (Serif)');
  });

  test('a theme with no appearance options still gives a usable palette', () => {
    expect(buildThemePalette({ name: 'Bare', version: '1', files: [] } as unknown as ThemeManifest)).toEqual({
      swatches: [],
      background: '#ffffff',
      headingColor: '#18181b',
    });
  });

  test('ignores a colour default that is not a colour', () => {
    const palette = buildThemePalette({
      name: 'x', version: '1', files: [],
      appearanceSchema: { type: 'object', properties: { '--color-primary': { type: 'string', format: 'color', default: 'url(x)' } } },
    } as unknown as ThemeManifest);
    expect(palette.swatches).toEqual([]);
  });
});
