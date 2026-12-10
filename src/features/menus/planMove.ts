import type { StructureNode } from '@/core/types';
import { findNodeByPath, updatePathsRecursively } from '@/core/services/fileTree.service';
import { getAddress } from './menuTree';

export interface MovePlan {
  /** The page to nest under, or null for the top level. */
  parentPath: string | null;
  /** Position among the new siblings once the page is removed, as `repositionNode` expects: last. */
  index: number;
  from: string;
  to: string;
  parentChanged: boolean;
}

function findParentPath(nodes: StructureNode[], path: string, parentPath: string | null = null): string | null | undefined {
  for (const node of nodes) {
    if (node.path === path) return parentPath;
    const found = node.children && findParentPath(node.children, path, node.path);
    if (found !== undefined) return found;
  }
  return undefined;
}

function contains(node: StructureNode, path: string): boolean {
  return node.path === path || (node.children ?? []).some((child) => contains(child, path));
}

/**
 * Works out what moving a page under a chosen parent (or to the top level) does: where it lands
 * and its address before and after. Null when the move is not allowed: the homepage, an unknown
 * page, or a parent that is the page itself or one of its own pages.
 */
export function planMove(args: { structure: StructureNode[]; activePath: string; parentPath: string | null }): MovePlan | null {
  const { structure, activePath, parentPath } = args;
  const active = findNodeByPath(structure, activePath);
  const currentParent = findParentPath(structure, activePath);
  if (!active || currentParent === undefined || activePath === structure[0]?.path) return null;
  if (parentPath && contains(active, parentPath)) return null;

  const siblings = (parentPath ? findNodeByPath(structure, parentPath)?.children ?? [] : structure)
    .filter((n) => n.path !== activePath);
  const parentDir = parentPath ? parentPath.replace(/\.md$/, '') : 'content';
  return {
    parentPath,
    index: siblings.length,
    from: getAddress(active.slug, false),
    to: getAddress(updatePathsRecursively(active, parentDir).slug, false),
    parentChanged: parentPath !== currentParent,
  };
}
