const { readMetadata } = vi.hoisted(() => ({ readMetadata: vi.fn() }));

vi.mock('@/core/services/storage/siteStorage.service', () => ({
  readMetadata,
  writeMetadata: vi.fn(),
  removeMetadata: vi.fn(),
}));
vi.mock('@/core/services/sync/changeBus', () => ({ emitSiteChange: vi.fn() }));
vi.mock('@/core/services/localFileSystem.service', () => ({ runExclusiveForSite: vi.fn() }));

import { getCustomThemeFileBlob } from '../assetStorage.service';

describe('getCustomThemeFileBlob', () => {
  test('returns a stored image as the same bytes, not as text', async () => {
    const image = new Blob([new Uint8Array([0x89, 0x50, 0xff, 0x00])]);
    readMetadata.mockResolvedValue({ journal: { 'images/logo.png': image } });
    expect(await getCustomThemeFileBlob('s1', 'journal', 'images/logo.png')).toBe(image);
  });

  test('wraps a stored string in a Blob', async () => {
    readMetadata.mockResolvedValue({ journal: { 'a.txt': 'hello' } });
    const blob = await getCustomThemeFileBlob('s1', 'journal', 'a.txt');
    expect(await blob?.text()).toBe('hello');
  });

  test('returns null for a file that is not there', async () => {
    readMetadata.mockResolvedValue({ journal: {} });
    expect(await getCustomThemeFileBlob('s1', 'journal', 'missing.png')).toBeNull();
    readMetadata.mockResolvedValue(undefined);
    expect(await getCustomThemeFileBlob('s1', 'journal', 'missing.png')).toBeNull();
  });
});
