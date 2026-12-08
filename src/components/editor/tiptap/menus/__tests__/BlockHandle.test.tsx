import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, test, vi } from 'vitest';
import type { Editor } from '@tiptap/core';
import { BlockHandle } from '../BlockHandle';

const dragHandleProps = vi.hoisted(() => [] as Array<{ computePositionConfig?: unknown }>);

vi.mock('@tiptap/extension-drag-handle-react', async () => {
  const React = await import('react');

  const DragHandle = ({
    children,
    onNodeChange,
    computePositionConfig,
  }: {
    children: React.ReactNode;
    onNodeChange?: (data: { pos: number }) => void;
    computePositionConfig?: unknown;
  }) => {
    dragHandleProps.push({ computePositionConfig });

    React.useEffect(() => {
      onNodeChange?.({ pos: 12 });
    }, [onNodeChange]);

    return <div data-testid="drag-handle">{children}</div>;
  };

  return { DragHandle, default: DragHandle };
});

function createEditor(openSlashMenu = vi.fn()) {
  return {
    commands: { openSlashMenu },
    openSlashMenu,
  };
}

describe('BlockHandle', () => {
  test('renders a grip and a plus button', () => {
    const editor = createEditor();

    render(<BlockHandle editor={editor as unknown as Editor} />);

    expect(screen.getByLabelText('Drag block')).toBeInTheDocument();
    expect(screen.getByLabelText('Insert block')).toBeInTheDocument();
  });

  test('clicking plus opens the slash menu at the hovered block position', async () => {
    const user = userEvent.setup({ pointerEventsCheck: 0 });
    const editor = createEditor();

    render(<BlockHandle editor={editor as unknown as Editor} />);
    await user.click(screen.getByLabelText('Insert block'));

    expect(editor.openSlashMenu).toHaveBeenCalledWith(12);
  });

  test('keeps the position config identity stable across re-renders', () => {
    // DragHandle re-registers its ProseMirror plugin whenever this prop changes identity, which
    // destroys the slash menu's plugin view. A per-render object literal closed the menu.
    const editor = createEditor();
    dragHandleProps.length = 0;

    const { rerender } = render(<BlockHandle editor={editor as unknown as Editor} />);
    rerender(<BlockHandle editor={editor as unknown as Editor} />);
    rerender(<BlockHandle editor={editor as unknown as Editor} />);

    expect(dragHandleProps.length).toBeGreaterThanOrEqual(3);
    expect(new Set(dragHandleProps.map((p) => p.computePositionConfig)).size).toBe(1);
  });
});
