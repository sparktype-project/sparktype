import type { LocalSiteData, ParsedMarkdownFile, StructureNode } from '@/core/types';
import { generateNavLinks } from '@/core/services/navigationStructure.service';
import { createPublicSiteSnapshot } from '@/core/services/builder/publication';
import { getAddress, getMenuRows, getParentOptions } from '../menuTree';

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
  const byPath = (path: string) => rows.find((r) => r.path === path)!;

  test('lists every page in tree order, none under collection pages', () => {
    expect(rows.map((r) => r.path)).toEqual([
      'content/index.md', 'content/about.md', 'content/about/team.md', 'content/about/careers.md',
      'content/hidden.md', 'content/hidden/orphan.md', 'content/news.md',
    ]);
    expect(rows.map((r) => r.depth)).toEqual([0, 0, 1, 1, 0, 1, 0]);
    expect(byPath('content/about/team.md').parentPath).toBe('content/about.md');
  });

  test('visible is the page own flag; hiddenByParent follows the ancestors', () => {
    expect(byPath('content/about.md')).toMatchObject({ visible: true, hiddenByParent: false });
    expect(byPath('content/about/careers.md')).toMatchObject({ visible: false, hiddenByParent: false });
    expect(byPath('content/hidden.md')).toMatchObject({ visible: false, hiddenByParent: false });
    expect(byPath('content/hidden/orphan.md')).toMatchObject({ visible: true, hiddenByParent: true });
  });

  test('labels prefer the menu title; addresses come from the slug; flags are set', () => {
    expect(byPath('content/about.md').label).toBe('About us');
    expect(rows.map((r) => r.address)).toEqual(['/', '/about', '/about/team', '/about/careers', '/hidden', '/hidden/orphan', '/news']);
    expect(rows[0].isHomepage).toBe(true);
    expect(byPath('content/news.md').isCollection).toBe(true);
    expect(byPath('content/about/team.md').isDraft).toBe(true);
  });

  test('the visible rows match what generateNavLinks gives the themes', () => {
    const links = generateNavLinks(site, 'content/index.md', { isExport: true, siteRootPath: '' });
    const flat = (items: typeof links, depth = 0): Array<[string, number]> =>
      items.flatMap((l) => [[l.label, depth] as [string, number], ...flat(l.children ?? [], depth + 1)]);
    expect(rows.filter((r) => r.visible && !r.hiddenByParent).map((r) => [r.label, r.depth])).toEqual(flat(links));
  });

  test('a collection page shows its collection address, not its slug', () => {
    const s = {
      siteId: 's',
      manifest: { siteId: 's', title: 'T', structure: [node('content/index.md', { navOrder: 0 }), node('content/our-news.md', { navOrder: 1 })], collections: [{ id: 'news', name: 'News', contentPath: 'content/news', defaultItemLayout: 'post' }] },
      contentFiles: [file('content/index.md'), file('content/our-news.md', { collection: 'news' })],
    } as unknown as LocalSiteData;
    expect(getMenuRows(s).map((r) => r.address)).toEqual(['/', '/news']);
  });

  test('a new-style listing is a collection row and its children are not menu rows', () => {
    const s = {
      siteId: 's',
      manifest: {
        siteId: 's',
        title: 'T',
        structure: [
          node('content/index.md', { title: 'Home', navOrder: 0 }),
          node('content/blog.md', {
            title: 'Blog',
            navOrder: 1,
            children: [node('content/blog/post.md', { title: 'Post', navOrder: 1 })],
          }),
        ],
      },
      contentFiles: [
        file('content/index.md'),
        file('content/blog.md', {
          layout: 'list',
          layoutConfig: { collectionId: 'posts', layout: 'post' },
        }),
        file('content/blog/post.md'),
      ],
    } as unknown as LocalSiteData;
    const rows = getMenuRows(s);
    expect(rows.map((r) => r.path)).toEqual(['content/index.md', 'content/blog.md']);
    expect(rows[1]).toMatchObject({ isCollection: true, address: '/blog' });
  });

  test('a site with no menu flags at all lists every page as hidden', () => {
    const bare = { ...site, manifest: { ...site.manifest, structure: [node('content/index.md'), node('content/a.md')] } } as unknown as LocalSiteData;
    expect(getMenuRows(bare).map((r) => r.visible)).toEqual([false, false]);
  });
});

describe('getMenuRows with unpublished pages in the tree', () => {
  const NOW = Date.parse('2026-06-01T12:00:00Z');
  const build = (structure: StructureNode[], files: ParsedMarkdownFile[]) =>
    ({ siteId: 's', manifest: { siteId: 's', title: 'T', structure }, contentFiles: files }) as unknown as LocalSiteData;
  const builtLabels = (s: LocalSiteData) => {
    const links = generateNavLinks(createPublicSiteSnapshot(s, NOW), 'content/index.md', { isExport: true, siteRootPath: '' });
    const flat = (items: typeof links): string[] => items.flatMap((l) => [l.label, ...flat(l.children ?? [])]);
    return flat(links);
  };
  const shown = (s: LocalSiteData) => getMenuRows(s, NOW).filter((r) => r.visible && !r.hiddenByParent && !r.isDraft && r.isPublic).map((r) => r.label);

  test('a hidden draft parent does not hide its child: the build moves the child up to the grandparent', () => {
    const s = build(
      [
        node('content/index.md', { navOrder: 0, title: 'Home' }),
        node('content/g.md', { navOrder: 1, title: 'G', children: [node('content/g/p.md', { title: 'P', children: [node('content/g/p/c.md', { navOrder: 1, title: 'C' })] })] }),
      ],
      [file('content/index.md'), file('content/g.md'), file('content/g/p.md', { published: false }), file('content/g/p/c.md')],
    );
    expect(builtLabels(s)).toContain('C');
    expect(shown(s)).toEqual(builtLabels(s));
  });

  test('a hidden parent still hides the child past a visible draft in between', () => {
    const s = build(
      [
        node('content/index.md', { navOrder: 0, title: 'Home' }),
        node('content/g.md', { title: 'G', children: [node('content/g/p.md', { navOrder: 1, title: 'P', children: [node('content/g/p/c.md', { navOrder: 1, title: 'C' })] })] }),
      ],
      [file('content/index.md'), file('content/g.md'), file('content/g/p.md', { published: false }), file('content/g/p/c.md')],
    );
    expect(builtLabels(s)).not.toContain('C');
    expect(shown(s)).toEqual(builtLabels(s));
  });

  test('a page scheduled for later is treated like a draft ancestor', () => {
    const s = build(
      [
        node('content/index.md', { navOrder: 0, title: 'Home' }),
        node('content/g.md', { navOrder: 1, title: 'G', children: [node('content/g/p.md', { title: 'P', children: [node('content/g/p/c.md', { navOrder: 1, title: 'C' })] })] }),
      ],
      [file('content/index.md'), file('content/g.md'), file('content/g/p.md', { publishAt: '2026-06-10T09:00:00Z' }), file('content/g/p/c.md')],
    );
    expect(shown(s)).toEqual(builtLabels(s));
  });
});

describe('getParentOptions', () => {
  test('starts with the top level and excludes the page, its descendants, collection pages and the homepage', () => {
    const options = getParentOptions(site, 'content/about.md');
    expect(options[0]).toEqual({ path: null, label: 'Top level', address: '/', depth: -1 });
    expect(options.map((o) => o.path)).toEqual([null, 'content/hidden.md']);
  });

  test('offers a page for a nested page, with labels and addresses', () => {
    const options = getParentOptions(site, 'content/about/team.md');
    expect(options.map((o) => o.path)).toEqual([null, 'content/about.md', 'content/about/careers.md', 'content/hidden.md', 'content/hidden/orphan.md']);
    expect(options[1]).toMatchObject({ label: 'About us', address: '/about', depth: 0 });
  });

  test('nothing for the homepage or an unknown page', () => {
    expect(getParentOptions(site, 'content/index.md')).toEqual([]);
    expect(getParentOptions(site, 'content/nope.md')).toEqual([]);
  });

  test('refuses parents that would take the page and its pages past two levels', () => {
    const deep = {
      siteId: 's', manifest: { siteId: 's', title: 'T', structure: [
        node('content/index.md'),
        node('content/a.md', { children: [node('content/a/b.md', { children: [node('content/a/b/c.md')] })] }),
        node('content/d.md', { children: [node('content/d/e.md')] }),
      ] }, contentFiles: [],
    } as unknown as LocalSiteData;
    // d has a child (height 1): under c (depth 2) it would reach depth 4; under b (depth 1) depth 3.
    expect(getParentOptions(deep, 'content/d.md').map((o) => o.path)).toEqual([null, 'content/a.md']);
  });
});
