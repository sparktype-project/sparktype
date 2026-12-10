import type { LocalSiteData, ParsedMarkdownFile, StructureNode } from '@/core/types';
import { generateNavLinks } from '@/core/services/navigationStructure.service';
import { getAddablePages, getAddress, getMenuRows } from '../menuTree';

const node = (path: string, extra: Partial<StructureNode> = {}): StructureNode => ({
  type: 'page',
  title: path.split('/').pop()!.replace('.md', ''),
  slug: path.replace(/^content\//, '').replace(/\.md$/, ''),
  path,
  ...extra,
});

const file = (path: string, frontmatter: Record<string, unknown> = {}): ParsedMarkdownFile => ({
  slug: path, path, content: '', frontmatter: { title: path, layout: 'page', ...frontmatter },
});

const site = {
  siteId: 's1',
  manifest: {
    siteId: 's1',
    title: 'T',
    structure: [
      node('content/index.md', { title: 'Home', navOrder: 0 }),
      node('content/about.md', {
        title: 'About', menuTitle: 'About us', navOrder: 1,
        children: [
          node('content/about/team.md', { title: 'Team', navOrder: 1 }),
          node('content/about/careers.md', { title: 'Careers' }),
        ],
      }),
      node('content/hidden.md', { title: 'Hidden', children: [node('content/hidden/orphan.md', { title: 'Orphan', navOrder: 1 })] }),
      node('content/news.md', { title: 'News', navOrder: 2, children: [node('content/news/a.md', { title: 'A', navOrder: 1 })] }),
    ],
  },
  contentFiles: [
    file('content/index.md'), file('content/about.md'),
    file('content/about/team.md', { published: false }), file('content/about/careers.md'),
    file('content/hidden.md'), file('content/hidden/orphan.md'),
    file('content/news.md', { collection: 'news' }), file('content/news/a.md'),
  ],
} as unknown as LocalSiteData;

describe('getAddress', () => {
  test('the homepage and an empty slug are the site root', () => {
    expect(getAddress('index', true)).toBe('/');
    expect(getAddress('', false)).toBe('/');
    expect(getAddress('about/team', false)).toBe('/about/team');
  });
});

describe('getMenuRows', () => {
  const rows = getMenuRows(site);

  test('follows the builder: flagged pages only, children only under flagged parents, none under collection pages', () => {
    expect(rows.map((r) => r.path)).toEqual(['content/index.md', 'content/about.md', 'content/about/team.md', 'content/news.md']);
    expect(rows.map((r) => r.depth)).toEqual([0, 0, 1, 0]);
    expect(rows[2].parentPath).toBe('content/about.md');
  });

  test('labels prefer the menu title; addresses come from the slug; flags are set', () => {
    expect(rows[1].label).toBe('About us');
    expect(rows.map((r) => r.address)).toEqual(['/', '/about', '/about/team', '/news']);
    expect(rows[0].isHomepage).toBe(true);
    expect(rows[3].isCollection).toBe(true);
    expect(rows[2].isDraft).toBe(true);
    expect(rows[1].isDraft).toBe(false);
  });

  test('matches what generateNavLinks gives the themes', () => {
    const links = generateNavLinks(site, 'content/index.md', { isExport: true, siteRootPath: '' });
    const flat = (items: typeof links, depth = 0): Array<[string, number]> =>
      items.flatMap((l) => [[l.label, depth] as [string, number], ...flat(l.children ?? [], depth + 1)]);
    expect(rows.map((r) => [r.label, r.depth])).toEqual(flat(links));
  });
});

describe('getAddablePages', () => {
  test('lists unflagged pages under the top level or a flagged parent', () => {
    expect(getAddablePages(site).map((p) => p.path)).toEqual(['content/about/careers.md', 'content/hidden.md']);
  });
});
