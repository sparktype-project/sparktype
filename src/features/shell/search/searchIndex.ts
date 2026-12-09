import type { LocalSiteData } from '@/core/types';

export interface SearchEntry {
  id: string;
  kind: 'page' | 'item' | 'collection' | 'tag-group';
  title: string;
  subtitle: string;
  to: string;
}

const DEFAULT_LIMIT = 20;

function slugFromPath(path: string): string {
  return path.replace(/^content\//, '').replace(/\.md$/, '');
}

/** Everything the author can open from the search box, for one site. */
export function buildSearchIndex(site: LocalSiteData): SearchEntry[] {
  const { siteId, manifest } = site;
  const collections = manifest.collections ?? [];
  const entries: SearchEntry[] = [];

  for (const file of site.contentFiles ?? []) {
    const slug = slugFromPath(file.path);
    const isItem = collections.some((collection) => file.path.startsWith(collection.contentPath));
    entries.push({
      id: `${isItem ? 'item' : 'page'}:${file.path}`,
      kind: isItem ? 'item' : 'page',
      title: file.frontmatter.title || slug,
      subtitle: `/${slug}`,
      to: `/sites/${siteId}/edit/content/${slug}`,
    });
  }

  for (const collection of collections) {
    entries.push({
      id: `collection:${collection.id}`,
      kind: 'collection',
      title: collection.name,
      subtitle: 'Collection',
      to: `/sites/${siteId}/collections/${collection.id}`,
    });
  }

  for (const tagGroup of manifest.tagGroups ?? []) {
    entries.push({
      id: `tag-group:${tagGroup.id}`,
      kind: 'tag-group',
      title: tagGroup.name,
      subtitle: 'Tags',
      to: `/sites/${siteId}/taggroups/${tagGroup.id}`,
    });
  }

  return entries;
}

/** Title matches for a query, prefix matches first. An empty query matches nothing. */
export function filterSearchEntries(entries: SearchEntry[], query: string, limit = DEFAULT_LIMIT): SearchEntry[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return [];

  const prefix: SearchEntry[] = [];
  const inner: SearchEntry[] = [];
  for (const entry of entries) {
    const title = entry.title.toLowerCase();
    if (title.startsWith(needle)) prefix.push(entry);
    else if (title.includes(needle)) inner.push(entry);
  }
  return [...prefix, ...inner].slice(0, limit);
}
