import { beforeEach, describe, expect, test, vi } from 'vitest';
import type { ImageService, LocalSiteData, ParsedMarkdownFile } from '@/core/types';
import { renderMarkdownToHtml } from '../markdownPipeline';
import { sanitizeHtml } from '../sanitize';

const getProcessedMarkdownImageUrlMock = vi.fn();

vi.mock('@/core/services/images/imagePreprocessor.service', () => ({
  imagePreprocessor: {
    preprocessImages: vi.fn().mockResolvedValue(undefined),
    getProcessedImageUrl: vi.fn().mockReturnValue(null),
    getProcessedMarkdownImageUrl: (...args: unknown[]) => getProcessedMarkdownImageUrlMock(...args),
    getProcessedImages: vi.fn().mockReturnValue({}),
  },
}));

function pipelineInput(markdownContent: string) {
  return {
    markdownContent,
    siteData: { siteId: 'site-1', manifest: {} } as unknown as LocalSiteData,
    contentFile: { path: 'content/page.md' } as unknown as ParsedMarkdownFile,
    imageService: { id: 'local' } as unknown as ImageService,
    options: { siteRootPath: '/', isExport: false },
  };
}

beforeEach(() => {
  getProcessedMarkdownImageUrlMock.mockReset();
  getProcessedMarkdownImageUrlMock.mockReturnValue(
    'https://res.cloudinary.com/demo/image/upload/f_auto/q_auto/assets-originals-mk',
  );
});

describe('figure card rendering', () => {
  test('renders a wide captioned figure with the image URL rewritten inside it', async () => {
    const html = await renderMarkdownToHtml(
      pipelineInput(':::figure{width="wide"}\n![Uploaded image](assets/originals/mk)\nA wide hero\n:::'),
    );

    expect(html).toContain('<figure class="sparktype-figure sparktype-figure--wide">');
    expect(html).toContain(
      '<img src="https://res.cloudinary.com/demo/image/upload/f_auto/q_auto/assets-originals-mk" alt="Uploaded image">',
    );
    expect(html).toContain('<figcaption>A wide hero</figcaption>');
    expect(html).not.toContain('assets/originals/mk');
    expect(html).not.toContain('<p><img');
  });

  test('renders a regular figure without a width modifier class', async () => {
    const html = await renderMarkdownToHtml(
      pipelineInput(':::figure\n![Uploaded image](assets/originals/mk)\n:::'),
    );

    expect(html).toContain('<figure class="sparktype-figure">');
    expect(html).not.toContain('sparktype-figure--');
    expect(html).not.toContain('<figcaption>');
  });

  test('wraps the image in its link when href is set', async () => {
    const html = await renderMarkdownToHtml(
      pipelineInput(
        ':::figure{href="https://example.com/story"}\n![Uploaded image](assets/originals/mk)\n:::\n',
      ),
    );

    expect(html).toContain('<a href="https://example.com/story"><img ');
    expect(html).toContain('</a>');
  });

  test('strips javascript and data hrefs instead of emitting a link', async () => {
    for (const href of ['javascript:alert(1)', 'data:text/html,hi']) {
      const html = await renderMarkdownToHtml(
        pipelineInput(`:::figure{href="${href}"}\n![Uploaded image](assets/originals/mk)\n:::`),
      );

      expect(html).toContain('<figure class="sparktype-figure">');
      expect(html).not.toContain('javascript:');
      expect(html).not.toContain('data:text/html');
      expect(html).not.toContain('<a ');
    }
  });

  test('a video inside a figure survives the HTML-preserving step', async () => {
    const html = await renderMarkdownToHtml(
      pipelineInput(
        ':::figure{width="wide"}\n<video src="https://cdn.example.com/demo.mp4" controls preload="metadata"></video>\nA clip\n:::',
      ),
    );

    expect(html).toContain('<figure class="sparktype-figure sparktype-figure--wide">');
    expect(html).toContain(
      '<video src="https://cdn.example.com/demo.mp4" controls preload="metadata"></video>',
    );
    expect(html).toContain('<figcaption>A clip</figcaption>');
  });

  test('an embed inside a figure survives and keeps its iframe', async () => {
    const html = await renderMarkdownToHtml(
      pipelineInput(
        ':::figure\n<iframe src="https://www.youtube.com/embed/abc" data-sparktype-embed-url="https://www.youtube.com/watch?v=abc" allowfullscreen="true"></iframe>\nWatch this\n:::',
      ),
    );

    expect(html).toContain('<figure class="sparktype-figure">');
    expect(html).toContain('<iframe src="https://www.youtube.com/embed/abc"');
    expect(html).toContain('data-sparktype-embed-url="https://www.youtube.com/watch?v=abc"');
    expect(html).toContain('<figcaption>Watch this</figcaption>');
  });

  test('a looping video inside a figure renders the loop attribute', async () => {
    const html = await renderMarkdownToHtml(
      pipelineInput(
        ':::figure\n<video src="https://cdn.example.com/demo.mp4" controls preload="metadata" loop data-sparktype-loop="true"></video>\nLooping\n:::',
      ),
    );

    expect(html).toContain('<video src="https://cdn.example.com/demo.mp4" controls preload="metadata" loop');
    expect(html).toContain('data-sparktype-loop="true"');
    expect(html).toContain('<figcaption>Looping</figcaption>');
  });

  test('the sanitised output keeps the figure classes and caption', async () => {
    const html = await renderMarkdownToHtml(
      pipelineInput(':::figure{width="full"}\n![Uploaded image](assets/originals/mk)\nCaption text\n:::'),
    );
    const sanitized = sanitizeHtml(html);

    expect(sanitized).toContain('<figure class="sparktype-figure sparktype-figure--full">');
    expect(sanitized).toContain('<figcaption>Caption text</figcaption>');
    expect(sanitized).not.toContain('<script');
  });
});
