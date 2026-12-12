import type { LocalSiteData, StructureNode } from '@/core/types';
import { getMenuRows } from '../menuTree';
import { dropRefusalMessage, resolveMenuDrop } from '../menuDrop';

const node = (path: string, extra: Partial<StructureNode> = {}): StructureNode => ({
  type: 'page', title: path, slug: path.replace(/^content\//, '').replace(/\.md$/, ''), path, ...extra,
});

const structure: StructureNode[] = [
  node('content/index.md', { navOrder: 0 }),
  node('content/about.md', {
    navOrder: 1,
    children: [node('content/about/team.md', { navOrder: 1 }), node('content/about/careers.md', { navOrder: 2 })],
  }),
  node('content/draft-ideas.md'), // not in the header, sits between flagged siblings
  node('content/events.md', { navOrder: 3 }),
  node('content/news.md', { navOrder: 4 }),
];

const site = {
  siteId: 's',
  manifest: { siteId: 's', title: 'T', structure },
  contentFiles: [{ slug: 'news', path: 'content/news.md', content: '', frontmatter: { title: 'News', layout: 'page', collection: 'news' } }],
} as unknown as LocalSiteData;

const rows = getMenuRows(site);
const drop = (activePath: string, overPath: string, offsetX = 0) =>
  resolveMenuDrop({ structure, rows, activePath, overPath, offsetX });

describe('resolveMenuDrop', () => {
  test('a reorder counts the real index; hidden pages are rows too', () => {
    // Events dragged down over News lands after News.
    expect(drop('content/events.md', 'content/news.md')).toMatchObject({ ok: true, parentPath: null, parentChanged: false, index: 4 });
    // News dragged up over Events lands before it: right after the hidden draft-ideas row.
    expect(drop('content/news.md', 'content/events.md')).toMatchObject({ ok: true, parentPath: null, parentChanged: false, index: 3 });
  });

  test('dragging right under the row above nests the page and reports both addresses', () => {
    // Team is moved under Careers: Team is dragged over Careers and one indent right.
    const result = drop('content/about/team.md', 'content/about/careers.md', 24);
    expect(result).toEqual({
      ok: true, parentPath: 'content/about/careers.md', index: 0, parentChanged: true,
      from: '/about/team', to: '/about/careers/team',
    });
  });

  test('moving to the top level reports the shorter address', () => {
    const result = drop('content/about/careers.md', 'content/events.md', -24);
    expect(result).toMatchObject({ ok: true, parentPath: null, parentChanged: true, from: '/about/careers', to: '/careers' });
  });

  test('the homepage cannot be dragged', () => {
    expect(drop('content/index.md', 'content/about.md')).toEqual({ ok: false, reason: 'homepage' });
  });

  test('a collection page cannot take children', () => {
    expect(drop('content/events.md', 'content/news.md', 24)).toEqual({ ok: false, reason: 'collection' });
  });

  test('a page cannot go under its own child', () => {
    expect(drop('content/about.md', 'content/about/team.md', 24)).toEqual({ ok: false, reason: 'own-descendant' });
  });

  test('nesting deeper than two levels is refused', () => {
    const deep: StructureNode[] = [
      node('content/index.md', { navOrder: 0 }),
      node('content/d.md', { navOrder: 1 }),
      node('content/a.md', { navOrder: 2, children: [node('content/a/b.md', { navOrder: 1, children: [node('content/a/b/c.md', { navOrder: 1 })] })] }),
    ];
    const deepSite = { siteId: 's', manifest: { siteId: 's', title: 'T', structure: deep }, contentFiles: [] } as unknown as LocalSiteData;
    const deepRows = getMenuRows(deepSite);
    // d dragged below c and three indents right would sit at depth 3.
    expect(resolveMenuDrop({ structure: deep, rows: deepRows, activePath: 'content/d.md', overPath: 'content/a/b/c.md', offsetX: 72 }))
      .toEqual({ ok: false, reason: 'too-deep' });
  });

  test('every refusal has a message', () => {
    for (const reason of ['homepage', 'collection', 'own-descendant', 'too-deep'] as const) {
      expect(dropRefusalMessage(reason)).not.toBe('');
    }
  });
});

describe('resolveMenuDrop with a page that has children', () => {
  const tree: StructureNode[] = [
    node('content/index.md', { navOrder: 0 }),
    node('content/b.md', { navOrder: 1 }),
    node('content/a.md', { navOrder: 2, children: [node('content/a/a1.md', { navOrder: 1 })] }),
  ];
  const treeSite = { siteId: 's', manifest: { siteId: 's', title: 'T', structure: tree }, contentFiles: [] } as unknown as LocalSiteData;
  const treeRows = getMenuRows(treeSite);

  test('dropping it back where it was, with a little sideways drift, does not nest it', () => {
    const result = resolveMenuDrop({ structure: tree, rows: treeRows, activePath: 'content/a.md', overPath: 'content/a.md', offsetX: 5 });
    expect(result).toMatchObject({ ok: true, parentPath: null, parentChanged: false, index: 2 });
  });

  test('it can be moved out a level by dragging left, even though its own children follow it', () => {
    const nested: StructureNode[] = [
      node('content/index.md', { navOrder: 0 }),
      node('content/p.md', { navOrder: 1, children: [node('content/p/a.md', { navOrder: 1, children: [node('content/p/a/a1.md', { navOrder: 1 })] })] }),
    ];
    const nestedSite = { siteId: 's', manifest: { siteId: 's', title: 'T', structure: nested }, contentFiles: [] } as unknown as LocalSiteData;
    const result = resolveMenuDrop({
      structure: nested, rows: getMenuRows(nestedSite), activePath: 'content/p/a.md', overPath: 'content/p/a.md', offsetX: -24,
    });
    expect(result).toMatchObject({ ok: true, parentPath: null, parentChanged: true, from: '/p/a', to: '/a' });
  });

  test('a drop that would give the page an address another page already has is refused', () => {
    const clash: StructureNode[] = [
      node('content/index.md', { navOrder: 0 }),
      node('content/team.md', { navOrder: 1 }),
      node('content/about.md', { navOrder: 2, children: [node('content/about/team.md', { navOrder: 1 })] }),
    ];
    const clashSite = { siteId: 's', manifest: { siteId: 's', title: 'T', structure: clash }, contentFiles: [] } as unknown as LocalSiteData;
    const clashRows = getMenuRows(clashSite);
    // About/Team dragged left over About to the top level would become /team.
    expect(resolveMenuDrop({ structure: clash, rows: clashRows, activePath: 'content/about/team.md', overPath: 'content/about.md', offsetX: -24 }))
      .toEqual({ ok: false, reason: 'taken' });
    expect(dropRefusalMessage('taken')).toBe('A page already has that address');
  });

  test('a collection page keeps its address when it moves', () => {
    // News is a collection page; moved under About its address is still its collection's.
    const result = drop('content/news.md', 'content/about/careers.md', 24);
    expect(result).toMatchObject({ ok: true, from: '/news', to: '/news' });
  });
});
