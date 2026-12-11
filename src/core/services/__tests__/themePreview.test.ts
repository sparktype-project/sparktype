import sparksite from '../../../../public/themes/sparksite/theme.json';

const { getJsonAsset, getAllCustomThemeFiles } = vi.hoisted(() => ({
  getJsonAsset: vi.fn(),
  getAllCustomThemeFiles: vi.fn(),
}));
vi.mock('../config/configHelpers.service', () => ({
  getJsonAsset,
  isCoreTheme: (path: string) => ['sparksite', 'sparkdocs'].includes(path),
}));
vi.mock('../assetStorage.service', () => ({ getAllCustomThemeFiles }));

import { loadThemePreview } from '../themePreview';

beforeEach(() => {
  getJsonAsset.mockReset();
  getAllCustomThemeFiles.mockReset();
  URL.createObjectURL = vi.fn(() => 'blob:thumb');
  URL.revokeObjectURL = vi.fn();
});

describe('loadThemePreview', () => {
  test('a bundled theme points at its file in /themes and has a palette', async () => {
    getJsonAsset.mockResolvedValue({ ...sparksite, thumbnail: 'thumbnail.png' });
    const preview = await loadThemePreview('site-1', 'sparksite');
    expect(preview?.thumbnailUrl).toBe('/themes/sparksite/thumbnail.png');
    expect(preview?.palette.swatches.length).toBe(4);
  });

  test('a theme with no thumbnail has a palette and no url', async () => {
    const withoutThumbnail: Record<string, unknown> = { ...sparksite };
    delete withoutThumbnail.thumbnail;
    getJsonAsset.mockResolvedValue(withoutThumbnail);
    const preview = await loadThemePreview('site-1', 'sparksite');
    expect(preview?.thumbnailUrl).toBeUndefined();
    expect(preview?.palette.swatches.length).toBe(4);
  });

  test('an uploaded theme shows the image from its stored bytes, and gives it back when done', async () => {
    getJsonAsset.mockResolvedValue({ ...sparksite, thumbnail: 'thumbnail.png' });
    getAllCustomThemeFiles.mockResolvedValue({ 'thumbnail.png': new Blob([new Uint8Array([1, 2, 3])]) });
    const preview = await loadThemePreview('site-1', 'journal');
    expect(preview?.thumbnailUrl).toBe('blob:thumb');
    preview?.dispose();
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:thumb');
  });

  test('an uploaded theme whose thumbnail is missing from storage has no url', async () => {
    getJsonAsset.mockResolvedValue({ ...sparksite, thumbnail: 'thumbnail.png' });
    getAllCustomThemeFiles.mockResolvedValue({});
    expect((await loadThemePreview('site-1', 'journal'))?.thumbnailUrl).toBeUndefined();
  });

  test('an uploaded theme whose thumbnail path starts with a slash is not looked up', async () => {
    getJsonAsset.mockResolvedValue({ ...sparksite, thumbnail: '/thumbnail.png' });
    getAllCustomThemeFiles.mockResolvedValue({ 'thumbnail.png': new Blob([new Uint8Array([1])]), '/thumbnail.png': undefined });
    expect((await loadThemePreview('site-1', 'journal'))?.thumbnailUrl).toBeUndefined();
  });

  test('a theme that cannot be read gives nothing', async () => {
    getJsonAsset.mockResolvedValue(null);
    expect(await loadThemePreview('site-1', 'gone')).toBeNull();
  });
});
