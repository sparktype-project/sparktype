import { ServiceError } from '@/core/services/sync/serviceClient';
import { sha256Hex } from '@/core/services/sync/hash';
import type { SourceSnapshot, TreeIndex } from '@/core/services/sync/types';
import { MissingLocalBytesError, pullRevision, pushSnapshot } from '../syncOps';
import { createFakeServiceClient } from './fakeServiceClient';

const encoder = new TextEncoder();

async function snapshot(files: Record<string, string>): Promise<SourceSnapshot> {
  const index: TreeIndex = {};
  const bytes = new Map<string, Uint8Array>();

  for (const [path, text] of Object.entries(files)) {
    const data = encoder.encode(text);
    index[path] = { hash: await sha256Hex(data), size: data.length };
    bytes.set(path, data);
  }

  return { index, files: bytes };
}

function syntheticSnapshot(paths: string[], prefix = 'hash'): SourceSnapshot {
  const index: TreeIndex = {};
  for (const [number, path] of paths.entries()) {
    index[path] = { hash: `${prefix}${number}`, size: 1 };
  }
  return { index, files: new Map() };
}

function hashesOf(snapshotValue: SourceSnapshot): string[] {
  return Object.values(snapshotValue.index).map((entry) => entry.hash);
}

function expectBytes(actual: Uint8Array | undefined, expected: Uint8Array | undefined): void {
  expect(Array.from(actual ?? [])).toEqual(Array.from(expected ?? []));
}

function zeroCalls(fake: ReturnType<typeof createFakeServiceClient>) {
  return Object.fromEntries(Object.keys(fake.calls).map((key) => [key, 0]));
}

describe('pushSnapshot', () => {
  test('uploads only the hashes prepare reports missing and commits the exact trees', async () => {
    const fake = createFakeServiceClient();
    const remote = fake.addSite('Site');
    const source = await snapshot({ 'manifest.json': '{"siteId":"s"}', 'content/home.md': '# Home' });
    const built = await snapshot({ 'index.html': '<html></html>' });

    const manifestHash = source.index['manifest.json'].hash;
    fake.putBlob(manifestHash, source.files.get('manifest.json')!);

    const result = await pushSnapshot(fake, remote.id, { baseRevision: null, source, built });

    expect(result).toEqual({ revision: 1 });
    expect(fake.calls.prepare).toBe(1);
    expect(fake.calls.commit).toBe(1);

    const expectedUploads = [...hashesOf(source), ...hashesOf(built)].filter(
      (hash) => hash !== manifestHash,
    );
    expect([...fake.uploadedHashes].sort()).toEqual([...expectedUploads].sort());
    expect(fake.uploadedHashes).not.toContain(manifestHash);

    const stored = fake.getRevision(remote.id, 1);
    expect(stored?.source).toEqual(source.index);
    expect(stored?.built).toEqual(built.index);
  });

  test('reports progress only for the blobs the service asked for, ending at the total', async () => {
    const fake = createFakeServiceClient();
    const remote = fake.addSite('Site');
    const source = await snapshot({ 'manifest.json': '{"siteId":"s"}', 'content/home.md': '# Home' });
    const built = await snapshot({ 'index.html': '<html></html>' });

    // One source blob is already stored, so the server does not ask for it.
    const manifestHash = source.index['manifest.json'].hash;
    fake.putBlob(manifestHash, source.files.get('manifest.json')!);

    const progress: Array<{ done: number; total: number }> = [];
    await pushSnapshot(fake, remote.id, {
      baseRevision: null,
      source,
      built,
      onProgress: (next) => progress.push({ ...next }),
    });

    const total = Object.keys(source.index).length + Object.keys(built.index).length - 1;
    expect(progress[0]).toEqual({ done: 0, total });
    expect(progress[progress.length - 1]).toEqual({ done: total, total });
    expect(progress.map((entry) => entry.done)).toEqual(
      Array.from({ length: total + 1 }, (_, index) => index),
    );
    expect(progress.every((entry) => entry.total === total)).toBe(true);
    expect(fake.calls.uploadBlob).toBe(total);
  });

  test('keeps done correct while uploads run in parallel', async () => {
    const fake = createFakeServiceClient();
    const remote = fake.addSite('Site');
    const files: Record<string, string> = {};
    for (let index = 0; index < 9; index += 1) {
      files[`content/${index}.md`] = `# ${index}`;
    }
    const source = await snapshot(files);

    const originalUpload = fake.uploadBlob.bind(fake);
    fake.uploadBlob = async (missing, bytes) => {
      await new Promise((resolve) => setTimeout(resolve, 5));
      return originalUpload(missing, bytes);
    };

    const progress: Array<{ done: number; total: number }> = [];
    await pushSnapshot(fake, remote.id, {
      baseRevision: null,
      source,
      onProgress: (next) => progress.push({ ...next }),
    });

    expect(progress[progress.length - 1]).toEqual({ done: 9, total: 9 });
    expect(progress.map((entry) => entry.done)).toEqual(
      Array.from({ length: 10 }, (_, index) => index),
    );
    expect(progress.every((entry) => entry.total === 9)).toBe(true);
  });

  test('progress does not go backwards when a missing blob is uploaded again', async () => {
    const fake = createFakeServiceClient();
    const remote = fake.addSite('Site');
    const source = await snapshot({ 'content/home.md': '# Home' });
    const hash = source.index['content/home.md'].hash;
    let firstCommit = true;

    fake.failures.commit = () => {
      if (!firstCommit) return;
      firstCommit = false;
      fake.removeBlob(hash);
      throw new ServiceError('missing_blobs', 422);
    };

    const progress: Array<{ done: number; total: number }> = [];
    await pushSnapshot(fake, remote.id, {
      baseRevision: null,
      source,
      onProgress: (next) => progress.push({ ...next }),
    });

    expect(progress[0]).toEqual({ done: 0, total: 1 });
    expect(progress[progress.length - 1]).toEqual({ done: 1, total: 1 });
    expect(progress.map((entry) => entry.done)).toEqual([0, 1, 1]);
  });

  test('works unchanged when no progress callback is given', async () => {
    const fake = createFakeServiceClient();
    const remote = fake.addSite('Site');
    const source = await snapshot({ 'content/home.md': '# Home' });

    await expect(
      pushSnapshot(fake, remote.id, { baseRevision: null, source }),
    ).resolves.toEqual({ revision: 1 });
  });

  test('a second push of an unchanged tree uploads nothing', async () => {
    const fake = createFakeServiceClient();
    const remote = fake.addSite('Site');
    const source = await snapshot({ 'content/home.md': '# Home' });

    await pushSnapshot(fake, remote.id, { baseRevision: null, source });
    const uploadsAfterFirstPush = [...fake.uploadedHashes];

    const result = await pushSnapshot(fake, remote.id, { baseRevision: 1, source });

    expect(result).toEqual({ revision: 2 });
    expect(fake.uploadedHashes).toEqual(uploadsAfterFirstPush);
    expect(fake.getRevision(remote.id, 2)?.source).toEqual(source.index);
  });

  test('missing_blobs on commit re-prepares and uploads again before retrying once', async () => {
    const fake = createFakeServiceClient();
    const remote = fake.addSite('Site');
    const source = await snapshot({ 'content/home.md': '# Home' });
    const hash = source.index['content/home.md'].hash;
    let firstCommit = true;

    fake.failures.commit = () => {
      if (!firstCommit) return;
      firstCommit = false;
      // Simulate the service losing the uploaded object before accepting the commit.
      fake.removeBlob(hash);
      throw new ServiceError('missing_blobs', 422);
    };

    const result = await pushSnapshot(fake, remote.id, { baseRevision: null, source });

    expect(result).toEqual({ revision: 1 });
    expect(fake.calls.prepare).toBe(2);
    expect(fake.calls.commit).toBe(2);
    expect(fake.uploadedHashes.filter((uploaded) => uploaded === hash)).toHaveLength(2);
  });

  test('a second missing_blobs from commit is thrown unchanged', async () => {
    const fake = createFakeServiceClient();
    const remote = fake.addSite('Site');
    const source = await snapshot({ 'content/home.md': '# Home' });
    const failure = new ServiceError('missing_blobs', 422);
    fake.failures.commit = () => {
      throw failure;
    };

    await expect(
      pushSnapshot(fake, remote.id, { baseRevision: null, source }),
    ).rejects.toBe(failure);

    expect(fake.calls.commit).toBe(2);
    expect(fake.calls.prepare).toBe(2);
  });

  test('every other ServiceError propagates unchanged without a retry', async () => {
    const fake = createFakeServiceClient();
    const remote = fake.addSite('Site');
    const source = await snapshot({ 'content/home.md': '# Home' });
    const failure = new ServiceError('stale', 409);
    fake.failures.commit = () => {
      throw failure;
    };

    await expect(
      pushSnapshot(fake, remote.id, { baseRevision: null, source }),
    ).rejects.toBe(failure);

    expect(fake.calls.commit).toBe(1);
    expect(fake.calls.prepare).toBe(1);
  });

  test('a push of 5001 paths refuses with too_large before any network call', async () => {
    const fake = createFakeServiceClient();
    const remote = fake.addSite('Site');
    const paths = Array.from({ length: 5001 }, (_, index) => `content/${index}.md`);
    const source = syntheticSnapshot(paths);

    await expect(
      pushSnapshot(fake, remote.id, { baseRevision: null, source }),
    ).rejects.toMatchObject({ code: 'too_large' });

    expect(fake.calls).toEqual(zeroCalls(fake));
    expect(fake.uploadedHashes).toEqual([]);
  });

  test('counts a path present in both trees twice against the 5000 limit', async () => {
    const fake = createFakeServiceClient();
    const remote = fake.addSite('Site');
    const shared = Array.from({ length: 2500 }, (_, index) => `content/${index}.md`);
    const source = syntheticSnapshot([...shared, 'content/extra.md'], 'source');
    const built = syntheticSnapshot(shared, 'built');

    await expect(
      pushSnapshot(fake, remote.id, { baseRevision: null, source, built }),
    ).rejects.toMatchObject({ code: 'too_large' });

    expect(fake.calls).toEqual(zeroCalls(fake));
  });

  test('a push of exactly 5000 paths across both trees is allowed', async () => {
    const fake = createFakeServiceClient();
    const remote = fake.addSite('Site');
    const paths = Array.from({ length: 2500 }, (_, index) => `content/${index}.md`);
    const source = syntheticSnapshot(paths, 'source');
    const built = syntheticSnapshot(paths, 'built');
    fake.failures.prepare = () => {
      throw new Error('reached prepare');
    };

    await expect(
      pushSnapshot(fake, remote.id, { baseRevision: null, source, built }),
    ).rejects.toThrow('reached prepare');

    expect(fake.calls.prepare).toBe(1);
    expect(fake.calls.commit).toBe(0);
  });

  test('MissingLocalBytesError thrown for a missing hash with no bytes', async () => {
    const fake = createFakeServiceClient();
    const remote = fake.addSite('Site');
    const source: SourceSnapshot = {
      index: { 'content/home.md': { hash: 'hash-without-bytes', size: 3 } },
      files: new Map(),
    };

    await expect(
      pushSnapshot(fake, remote.id, { baseRevision: null, source }),
    ).rejects.toBeInstanceOf(MissingLocalBytesError);
    expect(fake.calls.uploadBlob).toBe(0);
  });

  test('an unknown hash is a programming error and throws a plain Error', async () => {
    const fake = createFakeServiceClient();
    const remote = fake.addSite('Site');
    const source: SourceSnapshot = {
      index: { 'content/home.md': { hash: 'hash-without-bytes', size: 3 } },
      files: new Map(),
    };

    const error = await pushSnapshot(fake, remote.id, { baseRevision: null, source }).catch(
      (caught: unknown) => caught,
    );

    expect(error).toBeInstanceOf(Error);
    expect(error).not.toBeInstanceOf(ServiceError);
    expect(error).toBeInstanceOf(MissingLocalBytesError);
    expect(fake.calls.uploadBlob).toBe(0);
  });

  test('carried-forward built index (no files) is committed without uploads', async () => {
    const fake = createFakeServiceClient();
    const remote = fake.addSite('Site');
    const source = await snapshot({ 'content/home.md': '# Home' });
    const built = await snapshot({
      'index.html': '<html>Home</html>',
      '_site/content/home.md': '# Home',
    });

    await pushSnapshot(fake, remote.id, { baseRevision: null, source, built });
    const uploadsAfterFirstPush = [...fake.uploadedHashes];

    // Only a draft edit changes the source; the built tree is carried forward as an index with
    // no bytes. The service already has those blobs, so nothing built is uploaded again.
    const editedSource = await snapshot({ 'content/draft.md': '# Draft' });
    const result = await pushSnapshot(fake, remote.id, {
      baseRevision: 1,
      source: editedSource,
      built: { index: built.index },
    });

    expect(result).toEqual({ revision: 2 });
    expect(fake.uploadedHashes).toEqual([
      ...uploadsAfterFirstPush,
      editedSource.index['content/draft.md'].hash,
    ]);

    const stored = fake.getRevision(remote.id, 2);
    expect(stored?.source).toEqual(editedSource.index);
    expect(stored?.built).toEqual(built.index);
  });

  test('a carried-forward built index throws MissingLocalBytesError when its blobs are gone', async () => {
    const fake = createFakeServiceClient();
    const remote = fake.addSite('Site');
    const source = await snapshot({ 'content/home.md': '# Home' });
    const built = await snapshot({ 'index.html': '<html>Home</html>' });

    await pushSnapshot(fake, remote.id, { baseRevision: null, source, built });
    fake.removeBlob(built.index['index.html'].hash);

    const editedSource = await snapshot({ 'content/draft.md': '# Draft' });
    await expect(
      pushSnapshot(fake, remote.id, {
        baseRevision: 1,
        source: editedSource,
        built: { index: built.index },
      }),
    ).rejects.toBeInstanceOf(MissingLocalBytesError);
  });

  test('uploads with at most four blobs in flight', async () => {
    const fake = createFakeServiceClient();
    const remote = fake.addSite('Site');
    const files: Record<string, string> = {};
    for (let index = 0; index < 9; index += 1) {
      files[`content/${index}.md`] = `# ${index}`;
    }
    const source = await snapshot(files);

    let active = 0;
    let peak = 0;
    const originalUpload = fake.uploadBlob.bind(fake);
    fake.uploadBlob = async (missing, bytes) => {
      active += 1;
      peak = Math.max(peak, active);
      await new Promise((resolve) => setTimeout(resolve, 5));
      active -= 1;
      return originalUpload(missing, bytes);
    };

    await pushSnapshot(fake, remote.id, { baseRevision: null, source });

    expect(peak).toBe(4);
    expect(fake.calls.uploadBlob).toBe(9);
  });
});

describe('pullRevision', () => {
  async function createRemoteWithRevision() {
    const fake = createFakeServiceClient();
    const remote = fake.addSite('Site');
    const source = await snapshot({
      'manifest.json': '{"siteId":"s"}',
      'content/home.md': '# Home',
      'content/about.md': '# About',
    });
    await pushSnapshot(fake, remote.id, { baseRevision: null, source });
    return { fake, remote, source };
  }

  test('downloads only hashes absent from have and reuses the bytes it already has', async () => {
    const { fake, remote, source } = await createRemoteWithRevision();
    const have: SourceSnapshot = {
      index: {
        'manifest.json': source.index['manifest.json'],
        'content/home.md': source.index['content/home.md'],
      },
      files: new Map([
        ['manifest.json', source.files.get('manifest.json')!],
        ['content/home.md', source.files.get('content/home.md')!],
      ]),
    };
    const download = vi.spyOn(fake, 'downloadBlobs');

    const pulled = await pullRevision(fake, remote.id, 1, have);

    expect(download).toHaveBeenCalledTimes(1);
    expect(download.mock.calls[0][2]).toEqual([source.index['content/about.md'].hash]);
    expect(pulled.index).toEqual(source.index);
    expectBytes(pulled.files.get('manifest.json'), have.files.get('manifest.json'));
    expectBytes(pulled.files.get('content/home.md'), have.files.get('content/home.md'));
    expectBytes(pulled.files.get('content/about.md'), source.files.get('content/about.md'));
  });

  test('downloads every hash when have has no matching paths', async () => {
    const { fake, remote, source } = await createRemoteWithRevision();
    const download = vi.spyOn(fake, 'downloadBlobs');

    const pulled = await pullRevision(fake, remote.id, 1);

    const requested = download.mock.calls[0][2];
    expect([...requested].sort()).toEqual([...new Set(hashesOf(source))].sort());
    expect([...pulled.files.keys()].sort()).toEqual([...source.files.keys()].sort());
    for (const [path, bytes] of source.files) {
      expectBytes(pulled.files.get(path), bytes);
    }
  });

  test('re-downloads a path whose hash changed, even when have has the path', async () => {
    const { fake, remote, source } = await createRemoteWithRevision();
    const have = await snapshot({ 'content/home.md': '# Old home' });
    const download = vi.spyOn(fake, 'downloadBlobs');

    const pulled = await pullRevision(fake, remote.id, 1, have);

    expect(download.mock.calls[0][2]).toContain(source.index['content/home.md'].hash);
    expectBytes(pulled.files.get('content/home.md'), source.files.get('content/home.md'));
  });

  test('downloads a hash shared by two paths once', async () => {
    const fake = createFakeServiceClient();
    const remote = fake.addSite('Site');
    const source = await snapshot({ 'a.txt': 'same', 'b.txt': 'same' });
    await pushSnapshot(fake, remote.id, { baseRevision: null, source });
    const download = vi.spyOn(fake, 'downloadBlobs');

    const pulled = await pullRevision(fake, remote.id, 1);

    expect(download.mock.calls[0][2]).toHaveLength(1);
    expectBytes(pulled.files.get('a.txt'), source.files.get('a.txt'));
    expectBytes(pulled.files.get('b.txt'), source.files.get('b.txt'));
  });

  test('a manifest path whose downloaded body is missing throws missing_blobs', async () => {
    const { fake, remote } = await createRemoteWithRevision();
    vi.spyOn(fake, 'downloadBlobs').mockResolvedValue(new Map());

    const error = await pullRevision(fake, remote.id, 1).catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(ServiceError);
    expect((error as ServiceError).code).toBe('missing_blobs');
  });

  test('reports progress for every file downloaded, monotonic and ending at the total', async () => {
    const { fake, remote, source } = await createRemoteWithRevision();
    const progress: Array<{ done: number; total: number }> = [];

    const pulled = await pullRevision(fake, remote.id, 1, undefined, {
      onProgress: (next) => progress.push({ ...next }),
    });

    const total = Object.keys(source.index).length;
    expect(progress[0]).toEqual({ done: 0, total });
    expect(progress[progress.length - 1]).toEqual({ done: total, total });
    expect(progress.map((entry) => entry.done)).toEqual(
      Array.from({ length: total + 1 }, (_, index) => index),
    );
    expect(progress.every((entry) => entry.total === total)).toBe(true);
    expect([...pulled.files.keys()].sort()).toEqual([...source.files.keys()].sort());
  });

  test('reports no progress when every file is already on this device', async () => {
    const { fake, remote, source } = await createRemoteWithRevision();
    const progress: Array<{ done: number; total: number }> = [];

    await pullRevision(fake, remote.id, 1, source, {
      onProgress: (next) => progress.push({ ...next }),
    });

    expect(progress).toEqual([]);
  });

  test('pullRevision returns builtIndex', async () => {
    const fake = createFakeServiceClient();
    const remote = fake.addSite('Site');
    const source = await snapshot({ 'content/home.md': '# Home' });
    const built = await snapshot({ 'index.html': '<html>Home</html>' });
    await pushSnapshot(fake, remote.id, { baseRevision: null, source, built });

    const pulled = await pullRevision(fake, remote.id, 1);

    expect(pulled.builtIndex).toEqual(built.index);
    // The built blobs are never downloaded: carrying it forward needs only the index.
    expect([...pulled.files.keys()]).toEqual(['content/home.md']);
  });

  test('omits builtIndex when the revision has no built tree', async () => {
    const { fake, remote } = await createRemoteWithRevision();

    const pulled = await pullRevision(fake, remote.id, 1);

    expect(pulled.builtIndex).toBeUndefined();
  });
});
