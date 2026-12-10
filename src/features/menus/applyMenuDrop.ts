import type { StructureNode } from '@/core/types';
import type { MenuRow } from './menuTree';
import { dropRefusalMessage, resolveMenuDrop } from './menuDrop';
import { findNodeByPath } from '@/core/services/fileTree.service';

function countDescendants(node: StructureNode | undefined | null): number {
  return (node?.children ?? []).reduce((total, child) => total + 1 + countDescendants(child), 0);
}

function findSiblings(nodes: StructureNode[], path: string): StructureNode[] | undefined {
  if (nodes.some((n) => n.path === path)) return nodes;
  for (const n of nodes) {
    const found = n.children && findSiblings(n.children, path);
    if (found) return found;
  }
}

export interface PendingMove {
  activePath: string;
  parentPath: string | null;
  index: number;
  title: string;
  from: string;
  to: string;
  confirmLabel: string;
  affectedCount: number;
}

/**
 * Turns a finished drag into an action: refuses it, asks first when the address would change,
 * or repositions at once. Kept apart from the component so it can be tested without drag events.
 */
export function applyMenuDrop(args: {
  structure: StructureNode[];
  rows: MenuRow[];
  activePath: string;
  overPath: string;
  offsetX: number;
  reposition: (path: string, parentPath: string | null, index: number) => void;
  askToConfirm: (move: PendingMove) => void;
  refuse: (message: string) => void;
}) {
  const { structure, rows, activePath, overPath, offsetX, reposition, askToConfirm, refuse } = args;
  if (activePath === overPath && offsetX === 0) return;
  const drop = resolveMenuDrop({ structure, rows, activePath, overPath, offsetX });
  if (!drop.ok) return refuse(dropRefusalMessage(drop.reason));

  // Dropped back where it was (same parent, same place; sideways drift only): nothing to save.
  if (!drop.parentChanged) {
    const siblings = findSiblings(structure, activePath);
    if (siblings && siblings.findIndex((n) => n.path === activePath) === drop.index) return;
    return reposition(activePath, drop.parentPath, drop.index);
  }
  // A move that does not change the address (a collection page) has nothing to confirm.
  if (drop.from === drop.to) return reposition(activePath, drop.parentPath, drop.index);

  const label = rows.find((r) => r.path === activePath)?.label ?? 'page';
  const parentLabel = rows.find((r) => r.path === drop.parentPath)?.label;
  askToConfirm({
    activePath,
    parentPath: drop.parentPath,
    index: drop.index,
    title: parentLabel ? `Move ${label} under ${parentLabel}?` : `Move ${label} to the top level?`,
    from: drop.from,
    to: drop.to,
    confirmLabel: `Move ${label}`,
    affectedCount: countDescendants(findNodeByPath(structure, activePath)),
  });
}
