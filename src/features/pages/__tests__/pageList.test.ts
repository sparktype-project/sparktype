import type { LocalSiteData, StructureNode } from '@/core/types';
import { filterPageRows, getPageListRows } from '../pageList';

const NOW = Date.parse('2026-06-01T12:00:00Z');

const node = (path: string, title: string, extra: Partial<StructureNode> = {}): StructureNode => ({
  type: 'page', title, slug: path.replace(/^content\//, '').replace(/\.md$/, ''), path, ...extra,
});
const file = (path: string, frontmatter: Record<string, unknown> = {}) => ({
  slug: path, path, content: '', frontmatter: { title: path, layout: 'page', ...frontmatter },
});

const site = {
  siteId: 's1',
  manifest: {
    siteId: 's1', title: 'T',
    structure: [
      node('content/index.md', 'Home', { navOrder: 0 }),
      node('content/about.md', 'About us', { navOrder: 1, children: [node('content/about/team.md', 'Team', { navOrder: 1 })] }),
      node('content/careers.md', 'Careers'),
      node('content/hidden.md', 'Hidden', { children: [node('content/hidden/kid.md', 'Kid', { navOrder: 1 })] }),
      node('content/soon.md', 'Soon', { navOrder: 2 }),
    ],
  },
  contentFiles: [
    file('content/index.md'), file('content/about.md'), file('content/about/team.md', { published: false }),
    file('content/careers.md'), file('content/hidden.md'), file('content/hidden/kid.md'),
    file('content/soon.md', { publishAt: '2026-06-10T09:00:00Z' }),
  ],
} as unknown as LocalSiteData;

describe('getPageListRows', () => {
  const rows = getPageListRows(site, NOW);
  const byPath = (path: string) => rows.find((r) => r.path === path)!;

  test('lists every page in tree order with its address and title', () => {
    expect(rows.map((r) => r.path)).toEqual([
      'content/index.md', 'content/about.md', 'content/about/team.md', 'content/careers.md',
      'content/hidden.md', 'content/hidden/kid.md', 'content/soon.md',
    ]);
    expect(byPath('content/about/team.md')).toMatchObject({ title: 'Team', address: '/about/team', slug: 'about/team' });
    expect(byPath('content/index.md')).toMatchObject({ isHomepage: true, address: '/' });
  });

  test('status is draft, scheduled with a label, or published', () => {
    expect(byPath('content/about/team.md').status).toBe('draft');
    expect(byPath('content/soon.md').status).toBe('scheduled');
    expect(byPath('content/soon.md').scheduledLabel).toMatch(/^Scheduled for /);
    expect(byPath('content/about.md')).toMatchObject({ status: 'published', scheduledLabel: null });
  });

  test('inMenu is true only when the built menu shows the page', () => {
    expect(byPath('content/about.md').inMenu).toBe(true);
    expect(byPath('content/careers.md').inMenu).toBe(false);
    expect(byPath('content/hidden/kid.md').inMenu).toBe(false); // flagged, but its parent is hidden
    expect(byPath('content/about/team.md').inMenu).toBe(false); // flagged, but a draft is not built
    expect(byPath('content/soon.md').inMenu).toBe(false); // flagged, but not published yet
  });
});

describe('getPageListRows lists', () => {
  const listingSite = {
    siteId: 's1',
    manifest: {
      siteId: 's1',
      title: 'T',
      structure: [
        node('content/about.md', 'About'),
        node('content/news.md', 'News'),
        node('content/mixed.md', 'Mixed'),
        node('content/missing.md', 'Missing'),
        node('content/unchosen.md', 'Unchosen'),
      ],
      collections: [
        { id: 'news', name: 'News', contentPath: 'content/news', defaultItemLayout: 'post' },
        { id: 'events', name: 'Events', contentPath: 'content/events', defaultItemLayout: 'post' },
      ],
    },
    contentFiles: [
      file('content/about.md'),
      file('content/news.md', { layout: 'list', layoutConfig: { collectionId: 'news', layout: 'post' } }),
      file('content/mixed.md', { layout: 'list', collection: 'news', layoutConfig: { collectionId: 'events', layout: 'post' } }),
      file('content/missing.md', { layout: 'list', layoutConfig: { collectionId: 'gone', layout: 'post' } }),
      file('content/unchosen.md', { layout: 'page', displayCollection: true }),
      file('content/news/a.md'),
      file('content/news/b.md'),
      file('content/events/e.md'),
    ],
  } as unknown as LocalSiteData;

  const rows = getPageListRows(listingSite, NOW);
  const byPath = (path: string) => rows.find((row) => row.path === path)!;

  test('ordinary pages have no lists meta', () => {
    expect(byPath('content/about.md').lists).toBeNull();
  });

  test('a listing carries the existing collection names and summed item count', () => {
    expect(byPath('content/news.md').lists).toEqual({ names: ['News'], itemCount: 2, hasCollectionId: true });
    expect(byPath('content/mixed.md').lists).toEqual({ names: ['News', 'Events'], itemCount: 3, hasCollectionId: true });
  });

  test('a listing whose collection is missing has no names and no items', () => {
    expect(byPath('content/missing.md').lists).toEqual({ names: [], itemCount: 0, hasCollectionId: true });
  });

  test('a half-set-up listing with no collection chosen has no names and no collection id', () => {
    expect(byPath('content/unchosen.md').lists).toEqual({ names: [], itemCount: 0, hasCollectionId: false });
  });
});

describe('filterPageRows', () => {
  const rows = getPageListRows(site, NOW);

  test('narrows by status', () => {
    expect(filterPageRows(rows, 'draft', '').map((r) => r.path)).toEqual(['content/about/team.md']);
    expect(filterPageRows(rows, 'scheduled', '').map((r) => r.path)).toEqual(['content/soon.md']);
    expect(filterPageRows(rows, 'all', '')).toHaveLength(rows.length);
  });

  test('narrows by a case-insensitive match on title or address', () => {
    expect(filterPageRows(rows, 'all', 'ABOUT').map((r) => r.path)).toEqual(['content/about.md', 'content/about/team.md']);
    expect(filterPageRows(rows, 'all', 'careers').map((r) => r.path)).toEqual(['content/careers.md']);
    expect(filterPageRows(rows, 'all', 'zzz')).toEqual([]);
  });
});
