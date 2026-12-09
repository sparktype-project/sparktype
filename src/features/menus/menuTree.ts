import type { LocalSiteData, StructureNode } from '@/core/types';

export interface MenuRow {
  path: string;
  parentPath: string | null;
  depth: number;
  label: string;
  address: string;
  isDraft: boolean;
  isHomepage: boolean;
  isCollection: boolean;
}

type SiteInput = Pick<LocalSiteData, 'manifest' | 'contentFiles'>;

export function getAddress(slug: string, isHomepage: boolean): string {
  return isHomepage || slug === '' ? '/' : `/${slug}`;
}

const inHeader = (node: StructureNode) => node.navOrder !== undefined;

/** The rows of the header menu, in tree order, using the same rule as `generateNavLinks`. */
export function getMenuRows(site: SiteInput): MenuRow[] {
  const { structure } = site.manifest;
  const homepagePath = structure[0]?.path;
  const files = new Map((site.contentFiles ?? []).map((f) => [f.path, f]));
  const rows: MenuRow[] = [];

  const walk = (nodes: StructureNode[], parentPath: string | null, depth: number) => {
    for (const node of nodes) {
      if (node.type !== 'page' || !inHeader(node)) continue;
      const frontmatter = files.get(node.path)?.frontmatter;
      const isCollection = !!frontmatter?.collection;
      const isHomepage = node.path === homepagePath;
      rows.push({
        path: node.path,
        parentPath,
        depth,
        label: node.menuTitle || node.title,
        address: getAddress(node.slug, isHomepage),
        isDraft: frontmatter?.published === false,
        isHomepage,
        isCollection,
      });
      if (node.children?.length && !isCollection) walk(node.children, node.path, depth + 1);
    }
  };
  walk(structure, null, 0);
  return rows;
}

/** Pages that can be added to the header: not in it yet, under the top level or a header page. */
export function getAddablePages(site: SiteInput): Array<{ path: string; title: string; address: string }> {
  const { structure } = site.manifest;
  const homepagePath = structure[0]?.path;
  const files = new Map((site.contentFiles ?? []).map((f) => [f.path, f]));
  const out: Array<{ path: string; title: string; address: string }> = [];

  const walk = (nodes: StructureNode[]) => {
    for (const node of nodes) {
      if (node.type !== 'page') continue;
      const isCollection = !!files.get(node.path)?.frontmatter.collection;
      if (!inHeader(node) && node.path !== homepagePath) {
        out.push({ path: node.path, title: node.menuTitle || node.title, address: getAddress(node.slug, false) });
      }
      // Only flagged pages open their children to the menu.
      if (inHeader(node) && node.children?.length && !isCollection) walk(node.children);
    }
  };
  walk(structure);
  return out;
}
