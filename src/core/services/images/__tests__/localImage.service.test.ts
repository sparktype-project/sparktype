import type { Manifest } from '@/core/types';
import { localImageService } from '../localImage.service';

const {
  saveImageAssetMock,
  getImageAssetMock,
  getCachedDerivativeMock,
  setCachedDerivativeMock,
  getAllCacheKeysMock,
  slugifyMock,
  addImageToRegistryMock,
  addDerivativeToRegistryMock,
  getImageDimensionsMock,
  cropAndResizeImageMock,
} = vi.hoisted(() => ({
  saveImageAssetMock: vi.fn(),
  getImageAssetMock: vi.fn(),
  getCachedDerivativeMock: vi.fn(),
  setCachedDerivativeMock: vi.fn(),
  getAllCacheKeysMock: vi.fn(),
  slugifyMock: vi.fn(),
  addImageToRegistryMock: vi.fn(),
  addDerivativeToRegistryMock: vi.fn(),
  getImageDimensionsMock: vi.fn(),
  cropAndResizeImageMock: vi.fn(),
}));

vi.mock('@/core/services/localFileSystem.service', () => ({
  saveImageAsset: saveImageAssetMock,
  getImageAsset: getImageAssetMock,
}));

vi.mock('../derivativeCache.service', () => ({
  getCachedDerivative: getCachedDerivativeMock,
  setCachedDerivative: setCachedDerivativeMock,
  getAllCacheKeys: getAllCacheKeysMock,
}));

vi.mock('@/core/libraries/utils', () => ({
  slugify: slugifyMock,
}));

vi.mock('../imageRegistry.service', () => ({
  addImageToRegistry: addImageToRegistryMock,
  addDerivativeToRegistry: addDerivativeToRegistryMock,
}));

vi.mock('../imageManipulation.service', () => ({
  getImageDimensions: getImageDimensionsMock,
  cropAndResizeImage: cropAndResizeImageMock,
}));

vi.mock('browser-image-compression', () => ({
  default: vi.fn(async (blob: Blob) => blob),
}));

vi.mock('sonner', () => ({
  toast: {
    error: vi.fn(),
  },
}));

describe('localImage.service', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(Date, 'now').mockReturnValue(1700000000000);
    slugifyMock.mockImplementation((value: string) => value.toLowerCase().replace(/\s+/g, '-'));
    getImageDimensionsMock.mockResolvedValue({ width: 640, height: 480 });
    cropAndResizeImageMock.mockResolvedValue(new Blob(['processed'], { type: 'image/jpeg' }));
    getCachedDerivativeMock.mockResolvedValue(null);
    getImageAssetMock.mockResolvedValue(new Blob(['source'], { type: 'image/jpeg' }));
    URL.createObjectURL = vi.fn(() => 'blob:preview');
  });

  test('uploads local images into assets/originals and records registry metadata', async () => {
    const file = new File(['image'], 'Hero Banner.jpg', { type: 'image/jpeg' });

    const ref = await localImageService.upload(file, 'site-1');

    expect(ref).toEqual({
      serviceId: 'local',
      src: 'assets/originals/1700000000000-hero-banner.jpg',
      alt: 'Hero Banner.jpg',
      width: 640,
      height: 480,
    });
    expect(saveImageAssetMock).toHaveBeenCalledWith(
      'site-1',
      'assets/originals/1700000000000-hero-banner.jpg',
      expect.any(Blob)
    );
    expect(addImageToRegistryMock).toHaveBeenCalledWith(
      'site-1',
      'assets/originals/1700000000000-hero-banner.jpg',
      expect.objectContaining({
        sizeBytes: file.size,
        width: 640,
        height: 480,
      })
    );
  });

  test('returns export paths for originals and derivatives', async () => {
    const manifest: Manifest = {
      siteId: 'site-1',
      generatorVersion: '1.0.0',
      title: 'Fixture Site',
      description: 'Fixture description',
      structure: [],
      theme: { name: 'starter', config: {} },
    };

    await expect(
      localImageService.getDisplayUrl(manifest, { serviceId: 'local', src: 'assets/originals/icon.svg' }, {}, true)
    ).resolves.toBe('/_site/assets/originals/icon.svg');

    await expect(
      localImageService.getDisplayUrl(
        manifest,
        { serviceId: 'local', src: 'assets/originals/photo.jpg' },
        { width: 300, height: 200, crop: 'fill', gravity: 'north' },
        true
      )
    ).resolves.toBe('/_site/assets/derivatives/photo_w300_h200_c-fill_g-north.jpg');
  });

  test('returns preview blob urls for original and cached derivative images', async () => {
    const manifest: Manifest = {
      siteId: 'site-1',
      generatorVersion: '1.0.0',
      title: 'Fixture Site',
      description: 'Fixture description',
      structure: [],
      theme: { name: 'starter', config: {} },
    };
    getCachedDerivativeMock.mockResolvedValueOnce(new Blob(['cached'], { type: 'image/jpeg' }));

    await expect(
      localImageService.getDisplayUrl(
        manifest,
        { serviceId: 'local', src: 'assets/originals/photo.jpg' },
        {},
        false,
        false,
        true
      )
    ).resolves.toBe('blob:preview');

    await expect(
      localImageService.getDisplayUrl(
        manifest,
        { serviceId: 'local', src: 'assets/originals/photo.jpg' },
        { width: 300, height: 200 },
        false
      )
    ).resolves.toBe('blob:preview');
  });

  test('exports originals under _site/assets/originals and cached derivatives under _site/assets/derivatives', async () => {
    getAllCacheKeysMock.mockResolvedValue([
      'site-1/assets/derivatives/photo_w300_h200_c-scale_g-center.jpg',
    ]);
    getCachedDerivativeMock.mockResolvedValue(new Blob(['derivative'], { type: 'image/jpeg' }));

    const assets = await localImageService.getExportableAssets('site-1', [
      { serviceId: 'local', src: 'assets/originals/photo.jpg' },
    ]);

    expect(assets).toEqual([
      { path: '_site/assets/originals/photo.jpg', data: expect.any(Blob) },
      { path: '_site/assets/derivatives/photo_w300_h200_c-scale_g-center.jpg', data: expect.any(Blob) },
    ]);
  });

  test('ignores resized copies made before transparency was kept', async () => {
    const manifest = { siteId: 'site-1', theme: { name: 'starter', config: {} }, structure: [] } as unknown as Manifest;
    const url = await localImageService.getDisplayUrl(
      manifest, { serviceId: 'local', src: 'assets/originals/logo.png' }, { width: 300 }, true,
    );
    const current = url.replace('/_site/', 'site-1/');
    const stale = 'site-1/assets/derivatives/logo_w300_hauto_c-scale_g-center.png';
    expect(current).not.toBe(stale);

    getAllCacheKeysMock.mockResolvedValue([stale, current]);
    getCachedDerivativeMock.mockResolvedValue(new Blob(['derivative']));
    const assets = await localImageService.getExportableAssets('site-1', []);
    expect(assets.map((asset) => asset.path)).toEqual([url.slice(1)]);
  });

  test('registers a generated derivative during preview but not during export', async () => {
    const manifest: Manifest = {
      siteId: 'site-1',
      generatorVersion: '1.0.0',
      title: 'Fixture Site',
      description: 'Fixture description',
      structure: [],
      theme: { name: 'starter', config: {} },
    };
    const ref = { serviceId: 'local', src: 'assets/originals/photo.jpg' };
    const options = { width: 300, height: 200 };

    await localImageService.getDisplayUrl(manifest, ref, options, true);
    expect(setCachedDerivativeMock).toHaveBeenCalledTimes(1);
    expect(addDerivativeToRegistryMock).not.toHaveBeenCalled();

    await localImageService.getDisplayUrl(manifest, ref, options, false);
    expect(setCachedDerivativeMock).toHaveBeenCalledTimes(2);
    expect(addDerivativeToRegistryMock).toHaveBeenCalledWith(
      'site-1',
      'assets/originals/photo.jpg',
      'assets/derivatives/photo_w300_h200_c-scale_g-center.jpg',
    );
  });
});
