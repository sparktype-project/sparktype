import { Extension, type CommandProps } from '@tiptap/core';
import { NodeSelection, Selection } from '@tiptap/pm/state';

export type BlockMoveDirection = 'up' | 'down';

/**
 * Move the top-level block containing the selection one sibling up or down.
 *
 * Only depth-1 siblings move: dragging and Alt+Arrow do not reorder content
 * inside columns, lists or cards. The selection is kept inside the moved block
 * so repeated presses keep moving the same block.
 */
function moveBlock(direction: BlockMoveDirection) {
  return ({ state, dispatch }: CommandProps): boolean => {
    const { selection } = state;
    const doc = state.doc;

    // Find the top-level block that holds the selection. Scanning offsets
    // rather than using $from.before(1) also handles a NodeSelection, whose
    // $from sits on the document itself.
    let index = -1;
    let blockStart = 0;
    let offset = 0;

    for (let candidate = 0; candidate < doc.childCount; candidate += 1) {
      const node = doc.child(candidate);

      if (selection.from >= offset && selection.from < offset + node.nodeSize) {
        index = candidate;
        blockStart = offset;
        break;
      }

      offset += node.nodeSize;
    }

    if (index === -1) {
      return false;
    }

    const targetIndex = direction === 'up' ? index - 1 : index + 1;

    if (targetIndex < 0 || targetIndex >= doc.childCount) {
      return false;
    }

    if (!dispatch) {
      return true;
    }

    const block = doc.child(index);
    const sibling = doc.child(targetIndex);
    const blockEnd = blockStart + block.nodeSize;
    const start = direction === 'up' ? blockStart - sibling.nodeSize : blockStart;
    const end = direction === 'up' ? blockEnd : blockEnd + sibling.nodeSize;

    const tr = state.tr.replaceWith(
      start,
      end,
      direction === 'up' ? [block, sibling] : [sibling, block],
    );

    const movedStart = direction === 'up' ? start : start + sibling.nodeSize;

    if (block.isAtom || block.textContent === '' || selection instanceof NodeSelection) {
      tr.setSelection(NodeSelection.create(tr.doc, movedStart));
    } else {
      const cursorOffset = Math.max(0, selection.from - blockStart);
      // Keep the cursor inside the moved block. A caret at the block's end
      // would otherwise resolve forward into the following sibling, so clamp
      // to the last position inside the block and resolve backwards.
      const cursor = Math.min(
        Math.max(movedStart + cursorOffset, movedStart + 1),
        Math.min(movedStart + block.nodeSize - 1, tr.doc.content.size),
      );

      tr.setSelection(Selection.near(tr.doc.resolve(cursor), -1));
    }

    tr.scrollIntoView();
    dispatch(tr);
    return true;
  };
}

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    moveBlock: {
      moveBlockUp: () => ReturnType;
      moveBlockDown: () => ReturnType;
    };
  }
}

export const MoveBlock = Extension.create({
  name: 'moveBlock',

  addCommands() {
    return {
      moveBlockUp: () => moveBlock('up'),
      moveBlockDown: () => moveBlock('down'),
    };
  },

  addKeyboardShortcuts() {
    return {
      'Alt-ArrowUp': () => this.editor.commands.moveBlockUp(),
      'Alt-ArrowDown': () => this.editor.commands.moveBlockDown(),
    };
  },
});
