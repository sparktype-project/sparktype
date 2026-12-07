import { afterEach, describe, expect, test } from 'vitest';
import { Editor, Node } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { Markdown } from '@tiptap/markdown';
import Link from '@tiptap/extension-link';
import type { ImageService, LocalSiteData, ParsedMarkdownFile } from '@/core/types';
import { renderMarkdownToHtml } from '@/core/services/renderer/markdownPipeline';
import { sanitizeHtml } from '@/core/services/renderer/sanitize';
import { SparktypeImage } from '../extensions/SparktypeImage';
import { SparktypeVideo } from '../extensions/SparktypeVideo';
import { MediaEmbed } from '../extensions/MediaEmbed';
import { CollectionView } from '../extensions/CollectionView';
import { Column, ColumnGroup } from '../extensions/Columns';
import { getCardExtensions } from '../cards';
import { createContainerDirective, renderContainerDirective } from '../cards/directives';

/**
 * Task 15 integration fixture: one page that exercises every card and the
 * content shapes that must keep working (plain images, column groups, existing
 * video markup and collection views). The same source is loaded into the real
 * card extensions and rendered through the real pipeline, so a card that saves
 * one way and renders another fails here.
 */

/** Throwaway outer container, so the callout sits inside a longer fence. */
const columnsDirective = createContainerDirective('columns');

const TestColumns = Node.create({
  name: 'columns',
  group: 'block',
  content: 'block+',
  defining: true,

  addAttributes() {
    return { fence: { default: 4 } };
  },

  parseHTML() {
    return [{ tag: 'div[data-columns]' }];
  },

  renderHTML() {
    return ['div', { 'data-columns': 'true' }, 0];
  },

  markdownTokenName: columnsDirective.markdownTokenName,
  markdownTokenizer: columnsDirective.markdownTokenizer,

  parseMarkdown: (token, helpers) => {
    const parsed = columnsDirective.tokenFor(token, helpers);
    return helpers.createNode('columns', { fence: parsed.fence }, parsed.content);
  },

  renderMarkdown: (node, helpers) => {
    const fence = Number(node.attrs?.fence ?? 4);
    return renderContainerDirective(
      'columns',
      {},
      helpers.renderChildren(node.content ?? [], '\n\n'),
      fence,
    );
  },
});

const editors: Editor[] = [];

function createEditor(markdown = '') {
  const editor = new Editor({
    element: document.createElement('div'),
    extensions: [
      StarterKit.configure({ codeBlock: false, link: false, underline: false }),
      Markdown,
      Link,
      SparktypeImage.configure({ siteId: 'site-1' }),
      SparktypeVideo,
      MediaEmbed,
      CollectionView.configure({ collections: [{ id: 'posts', name: 'Posts' }] }),
      Column,
      ColumnGroup,
      TestColumns,
      ...getCardExtensions({ siteId: 'site-1' }),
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

/** Every card on one page, plus the legacy shapes that must not change. */
const FIXTURE = [
  '![Hero](assets/images/hero.jpg)',
  '',
  ':::figure{width="wide"}',
  '![A wide hero](assets/images/wide.jpg)',
  'A wide caption',
  ':::',
  '',
  ':::figure{width="full"}',
  '<video src="https://cdn.example.com/demo.mp4" controls preload="metadata"></video>',
  'A short clip',
  ':::',
  '',
  ':::gallery',
  '![One](assets/images/g1.jpg "First photo")',
  '![Two](assets/images/g2.jpg)',
  '![Three](assets/images/g3.jpg)',
  '![Four](assets/images/g4.jpg)',
  '![Five](assets/images/g5.jpg)',
  'Five images in a gallery',
  ':::',
  '',
  '::::columns',
  ':::callout{color="blue"}',
  'Inside a longer fence',
  ':::',
  '::::',
  '',
  ':::cta{layout="minimal" align="center" color="blue" button="Get started" href="/signup" target="_blank"}',
  'Ready to start?',
  ':::',
  '',
  '::collection_view{collection="posts" layout="grid-view" maxItems="6" sortBy="date" sortOrder="desc"}',
].join('\n');

function pipelineInput(markdownContent: string) {
  return {
    markdownContent,
    siteData: { siteId: 'site-1', manifest: {} } as unknown as LocalSiteData,
    contentFile: { path: 'content/page.md' } as unknown as ParsedMarkdownFile,
    imageService: { id: 'local' } as unknown as ImageService,
    options: { siteRootPath: '/', isExport: false },
  };
}

interface JsonBlock {
  type?: string;
  attrs?: Record<string, unknown>;
  content?: JsonBlock[];
  text?: string;
}

function blocks(editor: Editor): JsonBlock[] {
  return (editor.getJSON().content ?? []) as unknown as JsonBlock[];
}

describe('cards integration fixture', () => {
  test('a page using every card round-trips byte for byte', () => {
    const editor = createEditor(FIXTURE);
    const types = blocks(editor).map((node) => node.type);

    expect(types).toEqual([
      'image',
      'image',
      'sparktypeVideo',
      'gallery',
      'columns',
      'cta',
      'collectionView',
    ]);
    expect(blocks(editor)[4]?.content?.[0]?.type).toBe('callout');
    expect(editor.getMarkdown()).toBe(FIXTURE);
  });

  test('the fixture renders every card class through the real pipeline and sanitiser', async () => {
    const html = await renderMarkdownToHtml(pipelineInput(FIXTURE));
    const safe = sanitizeHtml(html);

    for (const className of [
      'sparktype-figure',
      'sparktype-figure--wide',
      'sparktype-gallery',
      'sparktype-gallery-row',
      'sparktype-callout',
      'sparktype-cta',
      'sparktype-cta__button',
    ]) {
      expect(safe).toContain(className);
    }

    expect(safe).toContain('data-collection-directive="true"');
    expect(safe).not.toContain('<script');
    expect(safe).not.toContain('style=');
    expect(safe).not.toContain('data-sparktype-');
    expect(safe).not.toContain('column-group');
  });

  test('old content (plain image, column group, video, collection view) re-saves identically', () => {
    const source = [
      '![Hero](assets/images/hero.jpg)',
      '',
      '<column_group>',
      '<column>',
      'Paragraph one',
      '</column>',
      '<column>',
      'Paragraph two',
      '</column>',
      '</column_group>',
      '',
      '<video src="https://cdn.example.com/demo.mp4" controls preload="metadata"></video>',
      '',
      '::collection_view{collection="posts" layout="list-view" maxItems="10" sortBy="date" sortOrder="desc"}',
    ].join('\n');

    const editor = createEditor(source);

    expect(editor.getMarkdown()).toBe(source);
  });

  test('an unclosed callout does not swallow the heading that follows', () => {
    const source = ':::callout\nunclosed text\n\n# Later heading\n\nAfter.';
    const editor = createEditor(source);
    const content = blocks(editor);

    expect(content.map((node) => node.type)).toEqual(['paragraph', 'heading', 'paragraph']);
    expect(JSON.stringify(content[0])).toContain(':::callout');
    expect(content[1]).toMatchObject({ type: 'heading', attrs: { level: 1 } });
  });

  test('a directive attribute with a quote, an ampersand and emoji round-trips', () => {
    const source =
      ':::cta{button="Start &quot;now&quot; &amp; then 🚀" href="/go"}\nBody\n:::';
    const editor = createEditor(source);

    expect(blocks(editor)[0]?.attrs?.button).toBe('Start "now" & then 🚀');
    expect(editor.getMarkdown()).toBe(source);
  });
});
