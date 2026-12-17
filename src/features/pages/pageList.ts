import type { Collection, LocalSiteData, StructureNode } from '@/core/types';
import { getItemStatus, type ItemStatus, type ItemStatusFilter } from '@/features/collections/collectionData';
import { getScheduledLabel } from '@/core/services/scheduleFormat';
import { getMenuRows } from '@/features/menus/menuTree';
import { getCollectionContent, getCollections } from '@/core/services/collections.service';
import { getPageListing } from '@/core/services/collectionPage.service';

export interface PageListRow {
  path: string;
  /** The page's slug, for its editor address. */
  slug: string;
  title: string;
  address: string;
  isHomepage: boolean;
  status: ItemStatus;
  scheduledLabel: string | null;
  /** The built site's header menu shows this page. */
  inMenu: boolean;
  /** For a listing, the existing collections it lists and their combined item count. */
  lists: { names: string[]; itemCount: number; hasCollectionId: boolean } | null;
}

type SiteInput = Pick<LocalSiteData, 'manifest' | 'contentFiles'>;

function collectTitles(nodes: StructureNode[], into: Map<string, string>) {
  for (const node of nodes) {
    into.set(node.path, node.title);
    if (node.children) collectTitles(node.children, into);
  }
}

/** One row per page in tree order for the Pages screen. */
export function getPageListRows(site: SiteInput, now: number): PageListRow[] {
  const files = new Map((site.contentFiles ?? []).map((f) => [f.path, f]));
  const titles = new Map<string, string>();
  collectTitles(site.manifest.structure, titles);
  const collections = getCollections(site.manifest);
  const listsFor = (frontmatter: Record<string, unknown>): PageListRow['lists'] => {
    const listing = getPageListing(frontmatter as never);
    if (!listing) return null;
    const existing = listing.collectionIds
      .map((id) => collections.find((collection) => collection.id === id))
      .filter((collection): collection is Collection => Boolean(collection));
    return {
      names: existing.map((collection) => collection.name),
      itemCount: existing.reduce(
        (total, collection) => total + getCollectionContent(site, collection.id).length,
        0,
      ),
      hasCollectionId: listing.collectionIds.length > 0,
    };
  };
  return getMenuRows(site, now).map((row) => {
    const frontmatter = files.get(row.path)?.frontmatter ?? {};
    return {
      path: row.path,
      slug: row.path.replace(/^content\//, '').replace(/\.md$/, ''),
      title: titles.get(row.path) ?? row.label,
      address: row.address,
      isHomepage: row.isHomepage,
      status: getItemStatus(frontmatter, now),
      scheduledLabel: getScheduledLabel(frontmatter, now),
      inMenu: row.visible && !row.hiddenByParent && row.isPublic,
      lists: listsFor(frontmatter),
    };
  });
}

export function filterPageRows(rows: PageListRow[], filter: ItemStatusFilter, query: string): PageListRow[] {
  const needle = query.trim().toLowerCase();
  return rows.filter((row) => {
    if (filter !== 'all' && row.status !== filter) return false;
    return !needle || row.title.toLowerCase().includes(needle) || row.address.toLowerCase().includes(needle);
  });
}
