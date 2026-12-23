import type { RJSFSchema } from '@rjsf/utils';

const { getJsonAssetMock } = vi.hoisted(() => ({
  getJsonAssetMock: vi.fn(),
}));

vi.mock('../configHelpers.service', () => ({
  getJsonAsset: getJsonAssetMock,
}));

import { getMergedThemeDataFieldsForForm, getMergedThemeDataForForm } from '../theme.service';

describe('theme.service', () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal('fetch', fetchMock);
    getJsonAssetMock.mockResolvedValue(null);
  });

  test('maps enumNames to oneOf titles for appearance schema fields', async () => {
    const appearanceSchema = {
      type: 'object',
      properties: {
        headingFont: {
          type: 'string',
          default: 'var(--font-family-inter)',
          enum: ['var(--font-family-inter)', 'var(--font-family-playfair-display)'],
          enumNames: ['Inter', 'Playfair Display'],
        },
      },
    } as unknown as RJSFSchema;

    fetchMock.mockResolvedValue({
      ok: true,
      json: async () => ({ appearanceSchema }),
    });

    const result = await getMergedThemeDataForForm('sparksite', {
      headingFont: 'var(--font-family-playfair-display)',
    });

    expect(result.initialConfig).toEqual({
      headingFont: 'var(--font-family-playfair-display)',
    });
    expect(result.schema?.properties?.headingFont).toEqual(
      expect.objectContaining({
        type: 'string',
        default: 'var(--font-family-inter)',
        oneOf: [
          { const: 'var(--font-family-inter)', title: 'Inter' },
          { const: 'var(--font-family-playfair-display)', title: 'Playfair Display' },
        ],
      })
    );
    expect(result.schema?.properties?.headingFont).not.toHaveProperty('enum');
    expect(result.schema?.properties?.headingFont).not.toHaveProperty('enumNames');
  });

  test('on a theme change, a saved value the new theme does not offer falls back to its default', async () => {
    const appearanceSchema = {
      type: 'object',
      properties: {
        '--font-body': {
          type: 'string',
          default: 'Inter, sans-serif',
          enum: ['Inter, sans-serif', 'Geist, sans-serif'],
        },
        '--color-primary': { type: 'string', format: 'color', default: '#3b82f6' },
      },
    } as unknown as RJSFSchema;

    fetchMock.mockResolvedValue({ ok: true, json: async () => ({ appearanceSchema }) });

    const result = await getMergedThemeDataForForm(
      'sparkdocs',
      { '--font-body': 'var(--font-family-inter)', '--color-primary': '#ff0000' },
      'sparksite',
    );

    // The colour has no list of options, so it carries over. The font value is not in the new list.
    expect(result.initialConfig).toEqual({ '--font-body': 'Inter, sans-serif', '--color-primary': '#ff0000' });
  });

  describe('switching between themes with different defaults', () => {
    const schema = (properties: Record<string, unknown>) => ({ type: 'object', properties });
    const themes: Record<string, unknown> = {
      sparksite: {
        appearanceSchema: schema({ '--color-text': { default: '#111' }, '--color-primary': { default: '#222' } }),
        themeDataSchema: schema({ footer: { default: 'Old footer' }, header: { default: '' } }),
      },
      mine: {
        appearanceSchema: schema({ '--color-text': { default: '#aaa' }, '--color-primary': { default: '#bbb' } }),
        themeDataSchema: schema({ footer: { default: 'New footer' }, header: { default: 'New header' } }),
      },
    };

    beforeEach(() => {
      getJsonAssetMock.mockImplementation(async (_site: unknown, _type: string, name: string) => themes[name] ?? null);
      fetchMock.mockResolvedValue({ ok: false });
    });

    test('settings left at the old default take the new default, and changed ones carry over', async () => {
      const { initialConfig } = await getMergedThemeDataForForm(
        'mine', { '--color-text': '#111', '--color-primary': '#f00' }, 'sparksite', 'site-1',
      );
      expect(initialConfig).toEqual({ '--color-text': '#aaa', '--color-primary': '#f00' });

      const { initialData } = await getMergedThemeDataFieldsForForm(
        'mine', { footer: 'Old footer', header: 'My header' }, 'sparksite', 'site-1',
      );
      expect(initialData).toEqual({ footer: 'New footer', header: 'My header' });
    });

    test('when the old theme cannot be read, everything carries over', async () => {
      const { initialConfig } = await getMergedThemeDataForForm('mine', { '--color-text': '#111' }, 'gone', 'site-1');
      expect(initialConfig).toEqual({ '--color-text': '#111', '--color-primary': '#bbb' });
    });
  });
});
