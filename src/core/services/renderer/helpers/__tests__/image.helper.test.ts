import Handlebars from 'handlebars';
import { imageHelper } from '../image.helper';
import type { LocalSiteData } from '@/core/types';

const { getProcessedImageUrlMock } = vi.hoisted(() => ({
  getProcessedImageUrlMock: vi.fn(),
}));

vi.mock('@/core/services/images/imagePreprocessor.service', () => ({
  imagePreprocessor: {
    getProcessedImageUrl: getProcessedImageUrlMock,
    getProcessedImages: vi.fn(() => new Map()),
  },
}));

function createSiteData(): LocalSiteData {
  return {
    siteId: 'test-site',
    manifest: {
      siteId: 'test-site',
      generatorVersion: '1.0.0',
      title: 'Test Site',
      description: 'Test description',
      structure: [],
      theme: {
        name: 'editorial',
        config: {},
      },
    },
    contentFiles: [
      {
        path: 'content/blog/mk.md',
        slug: 'mk',
        frontmatter: {
          title: 'MK',
          layout: 'page',
          featured_image: {
            serviceId: 'cloudinary',
            src: 'mk',
            alt: 'Uploaded image',
          },
        },
        content: '',
      },
    ],
    dataFiles: {},
  };
}

describe('imageHelper', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  test('preserves absolute preprocessed image URLs during export', () => {
    const siteData = createSiteData();
    getProcessedImageUrlMock.mockReturnValue(
      'https://res.cloudinary.com/dhcgic4ld/image/upload/c_fill,g_xy_center,h_256,w_256/f_auto/q_auto/mk'
    );

    const helper = imageHelper(siteData).image;
    const result = helper.call(
      {},
      {
        hash: {
          fieldname: 'featured_image',
          preset: 'thumbnail',
        },
        data: {
          root: {
            contentFile: siteData.contentFiles![0],
            options: {
              isExport: true,
            },
          },
        },
      } as unknown as Handlebars.HelperOptions
    );

    expect(result).toBeInstanceOf(Handlebars.SafeString);
    expect(result.toString()).toContain(
      'src="https://res.cloudinary.com/dhcgic4ld/image/upload/c_fill,g_xy_center,h_256,w_256/f_auto/q_auto/mk"'
    );
    expect(result.toString()).not.toContain('/https://res.cloudinary.com/');
  });

  function renderImage(contentFile: { path: string; slug: string }, hash = {}, root = {}) {
    const siteData = createSiteData();
    siteData.manifest.collectionItems = [
      { collectionId: 'blog', slug: 'mk', path: 'content/blog/mk.md', title: 'MK', url: '' },
    ];
    siteData.manifest.collections = [
      { id: 'blog', name: 'Blog', contentPath: 'content/blog', defaultItemLayout: 'post' },
    ];
    getProcessedImageUrlMock.mockReturnValue('/_site/assets/derivatives/mk.jpg');
    const file = { ...siteData.contentFiles![0], ...contentFile };
    siteData.contentFiles = [file];
    return String(imageHelper(siteData).image.call({}, {
      hash: { fieldname: 'featured_image', ...hash },
      data: { root: { contentFile: file, options: { isExport: true }, ...root } },
    } as unknown as Handlebars.HelperOptions));
  }

  test.each([
    ['page 1 of a listing', { path: 'content/shelf.md', slug: 'shelf' }, {}, '../'],
    ['page 2 of a listing', { path: 'content/shelf.md', slug: 'shelf' }, { pageNumber: 2 }, '../../../'],
    ['a collection item', { path: 'content/blog/mk.md', slug: 'blog/mk' }, {}, '../../'],
    ['a nested page', { path: 'content/about/team.md', slug: 'about/team' }, {}, '../../'],
  ])('points at the asset folder from %s', (_label, file, root, up) => {
    expect(renderImage(file, {}, root)).toContain(`src="${up}_site/assets/derivatives/mk.jpg"`);
  });

  test('escapes alt text and class names', () => {
    document.body.innerHTML = renderImage(
      { path: 'content/shelf.md', slug: 'shelf' },
      { alt: 'A "quoted" <b> & more', class: 'a" onload="x' },
    );
    const img = document.querySelector('img')!;
    expect(img.alt).toBe('A "quoted" <b> & more');
    expect(img.className).toBe('a" onload="x');
    expect(img.hasAttribute('onload')).toBe(false);
  });
});
