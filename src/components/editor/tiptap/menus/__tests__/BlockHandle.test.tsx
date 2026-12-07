import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, test, vi } from 'vitest';
import type { Editor } from '@tiptap/core';
import { BlockHandle } from '../BlockHandle';

vi.mock('@tiptap/extension-drag-handle-react', async () => {
  const React = await import('react');

  const DragHandle = ({
    children,
    onNodeChange,
  }: {
    children: React.ReactNode;
    onNodeChange?: (data: { pos: number }) => void;
  }) => {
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
});
