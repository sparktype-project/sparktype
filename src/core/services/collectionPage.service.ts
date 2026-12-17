import type { LocalSiteData, MarkdownFrontmatter, StructureNode } from '@/core/types';
import { slugify } from '@/core/libraries/utils';
import { getPageAddress } from '@/core/services/pageAddress.service';

export interface PageListing {
  collectionIds: string[];
}

type ListingFrontmatter = Pick<MarkdownFrontmatter, 'layoutConfig' | 'displayCollection'> & {
  collection?: unknown;
};

/**
 * The one place that decides whether a page is a collection listing, and which
 * collections it lists. A page is a listing when it carries any of the old or new
 * signals: a `layoutConfig.collectionId`, a legacy `collection` field (string or the
 * older object form), or `displayCollection: true`. A half-set-up page with none of
 * the ids is still a listing with an empty list so it opens in the display editor.
 */
export function getPageListing(frontmatter: ListingFrontmatter): PageListing | null {
  const legacy = frontmatter.collection;
  const legacyString = typeof legacy === 'string' && legacy.trim() !== '' ? legacy : null;
  const legacyObject = typeof legacy === 'object' && legacy !== null;
  const layoutCollectionId =
    typeof frontmatter.layoutConfig?.collectionId === 'string' &&
    frontmatter.layoutConfig.collectionId.trim() !== ''
      ? frontmatter.layoutConfig.collectionId
      : null;
  const halfSetUp = frontmatter.displayCollection === true;

  const collectionIds: string[] = [];
  for (const id of [legacyString, layoutCollectionId]) {
    if (id && !collectionIds.includes(id)) collectionIds.push(id);
  }

  if (collectionIds.length > 0 || legacyObject || halfSetUp) {
    return { collectionIds };
  }
  return null;
}

/** The pages in the manifest structure that list a collection, in tree order. */
export function getListingPages(
  site: Pick<LocalSiteData, 'manifest' | 'contentFiles'>,
  collectionId: string,
): Array<{ path: string; slug: string; title: string }> {
  const files = new Map((site.contentFiles ?? []).map((file) => [file.path, file]));
  const pages: Array<{ path: string; slug: string; title: string }> = [];

  const walk = (nodes: StructureNode[]) => {
    for (const node of nodes) {
      if (node.type === 'page') {
        const frontmatter = files.get(node.path)?.frontmatter;
        const listing = frontmatter ? getPageListing(frontmatter) : null;
        if (listing?.collectionIds.includes(collectionId)) {
          pages.push({ path: node.path, slug: node.slug, title: node.title });
        }
      }
      if (node.children?.length) walk(node.children);
    }
  };

  walk(site.manifest.structure ?? []);
  return pages;
}

/**
 * Cleans a typed page address: trim spaces, allow a leading or trailing slash, and slugify.
 * A slash left inside the address names a nested path, which a single page address cannot be,
 * so it is refused with null.
 */
export function cleanPageAddress(value: string): string | null {
  const trimmed = value.trim().replace(/^\/+/, '').replace(/\/+$/, '');
  if (trimmed.includes('/')) return null;
  return slugify(trimmed);
}

/**
 * Whether any page already owns the slug: either a content file has that slug, or a page
 * carrying the old `collection` field has that address (a legacy collection page's address
 * is its collection id, not its slug).
 */
export function isSlugTaken(
  site: Pick<LocalSiteData, 'contentFiles'> & Partial<Pick<LocalSiteData, 'manifest'>>,
  slug: string,
): boolean {
  if ((site.contentFiles ?? []).some((file) => file.slug === slug)) return true;

  const manifest = site.manifest;
  if (!manifest) return false;
  const files = new Map((site.contentFiles ?? []).map((file) => [file.path, file]));
  const matchesLegacyAddress = (nodes: StructureNode[]): boolean => {
    for (const node of nodes) {
      if (node.type === 'page') {
        const frontmatter = files.get(node.path)?.frontmatter;
        if (frontmatter?.collection) {
          const address = getPageAddress(node, { manifest, contentFiles: site.contentFiles });
          const owner = address === '/' ? '' : address.replace(/^\/+/, '').replace(/\/+$/, '');
          if (owner === slug) return true;
        }
      }
      if (node.children?.length && matchesLegacyAddress(node.children)) return true;
    }
    return false;
  };

  return matchesLegacyAddress(manifest.structure ?? []);
}
