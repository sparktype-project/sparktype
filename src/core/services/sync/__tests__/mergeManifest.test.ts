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
