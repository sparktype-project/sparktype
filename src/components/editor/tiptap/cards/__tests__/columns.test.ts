import { afterEach, describe, expect, test, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Editor } from '@tiptap/core';
import type { ReactNodeViewProps } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import { Markdown } from '@tiptap/markdown';
import Link from '@tiptap/extension-link';
import { ColumnsNodeView } from '../Columns';
import { getCardExtensions } from '../index';
import { getCards } from '../cardRegistry';
import { NODE_NAMES } from '../../constants';

const editors: Editor[] = [];

function createEditor(markdown = '') {
  const editor = new Editor({
    element: document.createElement('div'),
    extensions: [
      StarterKit.configure({ codeBlock: false, link: false, underline: false, document: false }),
      Markdown,
      Link,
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

interface JsonBlock {
  type?: string;
  attrs?: Record<string, unknown>;
  content?: JsonBlock[];
  text?: string;
}

function blocks(editor: Editor): JsonBlock[] {
  return (editor.getJSON().content ?? []) as unknown as JsonBlock[];
}

function columnsPos(editor: Editor): number {
  let pos = -1;

  editor.state.doc.forEach((node, offset) => {
    if (node.type.name === NODE_NAMES.columns) {
      pos = offset;
    }
  });

  return pos;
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

function hasNestedColumns(node: { type?: string; content?: unknown[] }, insideColumn = false): boolean {
  const type = node.type;
  const nested = insideColumn && type === NODE_NAMES.columns;

  if (nested) {
    return true;
  }

  return (node.content ?? []).some((child) =>
    hasNestedColumns(child as { type?: string; content?: unknown[] }, type === NODE_NAMES.column),
  );
}

const SPEC_EXAMPLE = [
  '::::columns{count="6" tablet="3" mobile="2" gap="lg" padding="md" margin="md" bg="blue" width="wide"}',
  ':::column',
  'First column',
  ':::',
  ':::column',
  'Second column',
  ':::',
  ':::column',
  'Third column',
  ':::',
  ':::column',
  'Fourth column',
  ':::',
  ':::column',
  'Fifth column',
  ':::',
  ':::column',
  'Sixth column',
  ':::',
  '::::',
].join('\n');

const THREE_COLUMNS = [
  '::::columns',
  ':::column',
  'First',
  ':::',
  ':::column',
  'Second',
  ':::',
  ':::column',
  'Third',
  ':::',
  '::::',
].join('\n');

describe('columns editor layout', () => {
  test('the React content wrapper is transparent to the grid so columns sit side by side', () => {
    const css = readFileSync(`${process.cwd()}/src/globals.css`, 'utf8');

    expect(css).toMatch(
      /\.card-columns__grid\s*>\s*\[data-node-view-content-react\]\s*\{[^}]*display:\s*contents/,
    );
  });
});

describe('columns theme css', () => {
  test.each(['sparksite', 'sparkdocs'])(
    '%s sizes a wide card inside a column to the column, not the viewport',
    (theme) => {
      const css = readFileSync(`${process.cwd()}/public/themes/${theme}/styles.css`, 'utf8');

      expect(css).toMatch(
        /\.sparktype-column \.sparktype-figure--wide[^{]*\{[^}]*width:100%/,
      );
      expect(css).toMatch(
        /\.sparktype-column \.sparktype-gallery--wide[^{]*\{[^}]*width:100%/,
      );
    },
  );
});

describe('columns card markdown', () => {
  test('round-trips the spec example in canonical form (default margin omitted)', () => {
    const editor = createEditor(SPEC_EXAMPLE);
    const node = blocks(editor)[0];

    expect(node?.type).toBe(NODE_NAMES.columns);
    expect(node?.attrs).toMatchObject({
      count: 6,
      tablet: 3,
      mobile: 2,
      gap: 'lg',
      padding: 'md',
      margin: 'md',
      bg: 'blue',
      width: 'wide',
    });
    expect(node?.content).toHaveLength(6);
    // `margin="md"` is the default, so the contract omits it on save; every
    // other value in the example is non-default and survives.
    expect(editor.getMarkdown()).toBe(SPEC_EXAMPLE.replace(' margin="md"', ''));
    expect(createEditor(editor.getMarkdown()).getMarkdown()).toBe(
      SPEC_EXAMPLE.replace(' margin="md"', ''),
    );
  });

  test('a default card keeps a bare header with no attribute block', () => {
    const editor = createEditor(THREE_COLUMNS);

    expect(editor.getMarkdown()).toBe(THREE_COLUMNS);
    expect(blocks(editor)[0]?.attrs).toMatchObject({
      count: 3,
      tablet: 2,
      mobile: 1,
      gap: 'md',
      padding: 'none',
      margin: 'md',
      bg: null,
      width: 'regular',
    });
  });

  test('a callout inside a column escalates the fences and round-trips', () => {
    const source = [
      ':::::columns{count="2"}',
      '::::column',
      ':::callout{color="blue"}',
      'Note',
      ':::',
      '::::',
      ':::column',
      'Second column',
      ':::',
      ':::::',
    ].join('\n');
    const editor = createEditor(source);
    const columns = blocks(editor)[0];
    const firstColumn = columns?.content?.[0];

    expect(columns?.type).toBe(NODE_NAMES.columns);
    expect(firstColumn?.content?.[0]?.type).toBe('callout');
    expect(editor.getMarkdown()).toBe(source);
  });

  test('a same-fence callout inside a column is read, then saved with longer fences', () => {
    const source = [
      '::::columns',
      ':::column',
      ':::callout{color="blue"}',
      'Note',
      ':::',
      ':::',
      ':::column',
      'Second column',
      ':::',
      '::::',
    ].join('\n');
    const editor = createEditor(source);
    const columns = blocks(editor)[0];

    expect(columns?.content).toHaveLength(2);
    expect(columns?.content?.[0]?.content?.[0]?.type).toBe('callout');
    expect(editor.getMarkdown()).toBe(
      [
        ':::::columns{count="2"}',
        '::::column',
        ':::callout{color="blue"}',
        'Note',
        ':::',
        '::::',
        ':::column',
        'Second column',
        ':::',
        ':::::',
      ].join('\n'),
    );
  });

  test('the child count repairs a count that disagrees with the children', () => {
    const source = [
      '::::columns{count="3"}',
      ':::column',
      'One',
      ':::',
      ':::column',
      'Two',
      ':::',
      ':::column',
      'Three',
      ':::',
      ':::column',
      'Four',
      ':::',
      ':::column',
      'Five',
      ':::',
      '::::',
    ].join('\n');
    const editor = createEditor(source);

    expect(blocks(editor)[0]?.attrs?.count).toBe(5);
    expect(editor.getMarkdown()).toBe(source.replace('count="3"', 'count="5"'));
  });

  test('content written directly inside the columns block joins the last column', () => {
    const source = [
      '::::columns',
      'Intro outside a column',
      ':::column',
      'Only column',
      ':::',
      'Outro outside a column',
      '::::',
    ].join('\n');
    const editor = createEditor(source);
    const columns = blocks(editor)[0];

    expect(columns?.content).toHaveLength(1);
    expect(texts(columns?.content?.[0] ?? {})).toEqual([
      'Only column',
      'Intro outside a column',
      'Outro outside a column',
    ]);
  });

  test('legacy column group markup loads as a columns card with the child count', () => {
    const source = [
      '<column_group>',
      '<column>',
      'Paragraph one',
      '</column>',
      '<column>',
      'Paragraph two',
      '</column>',
      '</column_group>',
    ].join('\n');
    const editor = createEditor(source);
    const columns = blocks(editor)[0];

    expect(columns?.type).toBe(NODE_NAMES.columns);
    expect(columns?.attrs?.count).toBe(2);
    expect(columns?.content).toHaveLength(2);
    expect(editor.getMarkdown()).toBe(
      [
        '::::columns{count="2"}',
        ':::column',
        'Paragraph one',
        ':::',
        ':::column',
        'Paragraph two',
        ':::',
        '::::',
      ].join('\n'),
    );
  });

  test('legacy column group markup over twelve columns merges extras into the twelfth', () => {
    const source = [
      '<column_group>',
      ...Array.from(
        { length: 13 },
        (_value, index) => `<column>\nColumn ${index + 1}\n</column>`,
      ),
      '</column_group>',
    ].join('\n');
    const editor = createEditor(source);
    const columns = blocks(editor)[0];

    expect(columns?.type).toBe(NODE_NAMES.columns);
    expect(columns?.attrs?.count).toBe(12);
    expect(columns?.content).toHaveLength(12);
    expect(texts(columns?.content?.[11] ?? {})).toEqual(['Column 12', 'Column 13']);
    expect(editor.getMarkdown()).toContain('::::columns{count="12"}');
  });

  test('a columns card never nests inside a column', () => {
    const editor = createEditor(THREE_COLUMNS);
    const pos = columnsPos(editor);
    const nested = {
      type: NODE_NAMES.columns,
      content: [
        { type: NODE_NAMES.column, content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Nested' }] }] },
        { type: NODE_NAMES.column, content: [{ type: 'paragraph' }] },
        { type: NODE_NAMES.column, content: [{ type: 'paragraph' }] },
      ],
    };

    try {
      editor.commands.insertContentAt(pos + 2, nested);
    } catch {
      // A rejected insert is an acceptable outcome; the structure below is what matters.
    }

    expect(hasNestedColumns(editor.getJSON() as unknown as { type?: string; content?: unknown[] })).toBe(
      false,
    );
    expect(texts(editor.getJSON() as unknown as JsonBlock)).toContain('First');
  });

  test('the slash menu inserts the card at top level even from inside a column', () => {
    const editor = createEditor(THREE_COLUMNS);
    const pos = columnsPos(editor);

    editor.commands.setTextSelection(pos + 4);
    const card = getCards().find((entry) => entry.id === 'columns');

    card?.insert({
      editor,
      range: { from: editor.state.selection.from, to: editor.state.selection.from },
    });

    const topLevel = editor.getJSON().content ?? [];
    expect(topLevel.filter((node) => node.type === NODE_NAMES.columns)).toHaveLength(2);
    expect(
      hasNestedColumns(editor.getJSON() as unknown as { type?: string; content?: unknown[] }),
    ).toBe(false);
  });
});

describe('columns node view', () => {
  function renderColumnsNode(attrs: Record<string, unknown>, selected = true) {
    const updateAttributes = vi.fn();
    const props = {
      node: { attrs, childCount: Number(attrs.count ?? 3) },
      updateAttributes,
      selected,
      extension: { options: { siteId: 'site-1' } },
    } as unknown as ReactNodeViewProps<HTMLDivElement>;

    const view = render(createElement(ColumnsNodeView, props));

    return { ...view, updateAttributes };
  }

  test('the background offers every palette colour plus none', async () => {
    const user = userEvent.setup();
    const { updateAttributes } = renderColumnsNode({ count: 3, bg: null });

    expect(screen.getByRole('button', { name: 'Background: None' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(screen.getByRole('button', { name: 'Background: Blue' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Background: Blue' }));
    expect(updateAttributes).toHaveBeenCalledWith({ bg: 'blue' });

    await user.click(screen.getByRole('button', { name: 'Background: None' }));
    expect(updateAttributes).toHaveBeenCalledWith({ bg: null });
  });

  test('the settings cover count, responsive counts, spacing and width', () => {
    renderColumnsNode({ count: 6, tablet: 3, mobile: 2, gap: 'lg', width: 'wide' });
    const settings = within(screen.getByRole('region', { name: 'Columns settings' }));

    expect(settings.getByRole('group', { name: 'Columns' })).toBeInTheDocument();
    expect(settings.getByRole('group', { name: 'Tablet columns' })).toBeInTheDocument();
    expect(settings.getByRole('group', { name: 'Mobile columns' })).toBeInTheDocument();
    expect(settings.getByRole('group', { name: 'Gap' })).toBeInTheDocument();
    expect(settings.getByRole('group', { name: 'Padding' })).toBeInTheDocument();
    expect(settings.getByRole('group', { name: 'Margin' })).toBeInTheDocument();
    expect(settings.getByRole('button', { name: 'Wide' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  });

  function renderEditorNode(editor: Editor, pos: number) {
    const props = {
      node: editor.state.doc.nodeAt(pos),
      updateAttributes: vi.fn(),
      selected: true,
      extension: { options: { siteId: 'site-1' } },
      editor,
      getPos: () => pos,
    } as unknown as ReactNodeViewProps<HTMLDivElement>;

    return render(createElement(ColumnsNodeView, props));
  }

  test('raising the count appends an empty column and puts the caret in it', async () => {
    const user = userEvent.setup();
    const editor = createEditor(THREE_COLUMNS);
    const pos = columnsPos(editor);

    renderEditorNode(editor, pos);

    await user.click(screen.getByRole('button', { name: 'Increase columns' }));

    const node = editor.state.doc.nodeAt(pos);
    expect(node?.childCount).toBe(4);
    expect(node?.attrs.count).toBe(4);
    expect(node?.child(3).textContent).toBe('');

    let fourthColumnStart = pos + 1;

    for (let index = 0; index < 3; index += 1) {
      fourthColumnStart += node?.child(index).nodeSize ?? 0;
    }

    const fourthColumnEnd = fourthColumnStart + (node?.child(3).nodeSize ?? 0);
    expect(editor.state.selection.from).toBeGreaterThan(fourthColumnStart);
    expect(editor.state.selection.from).toBeLessThan(fourthColumnEnd);
  });

  test('lowering the count puts the caret at the end of the merged content', async () => {
    const user = userEvent.setup();
    const editor = createEditor(THREE_COLUMNS);
    const pos = columnsPos(editor);

    renderEditorNode(editor, pos);

    await user.click(screen.getByRole('button', { name: 'Decrease columns' }));

    const node = editor.state.doc.nodeAt(pos);
    expect(node?.childCount).toBe(2);

    const lastColumnStart = pos + 1 + (node?.child(0).nodeSize ?? 0);
    const lastColumnEnd = lastColumnStart + (node?.child(1).nodeSize ?? 0);

    expect(editor.state.selection.from).toBeGreaterThan(lastColumnStart);
    expect(editor.state.selection.from).toBeLessThan(lastColumnEnd);
    expect(
      editor.state.doc.textBetween(lastColumnStart, editor.state.selection.from),
    ).toContain('Third');
    expect(editor.state.doc.textBetween(editor.state.selection.from, lastColumnEnd)).toBe('');
  });
});
