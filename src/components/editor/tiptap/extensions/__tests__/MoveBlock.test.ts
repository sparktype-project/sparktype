import { afterEach, describe, expect, test } from 'vitest';
import { Editor, type JSONContent } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { NodeSelection } from '@tiptap/pm/state';
import { Table } from '@tiptap/extension-table';
import TableRow from '@tiptap/extension-table-row';
import TableCell from '@tiptap/extension-table-cell';
import TableHeader from '@tiptap/extension-table-header';
import { CollectionView } from '../CollectionView';
import { MoveBlock } from '../MoveBlock';
import { Callout } from '../../cards/Callout';
import { NODE_NAMES } from '../../constants';

const editors: Editor[] = [];

function createEditor(content: JSONContent[]): Editor {
  const editor = new Editor({
    element: document.createElement('div'),
    extensions: [
      StarterKit.configure({
        codeBlock: false,
        link: false,
        underline: false,
      }),
      Table,
      TableRow,
      TableCell,
      TableHeader,
      CollectionView,
      Callout,
      MoveBlock,
    ],
    content: {
      type: 'doc',
      content,
    },
  });

  editors.push(editor);
  return editor;
}

function topLevelTypes(editor: Editor): string[] {
  return Array.from({ length: editor.state.doc.childCount }, (_, index) =>
    editor.state.doc.child(index).type.name,
  );
}

function paragraph(text: string) {
  return {
    type: 'paragraph',
    content: [{ type: 'text', text }],
  };
}

function heading(text: string) {
  return {
    type: 'heading',
    attrs: { level: 2 },
    content: [{ type: 'text', text }],
  };
}

function bulletList() {
  return {
    type: 'bulletList',
    content: [
      {
        type: 'listItem',
        content: [paragraph('item')],
      },
    ],
  };
}

function table() {
  return {
    type: 'table',
    content: [
      {
        type: 'tableRow',
        content: [
          {
            type: 'tableHeader',
            content: [paragraph('Header')],
          },
        ],
      },
    ],
  };
}

function collectionView() {
  return {
    type: NODE_NAMES.collectionView,
    attrs: { collection: 'posts' },
  };
}

function callout(text: string) {
  return {
    type: 'callout',
    attrs: { color: 'blue' },
    content: [text === '' ? { type: 'paragraph' } : paragraph(text)],
  };
}

afterEach(() => {
  while (editors.length > 0) {
    editors.pop()?.destroy();
  }
});

describe('MoveBlock', () => {
  test('moveBlockDown swaps the current top-level block with the next', () => {
    const editor = createEditor([heading('One'), paragraph('Two'), paragraph('Three')]);
    editor.commands.setTextSelection(1);

    expect(editor.commands.moveBlockDown()).toBe(true);

    expect(topLevelTypes(editor)).toEqual(['paragraph', 'heading', 'paragraph']);
    expect(editor.state.selection.$from.index(0)).toBe(1);
  });

  test('moveBlockUp at the first block is a no-op that returns false', () => {
    const editor = createEditor([heading('One'), paragraph('Two'), paragraph('Three')]);
    editor.commands.setTextSelection(1);

    expect(editor.commands.moveBlockUp()).toBe(false);
    expect(topLevelTypes(editor)).toEqual(['heading', 'paragraph', 'paragraph']);
  });

  test('moves a heading down and keeps the cursor inside it', () => {
    const editor = createEditor([heading('One'), paragraph('Two'), paragraph('Three')]);
    editor.commands.setTextSelection(1);

    editor.commands.moveBlockDown();

    const moved = editor.state.doc.child(1);

    expect(moved.type.name).toBe('heading');
    expect(moved.textContent).toBe('One');
    expect(editor.state.selection.$from.index(0)).toBe(1);
  });

  test('moves a list as one top-level block', () => {
    const editor = createEditor([bulletList(), paragraph('after'), paragraph('tail')]);
    editor.commands.setTextSelection(3);

    expect(editor.commands.moveBlockDown()).toBe(true);

    expect(topLevelTypes(editor)).toEqual(['paragraph', 'bulletList', 'paragraph']);
    expect(editor.state.doc.child(1).child(0).type.name).toBe('listItem');
  });

  test('moves a table as one block and keeps its rows intact', () => {
    const editor = createEditor([paragraph('before'), table(), paragraph('tail')]);
    editor.commands.setTextSelection(1);

    expect(editor.commands.moveBlockDown()).toBe(true);

    expect(topLevelTypes(editor)).toEqual(['table', 'paragraph', 'paragraph']);
    expect(editor.state.doc.child(0).childCount).toBe(1);
    expect(editor.state.doc.child(0).child(0).type.name).toBe('tableRow');
  });

  test('moves a collectionView card and keeps it selected', () => {
    const editor = createEditor([collectionView(), paragraph('after'), paragraph('tail')]);
    editor.commands.setNodeSelection(0);

    expect(editor.commands.moveBlockDown()).toBe(true);

    expect(topLevelTypes(editor)).toEqual(['paragraph', NODE_NAMES.collectionView, 'paragraph']);
    expect(editor.state.selection.$from.index(0)).toBe(1);
    expect(editor.state.selection).toBeInstanceOf(NodeSelection);
  });

  test('keeps the cursor inside a moved content card', () => {
    const editor = createEditor([callout('Inside'), paragraph('After'), paragraph('Tail')]);
    editor.commands.setTextSelection(3);

    expect(editor.commands.moveBlockDown()).toBe(true);

    expect(topLevelTypes(editor)).toEqual(['paragraph', 'callout', 'paragraph']);
    expect(editor.state.selection.$from.index(0)).toBe(1);

    expect(editor.commands.moveBlockUp()).toBe(true);

    expect(topLevelTypes(editor)).toEqual(['callout', 'paragraph', 'paragraph']);
  });

  test('keeps the cursor inside a content card when it was at the end of the text', () => {
    const editor = createEditor([callout('Inside'), paragraph('After'), paragraph('Tail')]);
    editor.commands.setTextSelection(8);

    expect(editor.commands.moveBlockDown()).toBe(true);

    expect(topLevelTypes(editor)).toEqual(['paragraph', 'callout', 'paragraph']);
    expect(editor.state.selection.$from.index(0)).toBe(1);

    expect(editor.commands.moveBlockUp()).toBe(true);

    expect(topLevelTypes(editor)).toEqual(['callout', 'paragraph', 'paragraph']);
    expect(editor.state.selection.$from.index(0)).toBe(0);
  });

  test('keeps a node selection on a moved content card', () => {
    const editor = createEditor([callout('Inside'), paragraph('After'), paragraph('Tail')]);
    editor.commands.setNodeSelection(0);

    expect(editor.commands.moveBlockDown()).toBe(true);

    expect(topLevelTypes(editor)).toEqual(['paragraph', 'callout', 'paragraph']);
    expect(editor.state.selection).toBeInstanceOf(NodeSelection);
    expect(editor.state.selection.$from.index(0)).toBe(1);

    expect(editor.commands.moveBlockUp()).toBe(true);

    expect(topLevelTypes(editor)).toEqual(['callout', 'paragraph', 'paragraph']);
    expect(editor.state.selection).toBeInstanceOf(NodeSelection);
    expect(editor.state.selection.$from.index(0)).toBe(0);
  });

  test('keeps an empty content card selected when moved from its end', () => {
    const editor = createEditor([callout(''), paragraph('After'), paragraph('Tail')]);
    editor.commands.setTextSelection(3);

    expect(editor.commands.moveBlockDown()).toBe(true);

    expect(topLevelTypes(editor)).toEqual(['paragraph', 'callout', 'paragraph']);
    expect(editor.state.selection).toBeInstanceOf(NodeSelection);
    expect(editor.state.selection.$from.index(0)).toBe(1);

    expect(editor.commands.moveBlockUp()).toBe(true);

    expect(topLevelTypes(editor)).toEqual(['callout', 'paragraph', 'paragraph']);
    expect(editor.state.selection).toBeInstanceOf(NodeSelection);
    expect(editor.state.selection.$from.index(0)).toBe(0);
  });

  test('moveBlockUp moves a block above its previous sibling', () => {
    const editor = createEditor([heading('One'), paragraph('Two'), paragraph('Three')]);
    editor.commands.setTextSelection(editor.state.doc.child(0).nodeSize + 1);

    expect(editor.commands.moveBlockUp()).toBe(true);

    expect(topLevelTypes(editor)).toEqual(['paragraph', 'heading', 'paragraph']);
    expect(editor.state.selection.$from.index(0)).toBe(0);
  });
});
