import { afterEach, describe, expect, test } from 'vitest';
import { Editor, Node, type MarkdownRendererHelpers } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { Markdown } from '@tiptap/markdown';
import Link from '@tiptap/extension-link';
import TaskList from '@tiptap/extension-task-list';
import TaskItem from '@tiptap/extension-task-item';
import { Table } from '@tiptap/extension-table';
import TableRow from '@tiptap/extension-table-row';
import TableCell from '@tiptap/extension-table-cell';
import TableHeader from '@tiptap/extension-table-header';
import { CollectionView } from '../../extensions/CollectionView';
import { SparktypeImage } from '../../extensions/SparktypeImage';
import { getCardExtensions } from '../index';
import {
  createContainerDirective,
  parseDirectiveAttrs,
  renderContainerDirective,
  renderLeafDirective,
  serializeDirectiveAttrs,
  type DirectiveAttrs,
} from '../directives';

/** Shared test plumbing: a card's renderer, with its fence kept out of the attrs. */
function renderTestDirective(
  name: string,
  node: { attrs?: Record<string, unknown>; content?: unknown },
  helpers: MarkdownRendererHelpers,
  defaultFence: number,
): string {
  const attrs = { ...(node.attrs ?? {}) };
  const fence = Number(attrs.fence ?? defaultFence);
  delete attrs.fence;

  return renderContainerDirective(
    name,
    attrs as DirectiveAttrs,
    helpers.renderChildren((node.content ?? []) as Parameters<MarkdownRendererHelpers['renderChildren']>[0], '\n\n'),
    fence,
  );
}

const calloutDirective = createContainerDirective('callout');
const columnsDirective = createContainerDirective('columns');

/** A throwaway card-ish node built from the factory, exactly as cards will build theirs. */
const Callout = Node.create({
  name: 'callout',
  group: 'block',
  content: 'block+',
  defining: true,

  addAttributes() {
    return {
      color: { default: '' },
      title: { default: '' },
      emoji: { default: '' },
      alt: { default: '' },
      note: { default: '' },
      fence: { default: 3 },
    };
  },

  parseHTML() {
    return [{ tag: 'div[data-callout]' }];
  },

  renderHTML() {
    return ['div', { 'data-callout': 'true' }, 0];
  },

  markdownTokenName: calloutDirective.markdownTokenName,
  markdownTokenizer: calloutDirective.markdownTokenizer,

  parseMarkdown: (token, helpers) => {
    const parsed = calloutDirective.tokenFor(token, helpers);
    return helpers.createNode('callout', { ...parsed.attrs, fence: parsed.fence }, parsed.content);
  },

  renderMarkdown: (node, helpers) => renderTestDirective('callout', node, helpers, 3),
});

const Columns = Node.create({
  name: 'columns',
  group: 'block',
  content: 'block+',
  defining: true,

  addAttributes() {
    return {
      fence: { default: 4 },
    };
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
    return helpers.createNode('columns', { ...parsed.attrs, fence: parsed.fence }, parsed.content);
  },

  renderMarkdown: (node, helpers) => renderTestDirective('columns', node, helpers, 4),
});

const editors: Editor[] = [];

function createEditor(markdown = '') {
  const editor = new Editor({
    element: document.createElement('div'),
    extensions: [
      StarterKit.configure({ codeBlock: false, link: false, underline: false }),
      Markdown,
      Callout,
      Columns,
    ],
    content: markdown,
    contentType: 'markdown',
  });

  editors.push(editor);
  return editor;
}

function createRealEditor(markdown = '') {
  const editor = new Editor({
    element: document.createElement('div'),
    extensions: [
      StarterKit.configure({ codeBlock: false, link: false, underline: false }),
      Markdown,
      Link,
      TaskList,
      TaskItem.configure({ nested: true }),
      Table,
      TableRow,
      TableCell,
      TableHeader,
      SparktypeImage.configure({ siteId: 'site-1' }),
      CollectionView.configure({ collections: [{ id: 'posts', name: 'Posts' }] }),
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

/** Narrowed view of the parsed document's top-level blocks for assertions. */
interface JsonBlock {
  type?: string;
  attrs?: Record<string, unknown>;
  content?: JsonBlock[];
  text?: string;
}

function blocks(editor: Editor): JsonBlock[] {
  return (editor.getJSON().content ?? []) as unknown as JsonBlock[];
}

describe('container directive tokenizer factory', () => {
  test('parses a container directive with nested markdown children', () => {
    const source = ':::callout{color="blue"}\nSome **bold** text.\n\n- one\n- two\n:::';
    const editor = createEditor(source);
    const node = blocks(editor)[0];

    expect(node).toMatchObject({ type: 'callout', attrs: { color: 'blue' } });
    expect(node?.content?.map((child) => child.type)).toEqual(['paragraph', 'bulletList']);
    expect(node?.content?.[0].content).toContainEqual({
      type: 'text',
      text: 'bold',
      marks: [{ type: 'bold' }],
    });
  });

  test('round-trips a container directive byte-for-byte', () => {
    const source = ':::callout{color="blue"}\nSome **bold** text.\n\n- one\n- two\n:::';
    const editor = createEditor(source);

    expect(editor.getMarkdown()).toBe(source);
  });

  test('nests containers using a longer outer fence', () => {
    const source = '::::columns\n:::callout{color="green"}\nNested\n:::\n::::';
    const editor = createEditor(source);
    const outer = blocks(editor)[0];

    expect(outer?.type).toBe('columns');
    expect(outer?.attrs?.fence).toBe(4);
    expect(outer?.content?.[0]?.type).toBe('callout');
    expect(outer?.content?.[0]?.attrs?.color).toBe('green');
    expect(editor.getMarkdown()).toBe(source);
  });

  test('unclosed container directive stays plain text and does not swallow later blocks', () => {
    const source = ':::callout\nunclosed text\n\n# Later heading\n\nAfter.';
    const editor = createEditor(source);
    const content = blocks(editor);

    expect(content.map((node) => node.type)).toEqual(['paragraph', 'heading', 'paragraph']);
    expect(content[0].content?.[0]?.text).toContain(':::callout');
    expect(content[1]).toMatchObject({
      type: 'heading',
      attrs: { level: 1 },
    });
  });

  test('unknown directive name is left as a paragraph', () => {
    const source = ':::gallery\nImage list\n:::';
    const editor = createEditor(source);
    const first = blocks(editor)[0];

    expect(first?.type).toBe('paragraph');
    expect(JSON.stringify(first)).toContain(':::gallery');
  });

  test('attribute values with quotes, braces, backslashes, emoji and unicode round-trip', () => {
    const source = ':::callout{title="He said &quot;hi&quot; {x}" emoji="💡" alt="café 日本" note="C:\\\\path\\\\{x}"}\nText\n:::';
    const editor = createEditor(source);
    const node = blocks(editor)[0];

    expect(node?.attrs).toMatchObject({
      title: 'He said "hi" {x}',
      emoji: '💡',
      alt: 'café 日本',
      note: 'C:\\path\\{x}',
    });
    expect(editor.getMarkdown()).toBe(source);
  });

  test('parses a directive that follows other blocks', () => {
    const source = 'Intro paragraph.\n\n:::callout{color="blue"}\nInside\n:::\n\nOutro.';
    const editor = createEditor(source);
    const types = blocks(editor).map((node) => node.type);

    expect(types).toEqual(['paragraph', 'callout', 'paragraph']);
    expect(editor.getMarkdown()).toBe(source);
  });

  test('serializeDirectiveAttrs omits undefined, empty, false and null', () => {
    expect(
      serializeDirectiveAttrs({
        keep: 'x',
        goneUndefined: undefined,
        goneEmpty: '',
        goneFalse: false,
        zero: 0,
        truthy: true,
        goneNull: null,
      }),
    ).toBe('keep="x" zero="0" truthy="true"');
  });

  test('parseDirectiveAttrs decodes entities and legacy backslash escapes', () => {
    expect(parseDirectiveAttrs('title="He said &quot;hi&quot; {x}" emoji="💡" empty=""')).toEqual({
      title: 'He said "hi" {x}',
      emoji: '💡',
      empty: '',
    });
    expect(parseDirectiveAttrs('title="He said \\"hi\\""')).toEqual({
      title: 'He said "hi"',
    });
  });

  test('serializeDirectiveAttrs writes quotes and ampersands as character references', () => {
    expect(
      serializeDirectiveAttrs({
        title: 'He said "hi" & left',
        note: 'C:\\path\\{x}',
      }),
    ).toBe('title="He said &quot;hi&quot; &amp; left" note="C:\\\\path\\\\{x}"');
  });

  test('renderLeafDirective emits a single-line leaf directive', () => {
    expect(renderLeafDirective('collection_view', { collection: 'posts' })).toBe(
      '::collection_view{collection="posts"}',
    );
    expect(renderLeafDirective('collection_view', {})).toBe('::collection_view');
  });

  test('existing content is unchanged', () => {
    const fixtures = [
      '![Hero](assets/images/hero.jpg)',
      '::collection_view{collection="posts" layout="grid-view" maxItems="6" sortBy="date" sortOrder="desc"}',
    ];

    for (const fixture of fixtures) {
      const editor = createRealEditor(fixture);
      expect(editor.getMarkdown().trim()).toBe(fixture);
    }

    const columnsFixture = '<column_group>\n<column>\nParagraph one\n</column>\n<column>\nParagraph two\n</column>\n</column_group>';
    const columnsEditor = createRealEditor(columnsFixture);
    expect(columnsEditor.getMarkdown().trim()).toBe(
      '::::columns{count="2"}\n:::column\nParagraph one\n:::\n:::column\nParagraph two\n:::\n::::',
    );
  });
});
