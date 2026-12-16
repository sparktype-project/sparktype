import type { Manifest, MarkdownFrontmatter, ParsedMarkdownFile, LocalSiteData } from '@/core/types';
import { getCollectionContent, getCollections } from '@/core/services/collections.service';
import { getListingPages } from '@/core/services/collectionPage.service';
import { getScheduledLabel } from '@/core/services/scheduleFormat';
import { getTagsByIds, getTag } from '@/core/services/tags.service';

export type ItemStatus = 'draft' | 'scheduled' | 'published';
export type ItemStatusFilter = 'all' | ItemStatus;

export interface CollectionSummary {
  id: string;
  name: string;
  /** Where the collection's items live on the site, such as `/news`. */
  address: string;
  itemCount: number;
  /** The date of the newest item, when any item has one. */
  latestDate: string | null;
  /** The pages that list this collection, in tree order. */
  pages: Array<{ path: string; slug: string; title: string }>;
}

/** Where an item stands: held back as a draft, waiting for its schedule, or live. */
export function getItemStatus(frontmatter: { published?: unknown; publishAt?: unknown }, now: number): ItemStatus {
  if (frontmatter.published === false) return 'draft';
  return getScheduledLabel(frontmatter, now) ? 'scheduled' : 'published';
}

export function filterItemsByStatus(items: ParsedMarkdownFile[], filter: ItemStatusFilter, now: number): ParsedMarkdownFile[] {
  if (filter === 'all') return items;
  return items.filter((item) => getItemStatus(item.frontmatter, now) === filter);
}

/** The names of the tags an item carries, across all tag groups, in the order they are stored. */
export function getItemTagNames(manifest: Manifest, frontmatter: Pick<MarkdownFrontmatter, 'tags'>): string[] {
  const ids = Object.values(frontmatter.tags ?? {}).flat();
  return getTagsByIds(manifest, ids).map((tag) => tag.name);
}

function itemTagIds(frontmatter: Pick<MarkdownFrontmatter, 'tags'>): string[] {
  return Object.values(frontmatter.tags ?? {}).flat();
}

/** Keeps the items that carry the tag. A null tag keeps everything. */
export function filterItemsByTag(items: ParsedMarkdownFile[], tagId: string | null): ParsedMarkdownFile[] {
  if (!tagId) return items;
  return items.filter((item) => itemTagIds(item.frontmatter).includes(tagId));
}

/** The tags that at least one item carries, sorted by name, for the tag filter. Unknown ids are skipped. */
export function getTagsInUse(manifest: Manifest, items: ParsedMarkdownFile[]): Array<{ id: string; name: string }> {
  const ids = new Set(items.flatMap((item) => itemTagIds(item.frontmatter)));
  return [...ids]
    .map((id) => getTag(manifest, id))
    .filter((tag): tag is NonNullable<typeof tag> => tag !== null)
    .map((tag) => ({ id: tag.id, name: tag.name }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

function dateValue(value: unknown): number | null {
  if (typeof value !== 'string') return null;
  const time = new Date(value).getTime();
  return Number.isNaN(time) ? null : time;
}

/** One row per collection for the Collections screen. */
export function summariseCollections(site: Pick<LocalSiteData, 'manifest' | 'contentFiles'>): CollectionSummary[] {
  return getCollections(site.manifest).map((collection) => {
    const items = getCollectionContent(site, collection.id);
    let latest: { time: number; raw: string } | null = null;
    for (const item of items) {
      const time = dateValue(item.frontmatter.date);
      if (time !== null && (!latest || time > latest.time)) latest = { time, raw: item.frontmatter.date as string };
    }
    return {
      id: collection.id,
      name: collection.name,
      address: `/${collection.contentPath.replace(/^content\//, '').replace(/\/$/, '')}`,
      itemCount: items.length,
      latestDate: latest?.raw ?? null,
      pages: getListingPages(site, collection.id),
    };
  });
}
