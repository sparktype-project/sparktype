import { arrayMove } from '@dnd-kit/sortable';
import type { StructureNode } from '@/core/types';
import { findNodeByPath, updatePathsRecursively } from '@/core/services/fileTree.service';
import { getAddress, MAX_MENU_DEPTH, type MenuRow } from './menuTree';
import { isMoveTaken } from './planMove';

export type MenuDropRefusal = 'homepage' | 'collection' | 'own-descendant' | 'too-deep' | 'taken';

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

export function dropRefusalMessage(reason: MenuDropRefusal): string {
  switch (reason) {
    case 'homepage': return "The homepage stays where it is";
    case 'collection': return "A collection page can't have pages under it";
    case 'own-descendant': return "A page can't go under one of its own pages";
    case 'taken': return "A page already has that address";
    case 'too-deep': return "Pages can nest two levels under a top-level item";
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

  // Over one of its own descendants (not over itself) means "put it inside itself".
  for (let row = overPath === activePath ? undefined : rows[overIndex]; row; row = rows.find((r) => r.path === row!.parentPath)) {
    if (row.path === activePath) return { ok: false, reason: 'own-descendant' };
  }

  // The page's own children travel with it, so they must not count as neighbours when projecting.
  const descendants = new Set<string>();
  for (const row of rows) {
    if (row.parentPath === activePath || (row.parentPath && descendants.has(row.parentPath))) descendants.add(row.path);
  }
  const flat = rows.filter((r) => !descendants.has(r.path));
  const flatActive = flat.findIndex((r) => r.path === activePath);
  const flatOver = flat.findIndex((r) => r.path === overPath);
  const moved = arrayMove(flat, flatActive, flatOver < 0 ? flatActive : flatOver);
  const at = flatOver < 0 ? flatActive : flatOver;
  const previous = moved[at - 1];
  const next = moved[at + 1];
  const projected = active.depth + Math.round(offsetX / indentWidth);
  const depth = Math.max(next ? next.depth : 0, Math.min(projected, previous ? previous.depth + 1 : 0));

  let parentPath: string | null = null;
  if (depth > 0 && previous) {
    if (depth > previous.depth) parentPath = previous.path;
    else parentPath = [...moved.slice(0, at)].reverse().find((r) => r.depth === depth)?.parentPath ?? null;
  }

  const parentRow = parentPath ? rows.find((r) => r.path === parentPath) : undefined;
  if (parentRow?.isCollection) return { ok: false, reason: 'collection' };
  if (parentRow?.isHomepage) return { ok: false, reason: 'homepage' };
  if (depth + subtreeHeight(activeNode) > MAX_MENU_DEPTH) return { ok: false, reason: 'too-deep' };

  const siblings = (parentPath ? findNodeByPath(structure, parentPath)?.children ?? [] : structure)
    .filter((n) => n.path !== activePath);
  const before = [...moved.slice(0, at)].reverse().find((r) => r.parentPath === parentPath && r.depth === depth);
  let index = before ? siblings.findIndex((n) => n.path === before.path) + 1 : 0;
  if (!parentPath) index = Math.max(index, 1); // the homepage stays first

  const parentDir = parentPath ? parentPath.replace(/\.md$/, '') : 'content';
  const moves = updatePathsRecursively(activeNode, parentDir);
  if (parentPath !== active.parentPath && isMoveTaken(structure, activeNode, moves)) return { ok: false, reason: 'taken' };
  return {
    ok: true,
    parentPath,
    index,
    parentChanged: parentPath !== active.parentPath,
    // A collection page is its collection's address wherever it sits, so a move does not change it.
    from: active.address,
    to: active.isCollection ? active.address : getAddress(moves.slug, false),
  };
}
