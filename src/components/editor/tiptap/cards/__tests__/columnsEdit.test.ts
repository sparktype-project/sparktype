import { afterEach, describe, expect, test } from 'vitest';
import { Editor } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { Markdown } from '@tiptap/markdown';
import Link from '@tiptap/extension-link';
import { getCardExtensions } from '../index';
import { setColumnCount } from '../columnsEdit';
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

function columnsPos(editor: Editor): number {
  let pos = -1;

  editor.state.doc.forEach((node, offset) => {
    if (node.type.name === NODE_NAMES.columns) {
      pos = offset;
    }
  });

  return pos;
}

function columnTexts(editor: Editor, pos: number): string[][] {
  const node = editor.state.doc.nodeAt(pos);

  if (!node) {
    return [];
  }

  return Array.from({ length: node.childCount }, (_value, index) => {
    const texts: string[] = [];

    node.child(index).descendants((child) => {
      if (child.isText && child.text) {
        texts.push(child.text);
      }
    });

    return texts;
  });
}

function markdownColumns(count: number): string {
  const names = ['One', 'Two', 'Three', 'Four', 'Five'];

  return [
    '::::columns',
    ...Array.from({ length: count }, (_value, index) =>
      [`:::column`, names[index] ?? `Column ${index + 1}`, ':::'].join('\n'),
    ),
    '::::',
  ].join('\n');
}

describe('setColumnCount', () => {
  test('raising the count appends empty columns', () => {
    const editor = createEditor(markdownColumns(3));
    const pos = columnsPos(editor);
    const before = editor.state.doc.nodeAt(pos);

    editor.view.dispatch(setColumnCount(editor.state.tr, pos, 5));

    const after = editor.state.doc.nodeAt(pos);
    expect(after?.childCount).toBe(5);
    expect(after?.attrs.count).toBe(5);
    expect(columnTexts(editor, pos)).toEqual([['One'], ['Two'], ['Three'], [], []]);
    expect(after?.nodeSize).toBeGreaterThan(before?.nodeSize ?? 0);
  });

  test('lowering the count keeps every column of text in the last kept column', () => {
    const editor = createEditor(markdownColumns(5));
    const pos = columnsPos(editor);

    editor.view.dispatch(setColumnCount(editor.state.tr, pos, 2));

    const after = editor.state.doc.nodeAt(pos);
    expect(after?.childCount).toBe(2);
    expect(after?.attrs.count).toBe(2);
    expect(columnTexts(editor, pos)).toEqual([['One'], ['Two', 'Three', 'Four', 'Five']]);
  });

  test('clamps a count below one and above twelve', () => {
    const lower = createEditor(markdownColumns(3));
    lower.view.dispatch(setColumnCount(lower.state.tr, columnsPos(lower), 0));
    expect(lower.state.doc.nodeAt(columnsPos(lower))?.childCount).toBe(1);

    const higher = createEditor(markdownColumns(3));
    higher.view.dispatch(setColumnCount(higher.state.tr, columnsPos(higher), 99));
    expect(higher.state.doc.nodeAt(columnsPos(higher))?.childCount).toBe(12);
  });

  test('extras past twelve merge into the twelfth column', () => {
    const editor = createEditor();
    const column = (text: string) => ({
      type: NODE_NAMES.column,
      content: [
        {
          type: 'paragraph',
          content: text ? [{ type: 'text', text }] : [],
        },
      ],
    });

    editor.commands.setContent({
      type: 'doc',
      content: [
        {
          type: NODE_NAMES.columns,
          attrs: { count: 13 },
          content: Array.from({ length: 13 }, (_value, index) => column(`Column ${index + 1}`)),
        },
      ],
    });

    const pos = columnsPos(editor);
    editor.view.dispatch(setColumnCount(editor.state.tr, pos, 99));

    const after = editor.state.doc.nodeAt(pos);
    expect(after?.childCount).toBe(12);
    expect(after?.attrs.count).toBe(12);
    expect(columnTexts(editor, pos)[11]).toEqual(['Column 12', 'Column 13']);
  });

  test('a count change is one undoable transaction', () => {
    const editor = createEditor(markdownColumns(5));
    const pos = columnsPos(editor);

    editor.view.dispatch(setColumnCount(editor.state.tr, pos, 2));
    expect(editor.state.doc.nodeAt(pos)?.childCount).toBe(2);

    editor.commands.undo();

    const restored = editor.state.doc.nodeAt(pos);
    expect(restored?.childCount).toBe(5);
    expect(columnTexts(editor, pos)).toEqual([['One'], ['Two'], ['Three'], ['Four'], ['Five']]);
  });

  test('leaves the transaction untouched when the count already matches', () => {
    const editor = createEditor(markdownColumns(3));
    const pos = columnsPos(editor);
    const tr = setColumnCount(editor.state.tr, pos, 3);

    expect(tr.docChanged).toBe(false);
  });
});
