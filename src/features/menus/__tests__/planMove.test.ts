import type { StructureNode } from '@/core/types';
import type { LocalSiteData } from '@/core/types';
import { planMove } from '../planMove';

const node = (path: string, extra: Partial<StructureNode> = {}): StructureNode => ({
  type: 'page', title: path, slug: path.replace(/^content\//, '').replace(/\.md$/, ''), path, ...extra,
});

const structure: StructureNode[] = [
  node('content/index.md'),
  node('content/about.md', { children: [node('content/about/team.md', { children: [node('content/about/team/lead.md')] })] }),
  node('content/careers.md'),
  node('content/contact.md'),
];

describe('planMove', () => {
  test('moving under a page gives the new address and puts the page last', () => {
    expect(planMove({ structure, activePath: 'content/careers.md', parentPath: 'content/about.md' })).toEqual({
      parentPath: 'content/about.md', index: 1, from: '/careers', to: '/about/careers', parentChanged: true, taken: false, affectedCount: 0, newPath: 'content/about/careers.md',
    });
  });

  test('moving to the top level puts the page last among the top-level pages', () => {
    expect(planMove({ structure, activePath: 'content/about/team.md', parentPath: null })).toEqual({
      parentPath: null, index: 4, from: '/about/team', to: '/team', parentChanged: true, taken: false, affectedCount: 1, newPath: 'content/team.md',
    });
  });

  test('a page with its own pages reports its own address, not theirs', () => {
    expect(planMove({ structure, activePath: 'content/about/team.md', parentPath: 'content/contact.md' })?.to).toBe('/contact/team');
  });

  test('the same parent is not a change', () => {
    const plan = planMove({ structure, activePath: 'content/careers.md', parentPath: null });
    expect(plan).toMatchObject({ parentChanged: false, from: '/careers', to: '/careers' });
  });

  test('refuses the homepage, an unknown page, the page itself and its own pages', () => {
    expect(planMove({ structure, activePath: 'content/index.md', parentPath: 'content/about.md' })).toBeNull();
    expect(planMove({ structure, activePath: 'content/nope.md', parentPath: null })).toBeNull();
    expect(planMove({ structure, activePath: 'content/about.md', parentPath: 'content/about.md' })).toBeNull();
    expect(planMove({ structure, activePath: 'content/about.md', parentPath: 'content/about/team/lead.md' })).toBeNull();
  });

  test('says when another page already has the new address', () => {
    const clash: StructureNode[] = [
      node('content/index.md'),
      node('content/team.md'),
      node('content/about.md', { children: [node('content/about/team.md')] }),
    ];
    expect(planMove({ structure: clash, activePath: 'content/about/team.md', parentPath: null })).toMatchObject({ to: '/team', taken: true });
    expect(planMove({ structure: clash, activePath: 'content/team.md', parentPath: 'content/about.md' })).toMatchObject({ to: '/about/team', taken: true });
    expect(planMove({ structure, activePath: 'content/careers.md', parentPath: 'content/about.md' })?.taken).toBe(false);
  });

  test('a file that is not in the page structure also takes the address', () => {
    const plan = planMove({ structure, activePath: 'content/careers.md', parentPath: 'content/about.md', existingPaths: ['content/about/careers.md'] });
    expect(plan?.taken).toBe(true);
  });

  test('staying under the same parent is never a clash with itself', () => {
    expect(planMove({ structure, activePath: 'content/careers.md', parentPath: null })?.taken).toBe(false);
  });

  test('a collection page keeps its address when it moves', () => {
    const site = {
      siteId: 's',
      manifest: { siteId: 's', title: 'T', structure, collections: [{ id: 'news', name: 'News', contentPath: 'content/news', defaultItemLayout: 'post' }] },
      contentFiles: [{ slug: 'careers', path: 'content/careers.md', content: '', frontmatter: { title: 'C', layout: 'page', collection: 'news' } }],
    } as unknown as LocalSiteData;
    expect(planMove({ structure, activePath: 'content/careers.md', parentPath: 'content/about.md', site })).toMatchObject({
      from: '/news', to: '/news', parentChanged: true, taken: false, affectedCount: 0, newPath: 'content/about/careers.md',
    });
  });

  test('counts every page under the moved page', () => {
    expect(planMove({ structure, activePath: 'content/about.md', parentPath: 'content/careers.md' })?.affectedCount).toBe(2);
  });

  test('reports the new file path, which is not always the address', () => {
    expect(planMove({ structure, activePath: 'content/careers.md', parentPath: 'content/about.md' })?.newPath).toBe('content/about/careers.md');
    expect(planMove({ structure, activePath: 'content/about/team.md', parentPath: null })?.newPath).toBe('content/team.md');
  });
});
