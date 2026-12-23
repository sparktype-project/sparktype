import { describe, expect, test } from 'vitest';
import { validateThemePackage } from '../themeValidation.service';

const theme = (extra: Record<string, string> = {}) => new Map<string, string>(Object.entries({
  'theme.json': JSON.stringify({
    name: 'Mine', version: '1.0.0', layouts: ['page', 'other'],
    files: [{ path: 'base.hbs', type: 'base' }],
    image_presets: { cover: { width: 420 } },
  }),
  'base.hbs': '<html><body>{{{body}}}</body></html>',
  'layouts/page/layout.json': JSON.stringify({ name: 'Page', layoutType: 'page', image_presets: { inset: { width: 9 } } }),
  'layouts/page/index.hbs': '{{{image fieldname="a" preset="cover"}}}{{{image fieldname="a" preset="inset"}}}{{{image fieldname="a" preset="full"}}}',
  'layouts/other/layout.json': JSON.stringify({ name: 'Other', layoutType: 'page' }),
  'layouts/other/index.hbs': '',
  ...extra,
}));
const presetWarnings = async (files: Map<string, string>) =>
  ((await validateThemePackage(files)).warnings ?? []).filter((warning) => warning.includes('image size'));

describe('image size checks', () => {
  test('accepts built-in sizes and ones the theme or the layout defines', async () => {
    expect(await presetWarnings(theme())).toEqual([]);
  });

  test('warns about a size nothing defines, and one that belongs to another layout', async () => {
    const warnings = await presetWarnings(theme({
      'base.hbs': '<html>{{!-- {{{image fieldname="a" preset="commented"}}} --}}{{{image fieldname="logo" preset="huge"}}}{{{body}}}</html>',
      'layouts/other/index.hbs': "{{{image preset='inset' fieldname='a'}}}",
    }));
    expect(warnings).toHaveLength(2);
    expect(warnings[0]).toContain('base.hbs');
    expect(warnings[0]).toContain('"huge"');
    expect(warnings[1]).toContain('layouts/other/index.hbs');
  });
});
