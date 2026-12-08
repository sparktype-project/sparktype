import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import type { Transaction } from '@tiptap/pm/state';
import {
  COLUMNS_MAX,
  COLUMNS_MIN,
  type ColumnsSettings,
} from '@/core/services/renderer/columnsContract';

/**
 * Pure ProseMirror helpers for the columns card.
 *
 * The `:::column` children are the source of truth; the `count` attribute is
 * only written for readability. Changing the count therefore rewrites the
 * children in the same transaction, so a single undo puts the previous layout
 * back and no content is ever dropped.
 */

function clampCount(value: number): number {
  if (!Number.isFinite(value)) {
    return COLUMNS_MIN;
  }

  return Math.min(COLUMNS_MAX, Math.max(COLUMNS_MIN, Math.trunc(value)));
}

function countAttrs(attrs: Record<string, unknown>, count: number): Partial<ColumnsSettings> {
  const tablet = Number(attrs.tablet);
  const mobile = Number(attrs.mobile);

  return {
    count,
    tablet: Number.isFinite(tablet) ? Math.min(tablet, count) : Math.min(2, count),
    mobile: Number.isFinite(mobile) ? Math.min(mobile, count) : Math.min(1, count),
  };
}

/** An empty column always holds one paragraph so it satisfies `block+`. */
function emptyColumn(node: ProseMirrorNode): ProseMirrorNode {
  const paragraph = node.type.schema.nodes.paragraph.create();

  return node.type.create(node.attrs, paragraph);
}

function appendBlocks(into: ProseMirrorNode, extra: ProseMirrorNode): ProseMirrorNode {
  const blocks: ProseMirrorNode[] = [];

  into.forEach((child) => blocks.push(child));
  extra.forEach((child) => blocks.push(child));

  if (blocks.length === 0) {
    blocks.push(into.type.schema.nodes.paragraph.create());
  }

  return into.type.create(into.attrs, blocks);
}

/**
 * Set the number of `:::column` children on the columns node at `pos`.
 *
 * Raising the count appends empty columns. Lowering it appends the content of
 * the removed columns, in order, to the last kept column. Counts clamp to
 * 1 to 12. The change is one `replaceWith` step, so one undo reverses it.
 */
export function setColumnCount(tr: Transaction, pos: number, count: number): Transaction {
  const node = tr.doc.nodeAt(pos);

  if (!node || node.type.name !== 'columns' || node.childCount === 0) {
    return tr;
  }

  const target = clampCount(count);

  if (target === node.childCount) {
    return tr;
  }

  const children: ProseMirrorNode[] = [];

  if (target > node.childCount) {
    for (let index = 0; index < node.childCount; index += 1) {
      children.push(node.child(index));
    }

    const template = node.child(0);

    for (let index = node.childCount; index < target; index += 1) {
      children.push(emptyColumn(template));
    }
  } else {
    for (let index = 0; index < target - 1; index += 1) {
      children.push(node.child(index));
    }

    let last = node.child(target - 1);

    for (let index = target; index < node.childCount; index += 1) {
      last = appendBlocks(last, node.child(index));
    }

    children.push(last);
  }

  const next = node.type.create({ ...node.attrs, ...countAttrs(node.attrs, target) }, children);

  return tr.replaceWith(pos, pos + node.nodeSize, next);
}
