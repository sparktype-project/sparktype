import { mergeTreeIndexes } from '@/core/services/sync/merge/mergeTrees';
import type { TreeEntry, TreeIndex } from '@/core/services/sync/types';

const entry = (hash: string, size = 1): TreeEntry => ({ hash, size });

interface Case {
  name: string;
  base: TreeIndex;
  local: TreeIndex;
  remote: TreeIndex;
  merged: TreeIndex;
  conflicts?: { path: string; kind: 'both-changed' | 'changed-vs-deleted' }[];
  bothChanged?: string[];
}

const path = 'content/page.md';

const cases: Case[] = [
  {
    name: 'changed only locally wins',
    base: { [path]: entry('base') },
    local: { [path]: entry('local') },
    remote: { [path]: entry('base') },
    merged: { [path]: entry('local') },
    bothChanged: [],
  },
  {
    name: 'changed only remotely wins',
    base: { [path]: entry('base') },
    local: { [path]: entry('base') },
    remote: { [path]: entry('remote') },
    merged: { [path]: entry('remote') },
    bothChanged: [],
  },
  {
    name: 'the same change on both sides is not a conflict',
    base: { [path]: entry('base') },
    local: { [path]: entry('same') },
    remote: { [path]: entry('same') },
    merged: { [path]: entry('same') },
    bothChanged: [],
  },
  {
    name: 'added on both sides with different hashes is bothChanged',
    base: {},
    local: { [path]: entry('local') },
    remote: { [path]: entry('remote') },
    merged: {},
    bothChanged: [path],
  },
  {
    name: 'added on one side only wins',
    base: {},
    local: { [path]: entry('local') },
    remote: {},
    merged: { [path]: entry('local') },
    bothChanged: [],
  },
  {
    name: 'deleted remotely and unchanged locally is deleted',
    base: { [path]: entry('base') },
    local: { [path]: entry('base') },
    remote: {},
    merged: {},
    bothChanged: [],
  },
  {
    name: 'deleted locally and unchanged remotely is deleted',
    base: { [path]: entry('base') },
    local: {},
    remote: { [path]: entry('base') },
    merged: {},
    bothChanged: [],
  },
  {
    name: 'deleted locally and changed remotely is changed-vs-deleted',
    base: { [path]: entry('base') },
    local: {},
    remote: { [path]: entry('remote') },
    merged: {},
    conflicts: [{ path, kind: 'changed-vs-deleted' }],
    bothChanged: [],
  },
  {
    name: 'deleted remotely and changed locally is changed-vs-deleted',
    base: { [path]: entry('base') },
    local: { [path]: entry('local') },
    remote: {},
    merged: {},
    conflicts: [{ path, kind: 'changed-vs-deleted' }],
    bothChanged: [],
  },
  {
    name: 'unchanged everywhere is kept',
    base: { [path]: entry('base') },
    local: { [path]: entry('base') },
    remote: { [path]: entry('base') },
    merged: { [path]: entry('base') },
    bothChanged: [],
  },
  {
    name: 'deleted on both sides stays deleted',
    base: { [path]: entry('base') },
    local: {},
    remote: {},
    merged: {},
    bothChanged: [],
  },
  {
    name: 'changed differently on both sides is bothChanged',
    base: { [path]: entry('base') },
    local: { [path]: entry('local') },
    remote: { [path]: entry('remote') },
    merged: {},
    bothChanged: [path],
  },
];

describe('mergeTreeIndexes', () => {
  it.each(cases)('$name', ({ base, local, remote, merged, conflicts = [], bothChanged = [] }) => {
    const result = mergeTreeIndexes(base, local, remote);

    expect(result.merged).toEqual(merged);
    expect(result.conflicts).toEqual(conflicts);
    expect(result.bothChanged.sort()).toEqual([...bothChanged].sort());
  });

  it('merges many independent paths in one pass', () => {
    const base: TreeIndex = {
      'content/a.md': entry('a'),
      'content/b.md': entry('b'),
      'content/c.md': entry('c'),
    };
    const local: TreeIndex = {
      'content/a.md': entry('a-local'),
      'content/b.md': entry('b'),
      'content/c.md': entry('c'),
    };
    const remote: TreeIndex = {
      'content/a.md': entry('a'),
      'content/b.md': entry('b-remote'),
      'content/c.md': entry('c'),
    };

    const result = mergeTreeIndexes(base, local, remote);

    expect(result.merged).toEqual({
      'content/a.md': entry('a-local'),
      'content/b.md': entry('b-remote'),
      'content/c.md': entry('c'),
    });
    expect(result.conflicts).toEqual([]);
    expect(result.bothChanged).toEqual([]);
  });

  it('treats a size-only change as a change', () => {
    const result = mergeTreeIndexes(
      { [path]: entry('base', 1) },
      { [path]: entry('local', 2) },
      { [path]: entry('base', 1) },
    );

    expect(result.merged).toEqual({ [path]: entry('local', 2) });
  });

  it('does not pollute prototypes from a path named __proto__', () => {
    const result = mergeTreeIndexes({}, {}, { ['__proto__']: entry('x') });

    expect(Object.prototype.hasOwnProperty.call(result.merged, '__proto__')).toBe(true);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });
});
