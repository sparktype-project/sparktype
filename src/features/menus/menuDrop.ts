import { arrayMove } from '@dnd-kit/sortable';
import type { StructureNode } from '@/core/types';
import { findNodeByPath, updatePathsRecursively } from '@/core/services/fileTree.service';
import { getAddress, type MenuRow } from './menuTree';

export type MenuDropRefusal = 'homepage' | 'collection' | 'own-descendant' | 'too-deep';

export type MenuDrop =
  | {
      ok: true;
      /** The page to nest under, or null for the top level. */
      parentPath: string | null;
      /** Position among all real siblings once the dragged page is removed, as `repositionNode` expects. */
      index: number;
      parentChanged: boolean;
      from: string;
      to: string;
    }
  | { ok: false; reason: MenuDropRefusal };

const MAX_DEPTH = 2;

export function dropRefusalMessage(reason: MenuDropRefusal): string {
  switch (reason) {
    case 'homepage': return "The homepage stays where it is";
    case 'collection': return "A collection page can't have pages under it";
    case 'own-descendant': return "A page can't go under one of its own pages";
    case 'too-deep': return "Menus can go two levels deep";
  }
}

function subtreeHeight(node: StructureNode): number {
  return node.children?.length ? 1 + Math.max(...node.children.map(subtreeHeight)) : 0;
}

/** Works out where a dragged header row lands and what that does to its address. */
export function resolveMenuDrop(args: {
  structure: StructureNode[];
  rows: MenuRow[];
  activePath: string;
  overPath: string;
  offsetX: number;
  indentWidth?: number;
}): MenuDrop {
  const { structure, rows, activePath, overPath, offsetX, indentWidth = 24 } = args;
  const activeIndex = rows.findIndex((r) => r.path === activePath);
  const overIndex = rows.findIndex((r) => r.path === overPath);
  const active = rows[activeIndex];
  const activeNode = findNodeByPath(structure, activePath);
  if (!active || overIndex < 0 || !activeNode) return { ok: false, reason: 'homepage' };
  if (active.isHomepage) return { ok: false, reason: 'homepage' };

  for (let row = rows[overIndex]; row; row = rows.find((r) => r.path === row.parentPath)!) {
    if (row.path === activePath) return { ok: false, reason: 'own-descendant' };
    if (!row.parentPath) break;
  }

  const moved = arrayMove(rows, activeIndex, overIndex);
  const previous = moved[overIndex - 1];
  const next = moved[overIndex + 1];
  const projected = active.depth + Math.round(offsetX / indentWidth);
  const depth = Math.max(next ? next.depth : 0, Math.min(projected, previous ? previous.depth + 1 : 0));

  let parentPath: string | null = null;
  if (depth > 0 && previous) {
    if (depth > previous.depth) parentPath = previous.path;
    else parentPath = [...moved.slice(0, overIndex)].reverse().find((r) => r.depth === depth)?.parentPath ?? null;
  }

  const parentRow = parentPath ? rows.find((r) => r.path === parentPath) : undefined;
  if (parentRow?.isCollection) return { ok: false, reason: 'collection' };
  if (parentRow?.isHomepage) return { ok: false, reason: 'homepage' };
  if (depth + subtreeHeight(activeNode) > MAX_DEPTH) return { ok: false, reason: 'too-deep' };

  const siblings = (parentPath ? findNodeByPath(structure, parentPath)?.children ?? [] : structure)
    .filter((n) => n.path !== activePath);
  const before = [...moved.slice(0, overIndex)].reverse().find((r) => r.parentPath === parentPath && r.depth === depth);
  let index = before ? siblings.findIndex((n) => n.path === before.path) + 1 : 0;
  if (!parentPath) index = Math.max(index, 1); // the homepage stays first

  const parentDir = parentPath ? parentPath.replace(/\.md$/, '') : 'content';
  const moves = updatePathsRecursively(activeNode, parentDir);
  return {
    ok: true,
    parentPath,
    index,
    parentChanged: parentPath !== active.parentPath,
    from: getAddress(activeNode.slug, false),
    to: getAddress(moves.slug, false),
  };
}
