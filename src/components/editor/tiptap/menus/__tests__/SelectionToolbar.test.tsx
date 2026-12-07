import { act, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, test } from 'vitest';
import { Editor, type JSONContent } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import Link from '@tiptap/extension-link';
import { CollectionView } from '../../extensions/CollectionView';
import { NODE_NAMES } from '../../constants';
import type { StructureNode } from '@/core/types';
import { SelectionToolbar, SelectionToolbarPanel } from '../SelectionToolbar';
import { shouldShowSelectionToolbar, useSelectionGate } from '../useSelectionGate';

const editors: Editor[] = [];

function createEditor(content: JSONContent): Editor {
  const element = document.createElement('div');
  document.body.appendChild(element);

  const editor = new Editor({
    element,
    extensions: [
      StarterKit.configure({
        link: false,
        underline: false,
      }),
      Link,
      CollectionView,
    ],
    content,
  });

  editors.push(editor);
  return editor;
}

function paragraph(text: string): JSONContent {
  return { type: 'paragraph', content: [{ type: 'text', text }] };
}

function doc(content: JSONContent[]): JSONContent {
  return { type: 'doc', content };
}

const pages: StructureNode[] = [
  {
    type: 'page',
    title: 'Pricing',
    path: '/pricing',
    slug: 'pricing',
  },
];

afterEach(() => {
  while (editors.length > 0) {
    editors.pop()?.destroy();
  }
  document.body.innerHTML = '';
});

describe('useSelectionGate', () => {
  test('stays hidden for a 2px move and shows after a 10px drag and release', () => {
    const { result } = renderHook(() => useSelectionGate({ threshold: 5 }));

    act(() => {
      fireEvent.mouseDown(document, { button: 0, clientX: 100, clientY: 100 });
      fireEvent.mouseMove(document, { clientX: 102, clientY: 100, buttons: 1 });
      fireEvent.mouseUp(document, { clientX: 102, clientY: 100 });
    });

    expect(result.current.visible).toBe(false);

    act(() => {
      fireEvent.mouseDown(document, { button: 0, clientX: 100, clientY: 100 });
      fireEvent.mouseMove(document, { clientX: 110, clientY: 100, buttons: 1 });
      fireEvent.mouseUp(document, { clientX: 110, clientY: 100 });
    });

    expect(result.current.visible).toBe(true);
  });

  test('a click inside the toolbar does not hide it', () => {
    const { result } = renderHook(() => useSelectionGate({ threshold: 5 }));

    act(() => {
      fireEvent.mouseDown(document, { button: 0, clientX: 100, clientY: 100 });
      fireEvent.mouseMove(document, { clientX: 110, clientY: 100, buttons: 1 });
      fireEvent.mouseUp(document, { clientX: 110, clientY: 100 });
    });

    expect(result.current.visible).toBe(true);

    const toolbar = document.createElement('div');
    toolbar.setAttribute('data-selection-toolbar', 'true');
    document.body.appendChild(toolbar);

    act(() => {
      fireEvent.mouseDown(toolbar, { button: 0, clientX: 200, clientY: 200 });
      fireEvent.mouseUp(toolbar, { clientX: 200, clientY: 200 });
    });

    expect(result.current.visible).toBe(true);
  });

  test('hides again when the editor selection collapses', () => {
    const editor = createEditor(doc([paragraph('Some selectable text')]));
    editor.commands.setTextSelection({ from: 1, to: 5 });

    const { result } = renderHook(() => useSelectionGate({ threshold: 5, editor }));

    act(() => {
      fireEvent.mouseDown(document, { button: 0, clientX: 100, clientY: 100 });
      fireEvent.mouseMove(document, { clientX: 110, clientY: 100, buttons: 1 });
      fireEvent.mouseUp(document, { clientX: 110, clientY: 100 });
    });

    expect(result.current.visible).toBe(true);

    act(() => {
      editor.commands.setTextSelection(1);
    });

    expect(result.current.visible).toBe(false);
  });
});

describe('SelectionToolbar bubble menu', () => {
  test('appears after a drag selection and hides on Escape', async () => {
    const editor = createEditor(doc([paragraph('Some selectable text')]));
    editor.commands.setTextSelection({ from: 1, to: 5 });

    render(<SelectionToolbar editor={editor} />);

    act(() => {
      fireEvent.mouseDown(document, { button: 0, clientX: 100, clientY: 100 });
      fireEvent.mouseMove(document, { clientX: 120, clientY: 100, buttons: 1 });
      fireEvent.mouseUp(document, { clientX: 120, clientY: 100 });
    });

    await waitFor(() => {
      expect(document.querySelector('[data-selection-toolbar="true"]')).not.toBeNull();
    });

    act(() => {
      fireEvent.keyDown(document, { key: 'Escape' });
    });

    await waitFor(() => {
      expect(document.querySelector('[data-selection-toolbar="true"]')).toBeNull();
    });
  });

  test('hides when the editor loses focus', async () => {
    const editor = createEditor(doc([paragraph('Some selectable text')]));
    editor.commands.setTextSelection({ from: 1, to: 5 });

    render(<SelectionToolbar editor={editor} />);

    act(() => {
      fireEvent.mouseDown(document, { button: 0, clientX: 100, clientY: 100 });
      fireEvent.mouseMove(document, { clientX: 120, clientY: 100, buttons: 1 });
      fireEvent.mouseUp(document, { clientX: 120, clientY: 100 });
    });

    await waitFor(() => {
      expect(document.querySelector('[data-selection-toolbar="true"]')).not.toBeNull();
    });

    act(() => {
      editor.view.dom.dispatchEvent(new FocusEvent('blur'));
    });

    await waitFor(() => {
      expect(document.querySelector('[data-selection-toolbar="true"]')).toBeNull();
    });
  });
});

describe('shouldShowSelectionToolbar', () => {
  test('shows for a text selection', () => {
    const editor = createEditor(doc([paragraph('Some selectable text')]));
    editor.commands.setTextSelection({ from: 1, to: 5 });

    expect(shouldShowSelectionToolbar(editor)).toBe(true);
  });

  test('hides for a collapsed cursor', () => {
    const editor = createEditor(doc([paragraph('Some selectable text')]));
    editor.commands.setTextSelection(1);

    expect(shouldShowSelectionToolbar(editor)).toBe(false);
  });

  test('hides for a selection inside a code block', () => {
    const editor = createEditor(
      doc([
        {
          type: 'codeBlock',
          content: [{ type: 'text', text: 'const answer = 42;' }],
        },
      ]),
    );
    editor.commands.setTextSelection({ from: 1, to: 6 });

    expect(shouldShowSelectionToolbar(editor)).toBe(false);
  });

  test('hides for a node selection of a card', () => {
    const editor = createEditor(
      doc([
        { type: NODE_NAMES.collectionView, attrs: { collection: 'posts' } },
        paragraph('After the card'),
      ]),
    );
    editor.commands.setNodeSelection(0);

    expect(shouldShowSelectionToolbar(editor)).toBe(false);
  });
});

describe('SelectionToolbarPanel', () => {
  test('clicking Heading 2 on a Heading 2 returns it to a paragraph', async () => {
    const user = userEvent.setup({ pointerEventsCheck: 0 });
    const editor = createEditor(
      doc([
        {
          type: 'heading',
          attrs: { level: 2 },
          content: [{ type: 'text', text: 'Section title' }],
        },
      ]),
    );
    editor.commands.setTextSelection({ from: 1, to: 5 });

    render(<SelectionToolbarPanel editor={editor} />);
    await user.click(screen.getByLabelText('Heading 2'));

    expect(editor.isActive('heading', { level: 2 })).toBe(false);
    expect(editor.isActive('paragraph')).toBe(true);
  });

  test('the link field rejects a javascript URL', async () => {
    const user = userEvent.setup({ pointerEventsCheck: 0 });
    const editor = createEditor(doc([paragraph('Some selectable text')]));
    editor.commands.setTextSelection({ from: 1, to: 10 });

    render(<SelectionToolbarPanel editor={editor} structure={pages} />);
    await user.click(screen.getByLabelText('Link'));

    const field = screen.getByLabelText('Link URL');
    await user.clear(field);
    await user.type(field, 'javascript:alert(1){enter}');

    expect(editor.getAttributes('link').href).toBeUndefined();
    expect(screen.getByText(/enter a web address/i)).toBeInTheDocument();
  });

  test('a typed URL plus Enter applies the link', async () => {
    const user = userEvent.setup({ pointerEventsCheck: 0 });
    const editor = createEditor(doc([paragraph('Some selectable text')]));
    editor.commands.setTextSelection({ from: 1, to: 10 });

    render(<SelectionToolbarPanel editor={editor} structure={pages} />);
    await user.click(screen.getByLabelText('Link'));

    const field = screen.getByLabelText('Link URL');
    await user.clear(field);
    await user.type(field, 'https://example.com{enter}');

    expect(editor.isActive('link')).toBe(true);
    expect(editor.getAttributes('link').href).toBe('https://example.com');
  });

  test('the link field searches site pages and applies the chosen path', async () => {
    const user = userEvent.setup({ pointerEventsCheck: 0 });
    const editor = createEditor(doc([paragraph('Some selectable text')]));
    editor.commands.setTextSelection({ from: 1, to: 10 });

    render(<SelectionToolbarPanel editor={editor} structure={pages} />);
    await user.click(screen.getByLabelText('Link'));

    expect(await screen.findByText('/pricing')).toBeInTheDocument();
    await user.click(screen.getByText('/pricing'));

    expect(editor.getAttributes('link').href).toBe('/pricing');
  });
});
