import type { LocalSiteData, StructureNode } from '@/core/types';
import { getItemStatus } from '@/features/collections/collectionData';
import { getPageAddress } from '@/core/services/pageAddress.service';
import { getPageListing } from '@/core/services/collectionPage.service';

export interface MenuRow {
  path: string;
  parentPath: string | null;
  depth: number;
  label: string;
  address: string;
  isDraft: boolean;
  isHomepage: boolean;
  isCollection: boolean;
  /** The page's own header flag. */
  visible: boolean;
  /** An ancestor is hidden, so the builder leaves this page out of the menu. */
  hiddenByParent: boolean;
  /** The page is published now: not a draft and not scheduled for later. */
  isPublic: boolean;
}

type SiteInput = Pick<LocalSiteData, 'manifest' | 'contentFiles'>;

export function getAddress(slug: string, isHomepage: boolean): string {
  return isHomepage || slug === '' ? '/' : `/${slug}`;
}

/** Deepest level a page can sit at and still show in the menu (top level is 0). */
export const MAX_MENU_DEPTH = 2;

const inHeader = (node: StructureNode) => node.navOrder !== undefined;

/**
 * One row per page in tree order (collection pages included, their items not). `visible` is the
 * page's own header flag; `hiddenByParent` is set when an ancestor is hidden, because the builder
 * never shows a child under a hidden parent. A draft or scheduled page is not built at all and its
 * published children move up into its place, so it passes its parent's state on to them instead of
 * adding its own. The rows that are `visible && !hiddenByParent` are
 * exactly what `generateNavLinks` gives the themes.
 */
export function getMenuRows(site: SiteInput, now: number = Date.now()): MenuRow[] {
  const { structure } = site.manifest;
  const homepagePath = structure[0]?.path;
  const files = new Map((site.contentFiles ?? []).map((f) => [f.path, f]));
  const rows: MenuRow[] = [];

  const walk = (nodes: StructureNode[], parentPath: string | null, depth: number, parentHidden: boolean) => {
    for (const node of nodes) {
      if (node.type !== 'page') continue;
      const frontmatter = files.get(node.path)?.frontmatter;
      const isCollection = frontmatter ? getPageListing(frontmatter) !== null : false;
      const isHomepage = node.path === homepagePath;
      const visible = inHeader(node);
      const isPublic = getItemStatus(frontmatter ?? {}, now) === 'published';
      rows.push({
        path: node.path,
        parentPath,
        depth,
        label: node.menuTitle || node.title,
        address: isHomepage ? '/' : getPageAddress(node, site),
        isDraft: frontmatter?.published === false,
        isHomepage,
        isCollection,
        visible,
        hiddenByParent: parentHidden,
        isPublic,
      });
      if (node.children?.length && !isCollection) {
        walk(node.children, node.path, depth + 1, isPublic ? parentHidden || !visible : parentHidden);
      }
    }
  };
  walk(structure, null, 0, false);
  return rows;
}

export interface ParentOption {
  /** The page to nest under, or null for the top level. */
  path: string | null;
  label: string;
  address: string;
  depth: number;
}

function subtreeHeight(node: StructureNode): number {
  return node.children?.length ? 1 + Math.max(...node.children.map(subtreeHeight)) : 0;
}

function isWithin(node: StructureNode, path: string): boolean {
  return node.path === path || (node.children ?? []).some((child) => isWithin(child, path));
}

/**
 * The places a page can be moved to: the top level, or under a page that is not the page itself,
 * one of its pages, a collection page or the homepage, and not so deep that the page and its
 * own pages would pass `MAX_MENU_DEPTH`. Empty for the homepage and for an unknown page.
 */
export function getParentOptions(site: SiteInput, activePath: string): ParentOption[] {
  const { structure } = site.manifest;
  const findNode = (nodes: StructureNode[]): StructureNode | undefined => {
    for (const n of nodes) {
      if (n.path === activePath) return n;
      const found = n.children && findNode(n.children);
      if (found) return found;
    }
  };
  const active = findNode(structure);
  if (!active || activePath === structure[0]?.path) return [];
  const height = subtreeHeight(active);

  const options: ParentOption[] = [{ path: null, label: 'Top level', address: '/', depth: -1 }];
  for (const row of getMenuRows(site)) {
    if (row.isHomepage || row.isCollection || isWithin(active, row.path)) continue;
    if (row.depth + 1 + height > MAX_MENU_DEPTH) continue;
    options.push({ path: row.path, label: row.label, address: row.address, depth: row.depth });
  }
  return options;
}

/**
 * For each page the builder leaves out because an ancestor is hidden, the label of the nearest
 * ancestor that is really hiding it: hidden itself and built (a draft passes its parent's state on).
 */
export function getHiddenWith(rows: MenuRow[]): Map<string, string> {
  const byPath = new Map(rows.map((r) => [r.path, r]));
  const result = new Map<string, string>();
  for (const row of rows) {
    if (!row.hiddenByParent) continue;
    let ancestor = row.parentPath ? byPath.get(row.parentPath) : undefined;
    while (ancestor && !(ancestor.isPublic && !ancestor.visible)) {
      ancestor = ancestor.parentPath ? byPath.get(ancestor.parentPath) : undefined;
    }
    if (ancestor) result.set(row.path, ancestor.label);
  }
  return result;
}
