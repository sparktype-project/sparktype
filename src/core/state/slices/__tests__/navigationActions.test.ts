import { describe, expect, test, vi } from 'vitest';
import type { Manifest, StructureNode } from '@/core/types';
import { createNavigationActions } from '../content/navigationActions';

const node = (path: string, extra: Partial<StructureNode> = {}): StructureNode => ({
  type: 'page', title: path, slug: path, path, ...extra,
});

function setup() {
  const manifest = {
    siteId: 's1',
    structure: [
      node('content/index.md', { navOrder: 0 }),
      node('content/about.md', { navOrder: 1, children: [node('content/about/team.md', { navOrder: 1 })] }),
      node('content/contact.md'),
    ],
  } as unknown as Manifest;
  const updateManifest = vi.fn(async () => {});
  const get = () => ({ getSiteById: () => ({ siteId: 's1', manifest }), updateManifest });
  const actions = createNavigationActions(vi.fn() as never, get as never, {} as never);
  const saved = () => (updateManifest.mock.calls[0] as unknown as [string, Manifest])[1];
  return { actions, updateManifest, saved };
}

describe('setNavVisibility', () => {
  test('adding a page to the header sets navOrder and changes nothing else', async () => {
    const { actions, saved } = setup();
    await actions.setNavVisibility('s1', 'content/contact.md', true);
    const contact = saved().structure.find((n) => n.path === 'content/contact.md')!;
    expect(contact.navOrder).toBe(2);
    expect(saved().structure.map((n) => n.path)).toEqual(['content/index.md', 'content/about.md', 'content/contact.md']);
  });

  test('removing a page clears navOrder and leaves its children flagged and in place', async () => {
    const { actions, saved } = setup();
    await actions.setNavVisibility('s1', 'content/about.md', false);
    const about = saved().structure.find((n) => n.path === 'content/about.md')!;
    expect(about.navOrder).toBeUndefined();
    expect(about.children![0]).toMatchObject({ path: 'content/about/team.md', navOrder: 1 });
  });

  test('a path that is not in the structure does nothing', async () => {
    const { actions, updateManifest } = setup();
    await actions.setNavVisibility('s1', 'content/missing.md', true);
    expect(updateManifest).not.toHaveBeenCalled();
  });

  test('a page added to the header goes last among its siblings, without moving any file', async () => {
    const manifest = {
      siteId: 's1',
      structure: [
        node('content/index.md', { navOrder: 0 }),
        node('content/careers.md'),
        node('content/about.md', { navOrder: 2 }),
      ],
    } as unknown as Manifest;
    const updateManifest = vi.fn(async () => {});
    const get = () => ({ getSiteById: () => ({ siteId: 's1', manifest }), updateManifest });
    const actions = createNavigationActions(vi.fn() as never, get as never, {} as never);
    await actions.setNavVisibility('s1', 'content/careers.md', true);
    const saved = (updateManifest.mock.calls[0] as unknown as [string, Manifest])[1];
    expect(saved.structure.map((n) => n.path)).toEqual(['content/index.md', 'content/about.md', 'content/careers.md']);
    expect(saved.structure[2].navOrder).toBeDefined();
  });
});
