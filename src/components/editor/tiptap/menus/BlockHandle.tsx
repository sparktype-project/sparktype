import { useRef } from 'react';
import type { Editor } from '@tiptap/react';
import { DragHandle } from '@tiptap/extension-drag-handle-react';
import { GripVertical, Plus } from 'lucide-react';

/**
 * Fixed positioning lets the handle float over the sidebar gutter instead of being clipped by the
 * editor pane's scroll container. This must be a module-level constant: DragHandle lists it as an
 * effect dependency, so a new object per render would unregister and re-register the plugin on
 * every render, which tears down the slash menu's plugin view.
 */
const HANDLE_POSITION_CONFIG = { placement: 'left-start', strategy: 'fixed' } as const;

export interface BlockHandleProps {
  editor: Editor;
}

/**
 * The gutter controls shown beside the hovered top-level block: a grip for
 * dragging and a "+" that opens the slash menu under that block.
 */
export function BlockHandle({ editor }: BlockHandleProps) {
  const positionRef = useRef<number | null>(null);

  return (
    <DragHandle
      editor={editor}
      className="editor-block-handle"
      computePositionConfig={HANDLE_POSITION_CONFIG}
      onNodeChange={({ pos }) => {
        positionRef.current = pos;
      }}
    >
      <div className="editor-block-handle__controls" contentEditable={false}>
        <span
          className="editor-block-handle__grip"
          role="button"
          tabIndex={-1}
          aria-label="Drag block"
          title="Drag block"
        >
          <GripVertical className="h-4 w-4" aria-hidden />
        </span>
        <button
          type="button"
          className="editor-block-handle__button"
          aria-label="Insert block"
          title="Insert block"
          onClick={() => {
            editor.commands.openSlashMenu(positionRef.current ?? undefined);
          }}
        >
          <Plus className="h-4 w-4" aria-hidden />
        </button>
      </div>
    </DragHandle>
  );
}
