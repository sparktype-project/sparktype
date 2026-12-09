import type { LocalSiteData, ParsedMarkdownFile } from '@/core/types';
import { filterItemsByStatus, filterItemsByTag, getTagsInUse, getItemStatus, getItemTagNames, summariseCollections } from '../collectionData';

const NOW = Date.parse('2026-06-01T12:00:00Z');

const item = (path: string, frontmatter: Record<string, unknown>): ParsedMarkdownFile => ({
  slug: path, path, content: '', frontmatter: { title: path, layout: 'post', ...frontmatter },
});

const site = {
  siteId: 's',
  manifest: {
    siteId: 's',
    collections: [
      { id: 'news', name: 'News', contentPath: 'content/news/', defaultItemLayout: 'post' },
      { id: 'events', name: 'Events', contentPath: 'content/events/', defaultItemLayout: 'post' },
    ],
    tagGroups: [{ id: 'topics', name: 'Topics', applicableCollections: ['news'] }],
    tags: [
      { id: 't1', name: 'Process', groupId: 'topics' },
      { id: 't2', name: 'Tools', groupId: 'topics' },
    ],
  },
  contentFiles: [
    item('content/news/a.md', { date: '2026-02-01' }),
    item('content/news/b.md', { date: '2026-03-02', published: false }),
    item('content/news/c.md', { date: '2025-12-31', publishAt: '2026-07-01T09:00:00Z' }),
    item('content/about.md', {}),
  ],
} as unknown as LocalSiteData;

describe('getItemStatus', () => {
  test('a draft is a draft even when it has a schedule', () => {
    expect(getItemStatus({ published: false, publishAt: '2026-07-01T09:00:00Z' }, NOW)).toBe('draft');
  });

  test('a future schedule is scheduled; a past or invalid one is published', () => {
    expect(getItemStatus({ publishAt: '2026-07-01T09:00:00Z' }, NOW)).toBe('scheduled');
    expect(getItemStatus({ publishAt: '2026-05-01T09:00:00Z' }, NOW)).toBe('published');
    expect(getItemStatus({ publishAt: 'soon' }, NOW)).toBe('published');
    expect(getItemStatus({}, NOW)).toBe('published');
  });
});

describe('filterItemsByStatus', () => {
  const items = site.contentFiles!.filter((file) => file.path.startsWith('content/news/'));

  test('all keeps everything; a status keeps only that status', () => {
    expect(filterItemsByStatus(items, 'all', NOW)).toHaveLength(3);
    expect(filterItemsByStatus(items, 'draft', NOW).map((i) => i.path)).toEqual(['content/news/b.md']);
    expect(filterItemsByStatus(items, 'scheduled', NOW).map((i) => i.path)).toEqual(['content/news/c.md']);
    expect(filterItemsByStatus(items, 'published', NOW).map((i) => i.path)).toEqual(['content/news/a.md']);
  });
});

describe('getItemTagNames', () => {
  test('names the tags across groups, skipping ids that no longer exist', () => {
    const manifest = site.manifest;
    expect(getItemTagNames(manifest, { tags: { topics: ['t2', 'gone', 't1'] } })).toEqual(['Tools', 'Process']);
    expect(getItemTagNames(manifest, {})).toEqual([]);
  });
});

describe('summariseCollections', () => {
  test('gives each collection its address, item count and newest item date', () => {
    expect(summariseCollections(site)).toEqual([
      { id: 'news', name: 'News', address: '/news', itemCount: 3, latestDate: '2026-03-02' },
      { id: 'events', name: 'Events', address: '/events', itemCount: 0, latestDate: null },
    ]);
  });

  test('a site without collections has none to list', () => {
    expect(summariseCollections({ manifest: { siteId: 'x' } } as unknown as LocalSiteData)).toEqual([]);
  });
});

describe('tag filter', () => {
  const tagged = [
    item('a', { tags: { topics: ['t1'] } }),
    item('b', { tags: { topics: ['t2', 't1'] } }),
    item('c', { tags: { topics: ['gone'] } }),
    item('d', {}),
  ];

  test('keeps items carrying the tag; null keeps all', () => {
    expect(filterItemsByTag(tagged, 't2').map((i) => i.path)).toEqual(['b']);
    expect(filterItemsByTag(tagged, 't1').map((i) => i.path)).toEqual(['a', 'b']);
    expect(filterItemsByTag(tagged, null)).toHaveLength(4);
  });

  test('lists tags in use by name, skipping unknown ids', () => {
    expect(getTagsInUse(site.manifest, tagged)).toEqual([
      { id: 't1', name: 'Process' },
      { id: 't2', name: 'Tools' },
    ]);
    expect(getTagsInUse(site.manifest, [item('d', {})])).toEqual([]);
  });
});
