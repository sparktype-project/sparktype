import { afterEach, describe, expect, test, vi } from 'vitest';
import { Editor } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { Markdown } from '@tiptap/markdown';
import Link from '@tiptap/extension-link';
import { Fragment, Slice } from '@tiptap/pm/model';
import { getCardExtensions } from '../cards';
import { NODE_NAMES } from '../constants';
import {
  PasteMarkdown,
  columnSafeInsertPos,
  convertPastedHtmlToMarkdown,
  looksLikeMarkdown,
  sliceHasColumns,
} from '../paste';

const editors: Editor[] = [];

function createEditor(markdown = '') {
  const editor = new Editor({
    element: document.createElement('div'),
    extensions: [
      StarterKit.configure({ codeBlock: false, link: false, underline: false, document: false }),
      Markdown,
      Link,
      PasteMarkdown,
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

const CARD = [
  '::::columns',
  ':::column',
  'Alpha text',
  ':::',
  ':::column',
  'Beta',
  ':::',
  ':::column',
  'Gamma text',
  ':::',
  '::::',
].join('\n');

interface JsonBlock {
  type?: string;
  content?: JsonBlock[];
  text?: string;
}

function blocks(editor: Editor): JsonBlock[] {
  return (editor.getJSON().content ?? []) as unknown as JsonBlock[];
}

function texts(node: JsonBlock): string[] {
  const found: string[] = [];

  if (typeof node.text === 'string') {
    found.push(node.text);
  }

  for (const child of node.content ?? []) {
    found.push(...texts(child));
  }

  return found;
}

function hasNestedColumns(node: JsonBlock, insideColumn = false): boolean {
  if (insideColumn && node.type === NODE_NAMES.columns) {
    return true;
  }

  return (node.content ?? []).some((child) =>
    hasNestedColumns(child, node.type === NODE_NAMES.column),
  );
}

function paste(editor: Editor, markdown: string): boolean {
  const event = {
    clipboardData: {
      files: [],
      getData: (type: string) => (type === 'text/plain' ? markdown : ''),
    },
  } as unknown as ClipboardEvent;

  return Boolean(
    editor.view.someProp('handlePaste', (handler) =>
      handler(editor.view, event, Slice.empty),
    ),
  );
}

describe('column-aware paste and drop', () => {
  test('columnSafeInsertPos moves a caret inside a column to the top level', () => {
    const editor = createEditor(CARD);
    const insideColumn = 5;
    const outsideColumn = 1;

    expect(columnSafeInsertPos(editor.state.doc, insideColumn)).toBe(
      editor.state.doc.resolve(insideColumn).after(1),
    );
    expect(columnSafeInsertPos(editor.state.doc, outsideColumn)).toBeNull();
  });

  test('sliceHasColumns finds a columns card in a dropped slice', () => {
    const editor = createEditor(CARD);
    const node = editor.schema.nodeFromJSON({
      type: NODE_NAMES.columns,
      content: [
        { type: NODE_NAMES.column, content: [{ type: 'paragraph' }] },
      ],
    });

    expect(sliceHasColumns(Slice.maxOpen(Fragment.from(node)))).toBe(true);
    expect(sliceHasColumns(Slice.empty)).toBe(false);
  });

  test('pasting card content inside a column lands after the enclosing card', () => {
    const editor = createEditor(CARD);
    const pasted = [
      '## Heading',
      '',
      '::::columns',
      ':::column',
      'PASTED',
      ':::',
      ':::column',
      'B',
      ':::',
      ':::column',
      'C',
      ':::',
      '::::',
    ].join('\n');

    editor.commands.setTextSelection(5);
    expect(paste(editor, pasted)).toBe(true);

    const topLevel = blocks(editor);
    const columnsCards = topLevel.filter((node) => node.type === NODE_NAMES.columns);

    expect(columnsCards).toHaveLength(2);
    expect(topLevel[0]?.type).toBe(NODE_NAMES.columns);
    expect(topLevel[1]?.type).toBe('heading');
    expect(topLevel[2]?.type).toBe(NODE_NAMES.columns);
    expect(texts(topLevel[0])).toEqual(['Alpha text', 'Beta', 'Gamma text']);
    expect(texts(topLevel[2])).toEqual(['PASTED', 'B', 'C']);
    expect(hasNestedColumns(editor.getJSON() as unknown as JsonBlock)).toBe(false);
  });

  test('pasting a bare card directive is parsed as a card, not literal text', () => {
    const editor = createEditor(CARD);

    editor.commands.setTextSelection(5);
    expect(paste(editor, CARD)).toBe(true);

    const topLevel = blocks(editor);
    expect(topLevel.filter((node) => node.type === NODE_NAMES.columns)).toHaveLength(2);
    expect(JSON.stringify(editor.getJSON())).not.toContain('::::columns');
  });

  test('dropping a columns card inside a column lands after the enclosing card', () => {
    const editor = createEditor(CARD);
    const dropped = editor.schema.nodeFromJSON({
      type: NODE_NAMES.columns,
      content: [
        {
          type: NODE_NAMES.column,
          content: [{ type: 'paragraph', content: [{ type: 'text', text: 'DROPPED' }] }],
        },
        { type: NODE_NAMES.column, content: [{ type: 'paragraph' }] },
        { type: NODE_NAMES.column, content: [{ type: 'paragraph' }] },
      ],
    });
    const insidePos = 5;

    vi.spyOn(editor.view, 'posAtCoords').mockReturnValue({ pos: insidePos, inside: -1 });

    const event = {
      clientX: 10,
      clientY: 10,
      preventDefault: vi.fn(),
    } as unknown as DragEvent;
    const handled = editor.view.someProp('handleDrop', (handler) =>
      handler(editor.view, event, Slice.maxOpen(Fragment.from(dropped)), false),
    );

    expect(handled).toBe(true);
    expect(event.preventDefault).toHaveBeenCalled();

    const topLevel = blocks(editor);
    const columnsCards = topLevel.filter((node) => node.type === NODE_NAMES.columns);

    expect(columnsCards).toHaveLength(2);
    expect(texts(topLevel[0])).toEqual(['Alpha text', 'Beta', 'Gamma text']);
    expect(texts(topLevel[1])).toContain('DROPPED');
    expect(hasNestedColumns(editor.getJSON() as unknown as JsonBlock)).toBe(false);
  });
});

describe('TipTap paste markdown helpers', () => {
  test('detects a bare card directive as markdown', () => {
    expect(looksLikeMarkdown('::::columns\n:::column\nText\n:::\n::::')).toBe(true);
    expect(looksLikeMarkdown(':::callout\nText\n:::')).toBe(true);
  });

  test('detects common markdown patterns', () => {
    expect(looksLikeMarkdown('# Heading')).toBe(true);
    expect(looksLikeMarkdown('- item')).toBe(true);
    expect(looksLikeMarkdown('~~Removed~~')).toBe(true);
    expect(looksLikeMarkdown('Normal sentence')).toBe(false);
  });

  test('converts basic html formatting into markdown', () => {
    const html = '<h2>Title</h2><p>Hello <strong>world</strong> and <em>friends</em> with <a href="https://example.com">link</a>.</p>';

    expect(convertPastedHtmlToMarkdown(html)).toBe(
      '## Title\n\nHello **world** and *friends* with [link](https://example.com).',
    );
  });

  test('converts lists, blockquotes, inline code, and images', () => {
    const html = `
      <blockquote><p>Quoted line</p></blockquote>
      <ul><li>One</li><li>Two</li></ul>
      <p>Use <code>npm test</code></p>
      <p><img src="assets/images/hero.jpg" alt="Hero"></p>
    `;

    expect(convertPastedHtmlToMarkdown(html)).toBe(
      '> Quoted line\n\n- One\n- Two\n\nUse `npm test`\n\n![Hero](assets/images/hero.jpg)',
    );
  });

  test('strips unsupported wrappers and keeps basic markdown marks', () => {
    const html = `
      <div>
        <span>Hello <strong>world</strong></span>
        <span>and <del>goodbye</del></span>
      </div>
    `;

    expect(convertPastedHtmlToMarkdown(html)).toBe('Hello **world** and ~~goodbye~~');
  });
});
