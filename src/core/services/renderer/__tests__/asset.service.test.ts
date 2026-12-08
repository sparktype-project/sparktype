import type { PaletteColor } from '@/core/types';
import { mergePalette } from '@/core/services/palette.service';
import { generateStyleOverrides } from '../asset.service';

const brand: PaletteColor = {
  name: 'brand',
  label: 'Brand',
  bg: '#336699',
  fg: '#ffffff',
  border: '#2d5a87',
};

describe('generateStyleOverrides', () => {
  test('preserves CSS custom property keys from theme config', () => {
    const css = generateStyleOverrides({
      '--font-body': '"Gentium Book Plus", Georgia, serif',
      '--color-primary': '#ff3366',
    });

    expect(css).toContain('--font-body: "Gentium Book Plus", Georgia, serif;');
    expect(css).toContain('--color-primary: #ff3366;');
    expect(css).not.toContain('----font-body');
    expect(css).not.toContain('----color-primary');
  });

  test('adds a custom property prefix for legacy plain keys', () => {
    const css = generateStyleOverrides({
      accent_color: '#0d6efd',
    });

    expect(css).toContain('--accent-color: #0d6efd;');
  });

  test('appends palette colour rules inside the style block', () => {
    const css = generateStyleOverrides({ '--color-primary': '#ff3366' }, [brand]);

    expect(css).toContain('<style id="signum-style-overrides">');
    expect(css).toContain('--color-primary: #ff3366;');
    expect(css).toContain('.sparktype-color--brand{');
  });

  test('a hostile palette value cannot break out of the style block', () => {
    const css = generateStyleOverrides({}, [
      brand,
      {
        name: 'brand',
        label: 'Brand',
        bg: 'red;}</style><script>alert(1)</script>',
        fg: '#ffffff',
        border: '#2d5a87',
      },
    ]);

    expect(css).not.toContain('<script');
    expect(css.match(/<\/style>/g)).toHaveLength(1);
    expect(css.endsWith('</style>')).toBe(true);
  });

  test('leaves the output unchanged when no palette is passed', () => {
    const config = { '--color-primary': '#ff3366' };

    expect(generateStyleOverrides(config)).toBe(generateStyleOverrides(config, undefined));
    expect(generateStyleOverrides(config)).toBe(
      '<style id="signum-style-overrides">\n:root {\n  --color-primary: #ff3366;\n}\n</style>',
    );
  });

  test('still emits the block when only a palette is passed', () => {
    const css = generateStyleOverrides({}, [brand]);

    expect(css).toContain('<style id="signum-style-overrides">');
    expect(css).toContain('.sparktype-color--brand{');
  });

  test('falls back to the built-in nine when neither the theme nor the site has a palette', () => {
    const css = generateStyleOverrides({}, mergePalette(undefined, undefined));

    expect(css).toContain('.sparktype-color--blue{');
    expect(css).toContain('.sparktype-color--accent{');
    expect(css).toContain('--sparktype-bg:#e8f1fd');
  });
});
