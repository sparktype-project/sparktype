import { afterEach, describe, expect, test, vi } from 'vitest';
import { createElement } from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import type { ReactNodeViewProps } from '@tiptap/react';
import type { LocalSiteData, PaletteColor, ThemeManifest } from '@/core/types';
import { getJsonAsset } from '@/core/services/config/configHelpers.service';
import { BUILT_IN_PALETTE } from '@/core/services/palette.service';
import { useAppStore } from '@/core/state/useAppStore';

vi.mock('@/core/services/config/configHelpers.service', () => ({
  getJsonAsset: vi.fn(),
}));

import { CalloutNodeView } from '../Callout';
import { usePalette } from '../usePalette';

const brand: PaletteColor = {
  name: 'brand',
  label: 'Brand',
  bg: '#336699',
  fg: '#ffffff',
  border: '#2d5a87',
};

function siteWith(themeName: string, palette?: PaletteColor[]): LocalSiteData {
  return {
    siteId: 'site-1',
    manifest: {
      siteId: 'site-1',
      generatorVersion: '1',
      title: 'Test site',
      description: '',
      theme: { name: themeName, config: {}, palette },
      structure: [],
    },
  } as unknown as LocalSiteData;
}

function themeManifest(palette?: PaletteColor[]): ThemeManifest {
  return {
    name: 'Test theme',
    version: '1.0.0',
    files: [],
    palette,
  };
}

function Probe({ siteId }: { siteId: string }) {
  const palette = usePalette(siteId);

  return createElement(
    'ul',
    null,
    palette.map((color) => createElement('li', { key: color.name }, color.name)),
  );
}

function colourNames() {
  return screen.getAllByRole('listitem').map((item) => item.textContent);
}

afterEach(() => {
  useAppStore.setState({ sites: [] });
  vi.mocked(getJsonAsset).mockReset();
});

describe('usePalette', () => {
  test('falls back to the built-in nine when the theme has no palette', async () => {
    useAppStore.setState({ sites: [siteWith('theme-without-palette')] });
    vi.mocked(getJsonAsset).mockResolvedValue(themeManifest(undefined));

    render(createElement(Probe, { siteId: 'site-1' }));

    await waitFor(() => expect(getJsonAsset).toHaveBeenCalled());
    expect(colourNames()).toEqual(BUILT_IN_PALETTE.map((color) => color.name));
  });

  test('returns the theme palette plus the site custom colour', async () => {
    const themePalette: PaletteColor[] = [
      { name: 'white', label: 'White', bg: '#ffffff', fg: '#1f2937', border: '#e5e7eb' },
      { name: 'blue', label: 'Blue', bg: '#e8f1fd', fg: '#123a63', border: '#b6d4f5' },
    ];
    useAppStore.setState({ sites: [siteWith('theme-with-palette', [brand])] });
    vi.mocked(getJsonAsset).mockResolvedValue(themeManifest(themePalette));

    render(createElement(Probe, { siteId: 'site-1' }));

    await waitFor(() => expect(colourNames()).toEqual(['white', 'blue', 'brand']));
  });

  test('a callout colour outside the palette shows no selected swatch and does not throw', async () => {
    useAppStore.setState({ sites: [siteWith('theme-blue-only')] });
    vi.mocked(getJsonAsset).mockResolvedValue(
      themeManifest([
        { name: 'blue', label: 'Blue', bg: '#e8f1fd', fg: '#123a63', border: '#b6d4f5' },
      ]),
    );

    const props = {
      node: { attrs: { color: 'chartreuse', emoji: '💡' } },
      updateAttributes: vi.fn(),
      selected: true,
      extension: { options: { siteId: 'site-1' } },
    } as unknown as ReactNodeViewProps<HTMLDivElement>;

    render(createElement(CalloutNodeView, props));

    await waitFor(() => expect(getJsonAsset).toHaveBeenCalled());
    expect(screen.getByRole('group', { name: 'Background' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { pressed: true })).not.toBeInTheDocument();
  });
});
