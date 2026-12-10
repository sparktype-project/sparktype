import type { StructureNode } from '@/core/types';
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
      parentPath: 'content/about.md', index: 1, from: '/careers', to: '/about/careers', parentChanged: true,
    });
  });

  test('moving to the top level puts the page last among the top-level pages', () => {
    expect(planMove({ structure, activePath: 'content/about/team.md', parentPath: null })).toEqual({
      parentPath: null, index: 4, from: '/about/team', to: '/team', parentChanged: true,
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
});
