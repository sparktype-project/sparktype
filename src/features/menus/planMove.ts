import type { StructureNode } from '@/core/types';
import { findNodeByPath, updatePathsRecursively } from '@/core/services/fileTree.service';
import type { LocalSiteData } from '@/core/types';
import { getAddress } from './menuTree';
import { getMovedAddress, getPageAddress } from '@/core/services/pageAddress.service';

function countDescendants(node: StructureNode): number {
  return (node.children ?? []).reduce((total, child) => total + 1 + countDescendants(child), 0);
}

export interface MovePlan {
  /** The page to nest under, or null for the top level. */
  parentPath: string | null;
  /** Position among the new siblings once the page is removed, as `repositionNode` expects: last. */
  index: number;
  from: string;
  to: string;
  parentChanged: boolean;
  /** Another page already has the address this move would give the page. */
  taken: boolean;
  /** How many pages under the page change address with it. */
  affectedCount: number;
  /** The page's file path after the move. Not always its address (a collection page keeps its own). */
  newPath: string;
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

function collectPaths(nodes: StructureNode[], skip: StructureNode, into: Set<string>) {
  for (const node of nodes) {
    if (node === skip) continue;
    into.add(node.path);
    if (node.children) collectPaths(node.children, skip, into);
  }
}

/**
 * True when moving `active` (to the path `moved` has) would land on a page that already exists,
 * in the page structure or among `existingPaths` (content files).
 */
export function isMoveTaken(structure: StructureNode[], active: StructureNode, moved: StructureNode, existingPaths: Iterable<string> = []): boolean {
  if (moved.path === active.path) return false;
  const taken = new Set<string>(existingPaths);
  collectPaths(structure, active, taken);
  return taken.has(moved.path);
}

/**
 * Works out what moving a page under a chosen parent (or to the top level) does: where it lands
 * and its address before and after. Null when the move is not allowed: the homepage, an unknown
 * page, or a parent that is the page itself or one of its own pages.
 */
export function planMove(args: { structure: StructureNode[]; activePath: string; parentPath: string | null; existingPaths?: Iterable<string>; site?: Pick<LocalSiteData, 'manifest' | 'contentFiles'> }): MovePlan | null {
  const { structure, activePath, parentPath, existingPaths, site } = args;
  const active = findNodeByPath(structure, activePath);
  const currentParent = findParentPath(structure, activePath);
  if (!active || currentParent === undefined || activePath === structure[0]?.path) return null;
  if (parentPath && contains(active, parentPath)) return null;

  const siblings = (parentPath ? findNodeByPath(structure, parentPath)?.children ?? [] : structure)
    .filter((n) => n.path !== activePath);
  const parentDir = parentPath ? parentPath.replace(/\.md$/, '') : 'content';
  const moved = updatePathsRecursively(active, parentDir);
  return {
    parentPath,
    index: siblings.length,
    // With the site at hand the addresses follow the builder's rules (a collection page keeps its own).
    from: site ? getPageAddress(active, site) : getAddress(active.slug, false),
    to: site ? getMovedAddress(active, moved, site) : getAddress(moved.slug, false),
    parentChanged: parentPath !== currentParent,
    taken: isMoveTaken(structure, active, moved, existingPaths),
    affectedCount: countDescendants(active),
    newPath: moved.path,
  };
}
