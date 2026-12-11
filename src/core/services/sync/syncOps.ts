/**
 * Push and pull primitives over the source tree.
 *
 * `pushSnapshot` is the only place that decides what to upload: it lets the service say which
 * blobs it is missing, uploads exactly those from the snapshot bytes, and commits. A commit
 * rejected for missing blobs gets one re-prepare and one retry; every other `ServiceError`
 * reaches the caller unchanged so the engine can act on `stale`, `unauthorized` and so on.
 *
 * `pullRevision` downloads only blobs the caller does not already hold with the same hash.
 */
import { ServiceError } from './serviceClient';
import type { PrepareMissing, ServiceClient, Trees } from './serviceClient';
import type { SourceSnapshot, TreeFiles, TreeIndex } from './types';

/** The service accepts at most 5000 files in one push. */
const MAX_FILES_PER_PUSH = 5000;

/** Uploads in flight at once; a large first push would otherwise open every request at once. */
const UPLOAD_CONCURRENCY = 4;

/**
 * A built tree being pushed. A freshly built tree carries its bytes; a carried-forward tree
 * (unchanged since the last push) only needs its index, because the service already stores the
 * blobs. Re-uploading them would be pointless and is impossible after garbage collection.
 */
export type BuiltTreeInput = SourceSnapshot | { index: TreeIndex; files?: undefined };

/**
 * Thrown when the service reports a blob missing and the snapshot carries no bytes for it. For a
 * carried-forward built tree this means the built blobs were garbage collected; the engine reacts
 * by rebuilding once so the bytes exist again.
 */
export class MissingLocalBytesError extends Error {
  constructor(message = 'No local bytes for a blob the service reported missing') {
    super(message);
    this.name = 'MissingLocalBytesError';
  }
}

/** Reports files uploaded so far out of the files that had to be uploaded. */
export interface UploadProgress {
  done: number;
  total: number;
}

export type UploadProgressHandler = (progress: UploadProgress) => void;

/**
 * Counts the files a push carries.
 *
 * Rule: every path in `source` plus every path in `built`; a path that appears in both trees
 * counts twice. The service limit is 5000 files per push, and treating each tree as its own set
 * of stored files is the conservative reading. Checking it here fails before `prepare` and
 * before any upload, so a site the service would reject is never half-pushed or retried.
 */
function countFiles(trees: Trees): number {
  const builtFiles = trees.built ? Object.keys(trees.built).length : 0;
  return Object.keys(trees.source).length + builtFiles;
}

/** Maps the hash of each indexed path to its bytes, so a missing-blob lookup is O(1). */
function bytesByHash(snapshot?: { index: TreeIndex; files?: TreeFiles }): Map<string, Uint8Array> {
  const bytes = new Map<string, Uint8Array>();
  if (!snapshot?.files) return bytes;

  for (const [path, data] of snapshot.files) {
    const entry = snapshot.index[path];
    if (entry && !bytes.has(entry.hash)) {
      bytes.set(entry.hash, data);
    }
  }

  return bytes;
}

async function forEachWithConcurrency<T>(
  items: T[],
  limit: number,
  run: (item: T) => Promise<void>,
): Promise<void> {
  let next = 0;

  const worker = async (): Promise<void> => {
    while (next < items.length) {
      const index = next;
      next += 1;
      await run(items[index]);
    }
  };

  const workers = Array.from({ length: Math.min(limit, items.length) }, worker);
  await Promise.all(workers);
}

export async function pushSnapshot(
  client: ServiceClient,
  remoteSiteId: string,
  args: {
    baseRevision: number | null;
    source: SourceSnapshot;
    built?: BuiltTreeInput;
    message?: string;
    /** Called with the count of files the service asked for, then after each one is uploaded. */
    onProgress?: UploadProgressHandler;
  },
): Promise<{ revision: number }> {
  const trees: Trees = { source: args.source.index };
  if (args.built) trees.built = args.built.index;

  if (countFiles(trees) > MAX_FILES_PER_PUSH) {
    throw new ServiceError('too_large');
  }

  const localBytes = new Map(bytesByHash(args.source));
  for (const [hash, bytes] of bytesByHash(args.built)) {
    if (!localBytes.has(hash)) localBytes.set(hash, bytes);
  }

  // Progress counts distinct hashes the service reported missing. A hash whose upload is retried
  // after `missing_blobs` is not counted twice, so `done` never goes backwards or exceeds `total`.
  const counted = new Set<string>();
  let done = 0;
  let total = 0;

  const upload = async (missing: PrepareMissing[]): Promise<void> => {
    // The service answers with one entry per missing hash. Dedupe defensively so a hash
    // shared by two paths is uploaded once.
    const byHash = new Map(missing.map((entry) => [entry.hash, entry]));
    const entries = [...byHash.values()];
    total += entries.filter((entry) => !counted.has(entry.hash)).length;
    args.onProgress?.({ done, total });

    await forEachWithConcurrency(entries, UPLOAD_CONCURRENCY, async (entry) => {
      const bytes = localBytes.get(entry.hash);
      if (!bytes) {
        // The index named a blob the snapshot does not carry. For a carried-forward built tree
        // this is a garbage-collected blob, which the engine recovers from by rebuilding.
        throw new MissingLocalBytesError();
      }
      await client.uploadBlob(entry, bytes);

      if (!counted.has(entry.hash)) {
        counted.add(entry.hash);
        done += 1;
        args.onProgress?.({ done, total });
      }
    });
  };

  const commitInput = {
    baseRevision: args.baseRevision,
    trees,
    ...(args.message !== undefined ? { message: args.message } : {}),
  };

  await upload(await client.prepare(remoteSiteId, { baseRevision: args.baseRevision, trees }));

  try {
    const result = await client.commit(remoteSiteId, commitInput);
    return { revision: result.revision };
  } catch (error) {
    if (!(error instanceof ServiceError) || error.code !== 'missing_blobs') {
      throw error;
    }

    // A blob the service accepted at prepare was lost or rejected by commit. Ask again and
    // retry exactly once; a second missing_blobs is thrown unchanged.
    await upload(await client.prepare(remoteSiteId, { baseRevision: args.baseRevision, trees }));
    const result = await client.commit(remoteSiteId, commitInput);
    return { revision: result.revision };
  }
}

/** Reports files downloaded so far out of the files that had to be downloaded. */
export interface DownloadProgress {
  done: number;
  total: number;
}

export async function pullRevision(
  client: ServiceClient,
  remoteSiteId: string,
  revision: number,
  have?: SourceSnapshot,
  options: { onProgress?(progress: DownloadProgress): void } = {},
): Promise<SourceSnapshot & { builtIndex?: TreeIndex }> {
  const manifest = await client.getManifest(remoteSiteId, revision);
  const index = manifest.source;
  const files: TreeFiles = new Map();
  const needed = new Set<string>();
  let pendingFiles = 0;

  for (const [path, entry] of Object.entries(index)) {
    const reusable = have?.index[path]?.hash === entry.hash ? have.files.get(path) : undefined;

    if (reusable) {
      files.set(path, reusable);
    } else {
      needed.add(entry.hash);
      pendingFiles += 1;
    }
  }

  if (needed.size > 0) {
    // The download call returns every blob at once, so progress is reported as the download loop
    // below places each file. `total` counts files, not distinct blobs: two paths that share bytes
    // are still two files in the person's site.
    options.onProgress?.({ done: 0, total: pendingFiles });
    const downloaded = await client.downloadBlobs(remoteSiteId, revision, [...needed]);
    let done = 0;

    for (const [path, entry] of Object.entries(index)) {
      if (files.has(path)) continue;

      const bytes = downloaded.get(entry.hash);
      if (!bytes) {
        throw new ServiceError('missing_blobs');
      }
      files.set(path, bytes);
      done += 1;
      options.onProgress?.({ done, total: pendingFiles });
    }
  }

  // The built tree is a manifest-only index: its blobs are already stored by the revision and the
  // engine never needs to download them to carry the tree forward.
  return manifest.built ? { index, files, builtIndex: manifest.built } : { index, files };
}
