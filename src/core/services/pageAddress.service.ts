import type { LocalSiteData, StructureNode } from '@/core/types';
import { generateExportUrl } from '@/core/services/urlUtils.service';

type SiteInput = Pick<LocalSiteData, 'manifest' | 'contentFiles'>;

/**
 * The address the built site gives a page: `/` for the homepage, a collection page's collection
 * id, otherwise its path from the content folder. This is the URL rule the builder uses, so what
 * the screens show is what visitors get.
 */
export function getPageAddress(node: StructureNode, site: SiteInput): string {
  const url = generateExportUrl(node, site.manifest, undefined, site);
  return url === '' ? '/' : `/${url}`;
}

/**
 * The address a page will have after a move: `moved` is the same page at its new path. A
 * collection page does not change address (it is its collection's id), so it keeps its own.
 */
export function getMovedAddress(node: StructureNode, moved: StructureNode, site: SiteInput): string {
  const file = site.contentFiles?.find((f) => f.path === node.path);
  // Only the plain `collection: <id>` setting names the collection outright. The older
  // object-style setting matches a collection by the page's slug, so it follows the page.
  if (typeof file?.frontmatter.collection === 'string') return getPageAddress(node, site);
  return moved.slug === '' ? '/' : `/${moved.slug}`;
}
