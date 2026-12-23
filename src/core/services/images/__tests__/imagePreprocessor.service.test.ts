import type { ImageRef, ImageService, LocalSiteData } from '@/core/types';
import { imagePreprocessor } from '../imagePreprocessor.service';
import { getActiveImageService } from '../images.service';

vi.mock('../images.service', () => ({
  getActiveImageService: vi.fn(),
}));

const { themeFiles } = vi.hoisted(() => ({ themeFiles: new Map<string, unknown>() }));

vi.mock('@/core/services/config/configHelpers.service', () => ({
  getThemeAssetContent: vi.fn(async (_site: unknown, theme: string, path: string) => {
    const file = themeFiles.get(`${theme}/${path}`);
    return file === undefined ? null : JSON.stringify(file);
  }),
}));

const mockGetActiveImageService = vi.mocked(getActiveImageService);

function createSiteData(imageRef: ImageRef): LocalSiteData {
  return {
    siteId: 'site-1',
    manifest: {
      siteId: 'site-1',
      generatorVersion: '1.0.0',
      title: 'Test Site',
      description: 'Test description',
      theme: { name: 'default', config: {} },
      structure: [],
    },
    contentFiles: [
      {
        path: 'content/post.md',
        slug: 'post',
        frontmatter: {
          title: 'Post',
          layout: 'page',
          featured_image: imageRef,
        },
        content: 'Hello world',
      },
    ],
    layoutFiles: [],
    themeFiles: [],
  };
}

function createImageService(): ImageService {
  return {
    id: 'cloudinary',
    name: 'Upload to Cloudinary',
    capabilities: {
      upload: true,
      uploadInteraction: 'provider-widget',
      transforms: true,
      exportMode: 'metadata-only',
      importMode: 'metadata-only',
      videoUpload: true,
    },
    upload: vi.fn(),
    getDisplayUrl: vi.fn(async (_manifest, ref, options) => `preview:${ref.src}:${options.width ?? 'auto'}x${options.height ?? 'auto'}`),
    getExportableAssets: vi.fn(),
  };
}

describe('imagePreprocessor', () => {
  beforeEach(() => {
    themeFiles.clear();
    imagePreprocessor.getProcessedImages().clear();
    mockGetActiveImageService.mockReturnValue(createImageService());
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  test('refreshes cached presets when an image field changes to a different source', async () => {
    await imagePreprocessor.preprocessImages(
      createSiteData({
        serviceId: 'cloudinary',
        src: 'images/first',
        providerData: {
          secureUrl: 'https://res.cloudinary.com/demo/image/upload/v1/images/first.jpg',
          version: 1,
        },
      }),
      false
    );

    expect(
      imagePreprocessor.getProcessedImageUrl('site-1', 'content/post.md', 'featured_image', 'thumbnail')
    ).toContain('images/first');

    await imagePreprocessor.preprocessImages(
      createSiteData({
        serviceId: 'cloudinary',
        src: 'images/second',
        providerData: {
          secureUrl: 'https://res.cloudinary.com/demo/image/upload/v2/images/second.jpg',
          version: 2,
        },
      }),
      false
    );

    expect(
      imagePreprocessor.getProcessedImageUrl('site-1', 'content/post.md', 'featured_image', 'thumbnail')
    ).toContain('images/second');
  });

  describe('image sizes defined by the theme', () => {
    const ref = { serviceId: 'cloudinary', src: 'pic' } as ImageRef;
    const url = (preset: string) =>
      imagePreprocessor.getProcessedImageUrl('site-1', 'content/post.md', 'featured_image', preset);

    test('uses sizes from theme.json and layout.json, the layout winning', async () => {
      themeFiles.set('default/theme.json', {
        image_presets: { cover: { width: 420, height: 630 }, thumbnail: { width: 600, height: 400 }, both: { width: 1 } },
      });
      themeFiles.set('default/layouts/page/layout.json', { image_presets: { both: { width: 2 }, inset: { width: 90 } } });

      await imagePreprocessor.preprocessImages(createSiteData(ref), false);

      expect(url('cover')).toBe('preview:pic:420x630');
      expect(url('thumbnail')).toBe('preview:pic:600x400');
      expect(url('both')).toBe('preview:pic:2xauto');
      expect(url('inset')).toBe('preview:pic:90xauto');
      expect(url('full')).toBe('preview:pic:800xauto');
    });

    test('switching theme replaces sizes of the same name and drops ones the new theme lacks', async () => {
      themeFiles.set('default/theme.json', { image_presets: { cover: { width: 420 }, old: { width: 5 } } });
      themeFiles.set('other/theme.json', { image_presets: { cover: { width: 99 } } });
      const site = createSiteData(ref);

      await imagePreprocessor.preprocessImages(site, false);
      site.manifest.theme = { name: 'other', config: {} };
      await imagePreprocessor.preprocessImages(site, false);

      expect(url('cover')).toBe('preview:pic:99xauto');
      expect(url('old')).toBeNull();
    });

    test('an unchanged image is not processed twice', async () => {
      themeFiles.set('default/theme.json', { image_presets: { cover: { width: 420 } } });
      const service = createImageService();
      mockGetActiveImageService.mockReturnValue(service);
      await imagePreprocessor.preprocessImages(createSiteData(ref), false);
      const calls = vi.mocked(service.getDisplayUrl).mock.calls.length;
      await imagePreprocessor.preprocessImages(createSiteData(ref), false);
      expect(service.getDisplayUrl).toHaveBeenCalledTimes(calls);
    });

    test('a broken theme.json leaves the built-in sizes working', async () => {
      themeFiles.set('default/theme.json', 'not an object');
      await imagePreprocessor.preprocessImages(createSiteData(ref), false);
      expect(url('thumbnail')).toBe('preview:pic:300x200');
    });
  });
});
