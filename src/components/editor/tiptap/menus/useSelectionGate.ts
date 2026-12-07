import { useEffect, useRef, useState } from 'react';
import type { Editor } from '@tiptap/react';
import { NodeSelection } from '@tiptap/pm/state';

export interface SelectionGateOptions {
  /** Minimum mouse travel, in pixels, before a selection can show the toolbar. */
  threshold?: number;
  editor?: Editor;
}

/**
 * Koenig's mouse threshold: the selection toolbar only appears after the mouse
 * has been released following a real drag, so it does not flash while a click
 * simply moves the cursor. It hides again when the selection collapses.
 */
export function useSelectionGate({
  threshold = 5,
  editor,
}: SelectionGateOptions = {}): { visible: boolean } {
  const [visible, setVisible] = useState(false);
  const startRef = useRef<{ x: number; y: number } | null>(null);
  const movedRef = useRef(false);

  useEffect(() => {
    const isInsideToolbar = (target: EventTarget | null) =>
      target instanceof Element && Boolean(target.closest('[data-selection-toolbar="true"]'));

    const handleMouseDown = (event: MouseEvent) => {
      if (event.button !== 0 || isInsideToolbar(event.target)) {
        return;
      }

      startRef.current = { x: event.clientX, y: event.clientY };
      movedRef.current = false;
      setVisible(false);
    };

    const handleMouseMove = (event: MouseEvent) => {
      const start = startRef.current;

      if (!start) {
        return;
      }

      if (Math.hypot(event.clientX - start.x, event.clientY - start.y) >= threshold) {
        movedRef.current = true;
      }
    };

    const handleMouseUp = (event: MouseEvent) => {
      if (isInsideToolbar(event.target)) {
        return;
      }

      const moved = movedRef.current;

      startRef.current = null;
      movedRef.current = false;

      if (!moved || (editor && editor.state.selection.empty)) {
        setVisible(false);
        return;
      }

      setVisible(true);
    };

    document.addEventListener('mousedown', handleMouseDown);
    document.addEventListener('mousemove', handleMouseMove);
    document.addEventListener('mouseup', handleMouseUp);

    return () => {
      document.removeEventListener('mousedown', handleMouseDown);
      document.removeEventListener('mousemove', handleMouseMove);
      document.removeEventListener('mouseup', handleMouseUp);
    };
  }, [editor, threshold]);

  useEffect(() => {
    if (!editor) {
      return;
    }

    const handleSelectionUpdate = () => {
      if (editor.state.selection.empty) {
        setVisible(false);
      }
    };

    editor.on('selectionUpdate', handleSelectionUpdate);

    return () => {
      editor.off('selectionUpdate', handleSelectionUpdate);
    };
  }, [editor]);

  return { visible };
}

/** The toolbar never covers code selections or a card's node selection. */
export function shouldShowSelectionToolbar(editor: Editor): boolean {
  const { selection } = editor.state;

  if (selection.empty) {
    return false;
  }

  if (selection instanceof NodeSelection) {
    return false;
  }

  for (let depth = selection.$from.depth; depth > 0; depth -= 1) {
    if (selection.$from.node(depth).type.name === 'codeBlock') {
      return false;
    }
  }

  return true;
}
