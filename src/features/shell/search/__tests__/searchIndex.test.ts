import type { LocalSiteData } from '@/core/types';
import { buildSearchIndex, filterSearchEntries, type SearchEntry } from '../searchIndex';

const page = (path: string, title: string) => ({
  slug: path, path, content: '', frontmatter: { title, layout: 'page' },
});

const site = {
  siteId: 's1',
  manifest: {
    siteId: 's1',
    collections: [{ id: 'news', name: 'News', contentPath: 'content/news/', defaultItemLayout: 'post' }],
    tagGroups: [{ id: 'topics', name: 'Topics', applicableCollections: ['news'] }],
  },
  contentFiles: [
    page('content/about.md', 'About us'),
    page('content/news/launch.md', 'Launch notes'),
  ],
} as unknown as LocalSiteData;

describe('buildSearchIndex', () => {
  test('maps pages, items, collections and tag groups to their editor routes', () => {
    expect(buildSearchIndex(site)).toEqual([
      { id: 'page:content/about.md', kind: 'page', title: 'About us', subtitle: '/about', to: '/sites/s1/edit/content/about' },
      { id: 'item:content/news/launch.md', kind: 'item', title: 'Launch notes', subtitle: '/news/launch', to: '/sites/s1/edit/content/news/launch' },
      { id: 'collection:news', kind: 'collection', title: 'News', subtitle: 'Collection', to: '/sites/s1/collections/news' },
      { id: 'tag-group:topics', kind: 'tag-group', title: 'Topics', subtitle: 'Tags', to: '/sites/s1/taggroups/topics' },
    ]);
  });

  test('an empty site gives an empty index', () => {
    const empty = { siteId: 'e', manifest: { siteId: 'e' } } as unknown as LocalSiteData;
    expect(buildSearchIndex(empty)).toEqual([]);
  });
});

describe('filterSearchEntries', () => {
  const entry = (title: string): SearchEntry => ({ id: title, kind: 'page', title, subtitle: '', to: '/' });
  const entries = [entry('About us'), entry('Team about'), entry('Contact')];

  test('an empty query returns nothing', () => {
    expect(filterSearchEntries(entries, '  ')).toEqual([]);
  });

  test('matches case-insensitively and puts prefix matches first', () => {
    expect(filterSearchEntries(entries, 'ABOUT').map((e) => e.title)).toEqual(['About us', 'Team about']);
  });

  test('never returns more than the limit', () => {
    const many = Array.from({ length: 50 }, (_, i) => entry(`Page ${i}`));
    expect(filterSearchEntries(many, 'page')).toHaveLength(20);
    expect(filterSearchEntries(many, 'page', 5)).toHaveLength(5);
  });
});
