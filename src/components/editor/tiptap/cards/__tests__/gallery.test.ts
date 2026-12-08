import { afterEach, describe, expect, test, vi } from 'vitest';
import { Editor } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { Markdown } from '@tiptap/markdown';
import { remark } from 'remark';
import remarkDirective from 'remark-directive';
import remarkRehype from 'remark-rehype';
import rehypeStringify from 'rehype-stringify';
import type { ImageService, LocalSiteData, ParsedMarkdownFile } from '@/core/types';
import { renderMarkdownToHtml } from '@/core/services/renderer/markdownPipeline';
import { remarkSparktypeCards } from '@/core/services/renderer/cardDirectives';
import { galleryRows } from '@/core/services/renderer/galleryRows';
import '@/core/services/renderer/cardHandlers/gallery';
import { SparktypeImage } from '../../extensions/SparktypeImage';
import { NODE_NAMES } from '../../constants';
import { GALLERY_MAX_IMAGES, GALLERY_MAX_PER_ROW } from '../constants';
import { getCardExtensions } from '../index';
import { getCards } from '../cardRegistry';
import { Gallery } from '../Gallery';
import {
  appendGalleryImages,
  galleryOverflowMessage,
  moveGalleryImage,
  planGalleryInsert,
  serializeGallery,
  type GalleryImage,
} from '../galleryImages';

const editors: Editor[] = [];

function createEditor(markdown = '') {
  const editor = new Editor({
    element: document.createElement('div'),
    extensions: [
      StarterKit.configure({ codeBlock: false, link: false, underline: false }),
      Markdown,
      SparktypeImage,
      Gallery,
    ],
    content: markdown,
    contentType: 'markdown',
  });

  editors.push(editor);
  return editor;
}

afterEach(() => {
  while (editors.length > 0) {
    editors.pop()?.destroy();
  }
});

interface JsonBlock {
  type?: string;
  attrs?: Record<string, unknown>;
  content?: JsonBlock[];
  text?: string;
}

function blocks(editor: Editor): JsonBlock[] {
  return (editor.getJSON().content ?? []) as unknown as JsonBlock[];
}

function galleryImages(editor: Editor): GalleryImage[] {
  return (blocks(editor)[0]?.attrs?.images ?? []) as GalleryImage[];
}

function image(src: string): GalleryImage {
  return { src, alt: '', caption: null, imageRef: null };
}

describe('galleryRows', () => {
  test('fills rows left to right, leaving the remainder on the last row', () => {
    expect(galleryRows(0)).toEqual([]);
    expect(galleryRows(1)).toEqual([1]);
    expect(galleryRows(4)).toEqual([3, 1]);
    expect(galleryRows(7)).toEqual([3, 3, 1]);
    expect(galleryRows(9)).toEqual([3, 3, 3]);
  });

  test('never puts more than GALLERY_MAX_PER_ROW on a row', () => {
    for (let count = 0; count <= GALLERY_MAX_IMAGES; count += 1) {
      expect(galleryRows(count).every((row) => row <= GALLERY_MAX_PER_ROW)).toBe(true);
    }

    expect(galleryRows(5, 2)).toEqual([2, 2, 1]);
  });
});

describe('gallery card markdown', () => {
  test('round-trips three images with per-image captions', () => {
    const source = [
      ':::gallery',
      '![One](assets/originals/one.jpg "First photo")',
      '![Two](assets/originals/two.png)',
      '![Three](assets/originals/three.webp "Third photo")',
      ':::',
    ].join('\n');
    const editor = createEditor(source);

    expect(editor.getMarkdown()).toBe(source);
    expect(galleryImages(editor)).toEqual([
      {
        src: 'assets/originals/one.jpg',
        alt: 'One',
        caption: 'First photo',
        imageRef: { serviceId: 'local', src: 'assets/originals/one.jpg', alt: 'One' },
      },
      {
        src: 'assets/originals/two.png',
        alt: 'Two',
        caption: null,
        imageRef: { serviceId: 'local', src: 'assets/originals/two.png', alt: 'Two' },
      },
      {
        src: 'assets/originals/three.webp',
        alt: 'Three',
        caption: 'Third photo',
        imageRef: { serviceId: 'local', src: 'assets/originals/three.webp', alt: 'Three' },
      },
    ]);
  });

  test('round-trips a one-image gallery', () => {
    const source = ':::gallery\n![Only](assets/originals/only.jpg)\n:::';

    expect(createEditor(source).getMarkdown()).toBe(source);
  });

  test('round-trips a wide gallery and keeps a regular gallery unwrapped', () => {
    const wide = ':::gallery{width="wide"}\n![One](assets/originals/one.jpg)\n:::';
    const regular = ':::gallery\n![One](assets/originals/one.jpg)\n:::';

    expect(createEditor(wide).getMarkdown()).toBe(wide);
    expect(createEditor(regular).getMarkdown()).toBe(regular);
  });

  test('normalizes an unknown gallery width to regular', () => {
    const editor = createEditor(
      ':::gallery{width="bogus"}\n![One](assets/originals/one.jpg)\n:::',
    );

    expect(blocks(editor)[0]?.attrs?.width).toBe('regular');
    expect(editor.getMarkdown()).toBe(':::gallery\n![One](assets/originals/one.jpg)\n:::');
  });

  test('an empty gallery serializes to an empty string', () => {
    const editor = createEditor();
    editor.commands.setContent({
      type: 'doc',
      content: [{ type: NODE_NAMES.gallery, attrs: { images: [], caption: null } }],
    });

    expect(editor.getMarkdown().trim()).toBe('');
  });

  test('keeps the gallery caption line and special characters round-trip', () => {
    const source = [
      ':::gallery',
      '![café \\] 日本](assets/originals/one.jpg "He said \\"hi\\" & {x} 💡")',
      '![Two](assets/originals/two.png)',
      'A caption with "quotes" & an ampersand — café',
      ':::',
    ].join('\n');
    const editor = createEditor(source);

    expect(editor.getMarkdown()).toBe(source);
    expect(blocks(editor)[0]?.attrs?.caption).toBe('A caption with "quotes" & an ampersand — café');
  });

  test('drops images beyond the limit on parse, so the node never holds more than 9', () => {
    const lines = Array.from(
      { length: GALLERY_MAX_IMAGES + 2 },
      (_value, index) => `![Image ${index + 1}](assets/originals/image-${index + 1}.jpg)`,
    );
    const editor = createEditor(`:::gallery\n${lines.join('\n')}\n:::`);

    expect(galleryImages(editor)).toHaveLength(GALLERY_MAX_IMAGES);
    expect(editor.getMarkdown()).not.toContain('image-10.jpg');
  });

  test('inserting past the limit drops the extras and reports how many', () => {
    const existing = Array.from({ length: GALLERY_MAX_IMAGES - 1 }, (_value, index) =>
      image(`assets/originals/existing-${index + 1}.jpg`),
    );

    const result = appendGalleryImages(existing, [
      image('assets/originals/new-1.jpg'),
      image('assets/originals/new-2.jpg'),
    ]);

    expect(result.images).toHaveLength(GALLERY_MAX_IMAGES);
    expect(result.images.at(-1)?.src).toBe('assets/originals/new-1.jpg');
    expect(result.dropped).toBe(1);
    expect(galleryOverflowMessage(result.dropped)).toContain('9');
    expect(galleryOverflowMessage(2)).toContain('2');
    expect(galleryOverflowMessage(1)).toBe('A gallery holds up to 9 images. 1 image was not added.');
    expect(galleryOverflowMessage(2)).toBe('A gallery holds up to 9 images. 2 images were not added.');
  });

  test('appending seven images to three existing ones accepts six and reports one', () => {
    const existing = [image('a.jpg'), image('b.jpg'), image('c.jpg')];
    const incoming = Array.from({ length: 7 }, (_value, index) => image(`new-${index + 1}.jpg`));

    const result = appendGalleryImages(existing, incoming);

    expect(result.images).toHaveLength(9);
    expect(result.accepted).toHaveLength(6);
    expect(result.dropped).toBe(1);
  });

  test('planning an insert accepts only the room that is left', () => {
    expect(planGalleryInsert(3, 7)).toEqual({ acceptedCount: 6, dropped: 1 });
    expect(planGalleryInsert(0, 4)).toEqual({ acceptedCount: 4, dropped: 0 });
    expect(planGalleryInsert(9, 2)).toEqual({ acceptedCount: 0, dropped: 2 });
    expect(planGalleryInsert(0, 12)).toEqual({ acceptedCount: 9, dropped: 3 });
  });

  test('moving an image reorders it and ignores invalid moves', () => {
    const images = [image('a.jpg'), image('b.jpg'), image('c.jpg')];

    expect(moveGalleryImage(images, 0, 2).map((entry) => entry.src)).toEqual([
      'b.jpg',
      'c.jpg',
      'a.jpg',
    ]);
    expect(moveGalleryImage(images, 2, 0).map((entry) => entry.src)).toEqual([
      'c.jpg',
      'a.jpg',
      'b.jpg',
    ]);
    expect(moveGalleryImage(images, 1, 1)).toBe(images);
    expect(moveGalleryImage(images, -1, 2)).toBe(images);
    expect(moveGalleryImage(images, 0, 3)).toBe(images);
  });

  test('never serializes an unfinished blob preview', () => {
    expect(
      serializeGallery({
        images: [{ src: 'blob:preview', alt: 'Preview', caption: null, imageRef: null }],
        caption: null,
      }),
    ).toBe('');
  });
});

describe('gallery registration', () => {
  test('the slash menu lists a gallery card under Media', () => {
    const card = getCards().find((entry) => entry.id === 'gallery');

    expect(card?.group).toBe('media');
    expect(card?.keywords).toContain('gallery');
  });

  test('getCardExtensions includes the gallery node', () => {
    expect(getCardExtensions().map((extension) => extension.name)).toContain(NODE_NAMES.gallery);
  });
});

async function renderDirectives(markdown: string): Promise<string> {
  const result = await remark()
    .use(remarkDirective)
    .use(remarkSparktypeCards)
    .use(remarkRehype, { allowDangerousHtml: true })
    .use(rehypeStringify, { allowDangerousHtml: true })
    .process(markdown);

  return String(result).trim();
}

function pipelineInput(markdownContent: string, imageService: ImageService) {
  return {
    markdownContent,
    siteData: { siteId: 'site-1', manifest: {} } as unknown as LocalSiteData,
    contentFile: { path: 'index.md' } as unknown as ParsedMarkdownFile,
    imageService,
    options: { siteRootPath: '/', isExport: false },
  };
}

describe('gallery render handler', () => {
  test('emits one sparktype-gallery-row per computed row', async () => {
    const lines = Array.from({ length: 7 }, (_value, index) => `![Image ${index + 1}](bcc-${index + 1})`);
    const html = await renderDirectives(`:::gallery\n${lines.join('\n')}\n:::`);

    expect(html).toContain('class="sparktype-gallery"');
    expect(html.match(/class="sparktype-gallery-row"/g)).toHaveLength(3);
    expect(html).toContain('alt="Image 7"');
    expect(html).toContain('src="bcc-7"');
  });

  test('renders the gallery caption when the directive has one', async () => {
    const html = await renderDirectives(
      ':::gallery\n![One](bcc-1 "First")\nA shared caption\n:::',
    );

    expect(html).toContain('class="sparktype-gallery__caption"');
    expect(html).toContain('A shared caption');
    expect(html).toContain('title="First"');
  });

  test('the real pipeline keeps gallery classes and does not mistake rows for columns', async () => {
    const html = await renderMarkdownToHtml(
      pipelineInput(
        ':::gallery\n![One](bcc-1)\n![Two](bcc-2)\n![Three](bcc-3)\n![Four](bcc-4)\n:::',
        { id: 'local' } as unknown as ImageService,
      ),
    );

    expect(html).toContain('class="sparktype-gallery"');
    expect(html.match(/class="sparktype-gallery-row"/g)).toHaveLength(2);
    expect(html).not.toContain('column-group');
  });

  test('images inside the gallery still pass through image URL rewriting', async () => {
    const getDisplayUrl = vi
      .fn()
      .mockResolvedValue('https://res.cloudinary.com/demo/image/upload/f_auto/bcc-wf');
    const imageService = { id: 'cloudinary', getDisplayUrl } as unknown as ImageService;

    const html = await renderMarkdownToHtml(
      pipelineInput(':::gallery\n![Uploaded image](bcc-wf)\n:::', imageService),
    );

    expect(getDisplayUrl).toHaveBeenCalled();
    expect(html).toContain('class="sparktype-gallery-row"');
    expect(html).toContain('src="https://res.cloudinary.com/demo/image/upload/f_auto/bcc-wf"');
    expect(html).toContain('alt="Uploaded image"');
  });
});
