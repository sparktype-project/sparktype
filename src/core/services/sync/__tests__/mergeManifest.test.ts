import { mergeManifest } from '@/core/services/sync/merge/mergeManifest';

describe('mergeManifest', () => {
  it('takes a key changed only on one side', () => {
    const base = { title: 'Old', theme: 'plain' };
    const local = { title: 'Local', theme: 'plain' };
    const remote = { title: 'Old', theme: 'plain' };

    expect(mergeManifest(base, local, remote)).toEqual({
      manifest: { title: 'Local', theme: 'plain' },
      conflicts: [],
    });
  });

  it('merges different keys changed on both sides', () => {
    const base = { title: 'Old', theme: 'plain', nested: { a: 1, b: 2 } };
    const local = { title: 'Local', theme: 'plain', nested: { a: 1, b: 2 } };
    const remote = { title: 'Old', theme: 'fancy', nested: { a: 1, b: 2 } };

    expect(mergeManifest(base, local, remote)).toEqual({
      manifest: { title: 'Local', theme: 'fancy', nested: { a: 1, b: 2 } },
      conflicts: [],
    });
  });

  it('reports the dotted path of a key changed differently and keeps the local value', () => {
    const base = { settings: { title: 'Old' } };
    const local = { settings: { title: 'Local' } };
    const remote = { settings: { title: 'Remote' } };

    expect(mergeManifest(base, local, remote)).toEqual({
      manifest: { settings: { title: 'Local' } },
      conflicts: ['settings.title'],
    });
  });

  it('adds a key that only the remote added', () => {
    const base = { title: 'Site' };
    const local = { title: 'Site' };
    const remote = { title: 'Site', theme: 'fancy' };

    expect(mergeManifest(base, local, remote)).toEqual({
      manifest: { title: 'Site', theme: 'fancy' },
      conflicts: [],
    });
  });

  it('removes a key deleted on one side and unchanged on the other', () => {
    const base = { title: 'Site', theme: 'plain' };
    const local = { title: 'Site' };
    const remote = { title: 'Site', theme: 'plain' };

    expect(mergeManifest(base, local, remote)).toEqual({
      manifest: { title: 'Site' },
      conflicts: [],
    });
  });

  it('treats arrays as whole values', () => {
    const base = { tags: ['a'] };
    const local = { tags: ['a', 'b'] };
    const remote = { tags: ['a', 'c'] };

    expect(mergeManifest(base, local, remote)).toEqual({
      manifest: { tags: ['a', 'b'] },
      conflicts: ['tags'],
    });
  });

  it('merges an array changed identically on both sides', () => {
    const base = { tags: ['a'] };
    const local = { tags: ['a', 'b'] };
    const remote = { tags: ['a', 'b'] };

    expect(mergeManifest(base, local, remote)).toEqual({
      manifest: { tags: ['a', 'b'] },
      conflicts: [],
    });
  });

  it('reports nested dotted paths', () => {
    const base = { settings: { image: { mode: 'local' } } };
    const local = { settings: { image: { mode: 'cloud' } } };
    const remote = { settings: { image: { mode: 'remote' } } };

    expect(mergeManifest(base, local, remote)).toEqual({
      manifest: { settings: { image: { mode: 'cloud' } } },
      conflicts: ['settings.image.mode'],
    });
  });

  it('treats a changed type as a conflict', () => {
    const base = { value: { a: 1 } };
    const local = { value: { a: 1, b: 2 } };
    const remote = { value: 'scalar' };

    expect(mergeManifest(base, local, remote)).toEqual({
      manifest: { value: { a: 1, b: 2 } },
      conflicts: ['value'],
    });
  });

  it('treats __proto__ as ordinary data without polluting prototypes', () => {
    const base = {};
    const local = JSON.parse('{"__proto__":{"polluted":true}}');
    const remote = {};

    const result = mergeManifest(base, local, remote) as {
      manifest: Record<string, unknown>;
      conflicts: string[];
    };

    expect(result.conflicts).toEqual([]);
    expect(Object.prototype.hasOwnProperty.call(result.manifest, '__proto__')).toBe(true);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    expect((result.manifest as { polluted?: unknown }).polluted).toBeUndefined();
  });

  it('merges __proto__ as ordinary data on both sides', () => {
    const base = JSON.parse('{"__proto__":{"a":1}}');
    const local = JSON.parse('{"__proto__":{"a":1,"local":true}}');
    const remote = JSON.parse('{"__proto__":{"a":1,"remote":true}}');

    const result = mergeManifest(base, local, remote) as {
      manifest: Record<string, unknown>;
      conflicts: string[];
    };

    expect(result.conflicts).toEqual([]);
    const protoValue = Object.getOwnPropertyDescriptor(result.manifest, '__proto__')?.value as Record<
      string,
      unknown
    >;
    expect(protoValue).toEqual({ a: 1, local: true, remote: true });
    expect(({} as Record<string, unknown>).local).toBeUndefined();
  });

  describe('keyed arrays', () => {
    function structurePage(path: string, title: string, extra: Record<string, unknown> = {}) {
      return {
        type: 'page',
        title,
        slug: path.replace(/^content\//, '').replace(/\.md$/, ''),
        path,
        ...extra,
      };
    }

    it('keeps a page added on each device (probe P6)', () => {
      const home = structurePage('content/home.md', 'Home', { homepage: true });
      const about = structurePage('content/about.md', 'About');
      const base = { structure: [home, about] };
      const local = { structure: [home, about, structurePage('content/from-b.md', 'From B')] };
      const remote = { structure: [home, about, structurePage('content/from-a.md', 'From A')] };

      expect(mergeManifest(base, local, remote)).toEqual({
        manifest: {
          structure: [
            home,
            about,
            structurePage('content/from-b.md', 'From B'),
            structurePage('content/from-a.md', 'From A'),
          ],
        },
        conflicts: [],
      });
    });

    it('adds on one side while the other renames the existing page', () => {
      const about = structurePage('content/about.md', 'About');
      const base = { structure: [about] };
      const local = { structure: [about, structurePage('content/new.md', 'New')] };
      const remote = { structure: [structurePage('content/about.md', 'About us')] };

      expect(mergeManifest(base, local, remote)).toEqual({
        manifest: {
          structure: [structurePage('content/about.md', 'About us'), structurePage('content/new.md', 'New')],
        },
        conflicts: [],
      });
    });

    it('reports a conflict at the key when one side deletes and the other edits', () => {
      const keep = structurePage('content/home.md', 'Home');
      const edited = structurePage('content/about.md', 'About us');
      const base = { structure: [keep, structurePage('content/about.md', 'About')] };
      const local = { structure: [keep] };
      const remote = { structure: [keep, edited] };

      expect(mergeManifest(base, local, remote)).toEqual({
        manifest: { structure: [keep] },
        conflicts: ['structure.content/about.md'],
      });
    });

    it('reports a conflict at the array path when both sides reorder differently', () => {
      const a = structurePage('content/a.md', 'A');
      const b = structurePage('content/b.md', 'B');
      const c = structurePage('content/c.md', 'C');
      const base = { structure: [a, b, c] };
      const local = { structure: [b, a, c] };
      const remote = { structure: [a, c, b] };

      const result = mergeManifest(base, local, remote);

      expect(result.conflicts).toEqual(['structure']);
      // A conflict keeps the local value, here the local order.
      expect(result.manifest).toEqual({ structure: [b, a, c] });
    });

    it('keeps a reorder made on one side when the other side only adds a page', () => {
      const a = structurePage('content/a.md', 'A');
      const b = structurePage('content/b.md', 'B');
      const c = structurePage('content/c.md', 'C');
      const d = structurePage('content/d.md', 'D');
      const base = { structure: [a, b, c] };

      const localReorders = mergeManifest(base, { structure: [c, a, b] }, { structure: [a, b, c, d] });
      expect(localReorders).toEqual({ manifest: { structure: [c, a, b, d] }, conflicts: [] });

      const remoteReorders = mergeManifest(base, { structure: [a, b, c, d] }, { structure: [c, a, b] });
      expect(remoteReorders).toEqual({ manifest: { structure: [c, a, b, d] }, conflicts: [] });
    });

    it('keeps a reorder made on one side when the other side deletes a page', () => {
      const a = structurePage('content/a.md', 'A');
      const b = structurePage('content/b.md', 'B');
      const c = structurePage('content/c.md', 'C');
      const base = { structure: [a, b, c] };

      const result = mergeManifest(base, { structure: [c, b, a] }, { structure: [a, c] });

      expect(result).toEqual({ manifest: { structure: [c, a] }, conflicts: [] });
    });

    it('merges children added under the same parent on both sides', () => {
      const parent = (children: unknown[]) =>
        structurePage('content/docs.md', 'Docs', { children });
      const base = { structure: [parent([])] };
      const local = { structure: [parent([structurePage('content/docs/a.md', 'A')])] };
      const remote = { structure: [parent([structurePage('content/docs/b.md', 'B')])] };

      expect(mergeManifest(base, local, remote)).toEqual({
        manifest: {
          structure: [
            parent([
              structurePage('content/docs/a.md', 'A'),
              structurePage('content/docs/b.md', 'B'),
            ]),
          ],
        },
        conflicts: [],
      });
    });

    it('keys collections, tags, tag groups, layouts and themes by their ids', () => {
      const base = {
        collections: [{ id: 'posts', name: 'Posts', contentPath: 'content/posts', defaultItemLayout: 'post' }],
        tags: [{ id: 'tag-a', name: 'A', groupId: 'topics' }],
        tagGroups: [{ id: 'topics', name: 'Topics', applicableCollections: ['posts'] }],
        layouts: [{ id: 'page', name: 'Page', type: 'single', path: 'layouts/page' }],
        themes: [{ id: 'starter', name: 'Starter', path: 'themes/starter' }],
      };
      const local = {
        collections: [...base.collections, { id: 'news', name: 'News', contentPath: 'content/news', defaultItemLayout: 'item' }],
        tags: [...base.tags, { id: 'tag-b', name: 'B', groupId: 'topics' }],
        tagGroups: [...base.tagGroups, { id: 'places', name: 'Places', applicableCollections: [] }],
        layouts: [...base.layouts, { id: 'item', name: 'Item', type: 'collection', path: 'layouts/item' }],
        themes: [...base.themes, { id: 'fancy', name: 'Fancy', path: 'themes/fancy' }],
      };
      const remote = {
        collections: [{ ...base.collections[0], name: 'Articles' }],
        tags: [{ ...base.tags[0], name: 'Alpha' }],
        tagGroups: [{ ...base.tagGroups[0], description: 'Topic labels' }],
        layouts: [{ ...base.layouts[0], description: 'Pages' }],
        themes: [{ ...base.themes[0], name: 'Starter theme' }],
      };

      expect(mergeManifest(base, local, remote)).toEqual({
        manifest: {
          collections: [{ ...base.collections[0], name: 'Articles' }, local.collections[1]],
          tags: [{ ...base.tags[0], name: 'Alpha' }, local.tags[1]],
          tagGroups: [{ ...base.tagGroups[0], description: 'Topic labels' }, local.tagGroups[1]],
          layouts: [{ ...base.layouts[0], description: 'Pages' }, local.layouts[1]],
          themes: [{ ...base.themes[0], name: 'Starter theme' }, local.themes[1]],
        },
        conflicts: [],
      });
    });

    it('reports the deepest field when the same element field differs on both sides', () => {
      const home = structurePage('content/home.md', 'Home');
      const base = { structure: [home] };
      const local = { structure: [{ ...home, title: 'Local title' }] };
      const remote = { structure: [{ ...home, title: 'Remote title', menuTitle: 'Menu' }] };

      expect(mergeManifest(base, local, remote)).toEqual({
        manifest: { structure: [{ ...home, title: 'Local title', menuTitle: 'Menu' }] },
        conflicts: ['structure.content/home.md.title'],
      });
    });

    it('still treats arrays of objects without a stable key as whole values', () => {
      const base = { widgets: [{ name: 'a' }] };
      const local = { widgets: [{ name: 'a' }, { name: 'b' }] };
      const remote = { widgets: [{ name: 'a' }, { name: 'c' }] };

      expect(mergeManifest(base, local, remote)).toEqual({
        manifest: { widgets: [{ name: 'a' }, { name: 'b' }] },
        conflicts: ['widgets'],
      });
    });
  });

  it('treats constructor as ordinary data', () => {
    const base = {};
    const local = JSON.parse('{"constructor":{"a":1}}');
    const remote = JSON.parse('{"constructor":{"b":2}}');

    const result = mergeManifest(base, local, remote) as {
      manifest: Record<string, unknown>;
      conflicts: string[];
    };

    expect(result.conflicts).toEqual([]);
    expect(Object.prototype.hasOwnProperty.call(result.manifest, 'constructor')).toBe(true);
    expect(result.manifest.constructor).toEqual({ a: 1, b: 2 });
  });
});
