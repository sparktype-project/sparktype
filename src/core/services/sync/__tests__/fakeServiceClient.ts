/**
 * In-memory `ServiceClient` for tests.
 *
 * Keeps blobs by SHA-256 hex, one manifest per revision and a current revision per site, and
 * enforces compare-and-set on `prepare`/`commit` the way the real service does. A test can:
 * - read `calls` (one counter per service method) and `uploadedHashes` (every hash handed to
 *   `uploadBlob`, in order);
 * - seed, inspect or remove blob bytes with `putBlob`, `hasBlob` and `removeBlob`;
 * - read revisions with `getRevision` and `revisionCount`, and create a remote site with
 *   `addSite`;
 * - inject a failure per method through `failures`, e.g.
 *   `fake.failures.commit = () => { throw new ServiceError('missing_blobs'); }`. The failure
 *   runs after the call is counted and before the in-memory implementation.
 *
 * Ids and timestamps are deterministic so runs do not depend on the clock.
 */
import { ServiceError } from '../serviceClient';
import type { PrepareMissing, RemoteSite, ServiceClient, Trees } from '../serviceClient';
import type { TreeIndex } from '../types';

/** Mirrors the service's 5000-file push limit. */
const MAX_FILES_PER_PUSH = 5000;

export type FakeServiceMethod =
  | 'me'
  | 'listSites'
  | 'createSite'
  | 'getSite'
  | 'deleteSite'
  | 'prepare'
  | 'uploadBlob'
  | 'commit'
  | 'getManifest'
  | 'downloadBlobs';

export interface FakeRevision {
  number: number;
  trees: Trees;
  message?: string;
}

export interface FakeSite {
  site: RemoteSite;
  revisions: FakeRevision[];
}

export interface FakeServiceClient extends ServiceClient {
  calls: Record<FakeServiceMethod, number>;
  uploadedHashes: string[];
  failures: Partial<Record<FakeServiceMethod, (...args: unknown[]) => void | Promise<void>>>;
  sites: Map<string, FakeSite>;
  /** Creates a remote site with no revisions and returns it. */
  addSite(name: string): RemoteSite;
  /** Stores blob bytes as if they had been uploaded. */
  putBlob(hash: string, bytes: Uint8Array): void;
  hasBlob(hash: string): boolean;
  /** Drops a stored blob, e.g. to simulate lost or wrong-size uploads. */
  removeBlob(hash: string): void;
  /** The stored manifest for a revision, or `null` when it does not exist. */
  getRevision(siteId: string, revision: number): Trees | null;
  revisionCount(siteId: string): number;
}

function cloneIndex(index: TreeIndex): TreeIndex {
  const copy: TreeIndex = {};
  for (const [path, entry] of Object.entries(index)) {
    copy[path] = { hash: entry.hash, size: entry.size };
  }
  return copy;
}

function cloneTrees(trees: Trees): Trees {
  return trees.built
    ? { source: cloneIndex(trees.source), built: cloneIndex(trees.built) }
    : { source: cloneIndex(trees.source) };
}

function treeIndexes(trees: Trees): TreeIndex[] {
  return trees.built ? [trees.source, trees.built] : [trees.source];
}

function countTreeFiles(trees: Trees): number {
  return treeIndexes(trees).reduce((total, index) => total + Object.keys(index).length, 0);
}

function treeHashes(trees: Trees): string[] {
  const hashes: string[] = [];
  for (const index of treeIndexes(trees)) {
    for (const entry of Object.values(index)) {
      hashes.push(entry.hash);
    }
  }
  return hashes;
}

export function createFakeServiceClient(): FakeServiceClient {
  const sites = new Map<string, FakeSite>();
  const blobs = new Map<string, Uint8Array>();
  const calls: Record<FakeServiceMethod, number> = {
    me: 0,
    listSites: 0,
    createSite: 0,
    getSite: 0,
    deleteSite: 0,
    prepare: 0,
    uploadBlob: 0,
    commit: 0,
    getManifest: 0,
    downloadBlobs: 0,
  };
  const uploadedHashes: string[] = [];
  const failures: FakeServiceClient['failures'] = {};

  let siteCounter = 0;
  let clock = 0;

  function now(): string {
    return new Date(Date.UTC(2026, 0, 1, 0, 0, clock++)).toISOString();
  }

  function addSite(name: string): RemoteSite {
    siteCounter += 1;
    const timestamp = now();
    const site: RemoteSite = {
      id: `fake-site-${siteCounter}`,
      name,
      currentRevision: null,
      createdAt: timestamp,
      updatedAt: timestamp,
    };
    sites.set(site.id, { site, revisions: [] });
    return { ...site };
  }

  function findSite(siteId: string): FakeSite {
    const site = sites.get(siteId);
    if (!site) throw new ServiceError('not_found', 404);
    return site;
  }

  function findRevision(siteId: string, revision: number): FakeRevision {
    const site = findSite(siteId);
    const found = site.revisions.find((entry) => entry.number === revision);
    if (!found) throw new ServiceError('not_found', 404);
    return found;
  }

  function assertBase(site: FakeSite, baseRevision: number | null): void {
    if (baseRevision !== site.site.currentRevision) {
      throw new ServiceError('stale', 409);
    }
  }

  function assertWithinFileLimit(trees: Trees): void {
    if (countTreeFiles(trees) > MAX_FILES_PER_PUSH) {
      throw new ServiceError('too_large', 413);
    }
  }

  async function invoke<T>(
    method: FakeServiceMethod,
    args: unknown[],
    run: () => Promise<T> | T,
  ): Promise<T> {
    calls[method] += 1;
    const failure = failures[method];
    if (failure) await failure(...args);
    return run();
  }

  return {
    sites,
    calls,
    uploadedHashes,
    failures,
    addSite,
    putBlob(hash, bytes) {
      blobs.set(hash, new Uint8Array(bytes));
    },
    hasBlob(hash) {
      return blobs.has(hash);
    },
    removeBlob(hash) {
      blobs.delete(hash);
    },
    getRevision(siteId, revision) {
      try {
        return cloneTrees(findRevision(siteId, revision).trees);
      } catch {
        return null;
      }
    },
    revisionCount(siteId) {
      return sites.get(siteId)?.revisions.length ?? 0;
    },

    me() {
      return invoke('me', [], () => ({ id: 'fake-user', email: 'person@example.test' }));
    },

    listSites() {
      return invoke('listSites', [], () => [...sites.values()].map((entry) => ({ ...entry.site })));
    },

    createSite(name) {
      return invoke('createSite', [name], () => addSite(name));
    },

    getSite(id) {
      return invoke('getSite', [id], () => ({ ...findSite(id).site }));
    },

    deleteSite(id) {
      return invoke('deleteSite', [id], () => {
        findSite(id);
        sites.delete(id);
      });
    },

    prepare(siteId, input) {
      return invoke('prepare', [siteId, input], () => {
        const site = findSite(siteId);
        assertBase(site, input.baseRevision);
        assertWithinFileLimit(input.trees);

        const missingByHash = new Map<string, number>();
        for (const index of treeIndexes(input.trees)) {
          for (const entry of Object.values(index)) {
            if (!blobs.has(entry.hash) && !missingByHash.has(entry.hash)) {
              missingByHash.set(entry.hash, entry.size);
            }
          }
        }

        const missing: PrepareMissing[] = [...missingByHash.entries()]
          .sort(([left], [right]) => left.localeCompare(right))
          .map(([hash, size]) => ({
            hash,
            size,
            uploadUrl: `https://upload.fake.invalid/${hash}`,
            headers: { 'x-amz-checksum-sha256': hash },
          }));
        return missing;
      });
    },

    uploadBlob(missing, bytes) {
      return invoke('uploadBlob', [missing, bytes], () => {
        uploadedHashes.push(missing.hash);
        blobs.set(missing.hash, new Uint8Array(bytes));
      });
    },

    commit(siteId, input) {
      return invoke('commit', [siteId, input], () => {
        const site = findSite(siteId);
        assertBase(site, input.baseRevision);
        assertWithinFileLimit(input.trees);

        for (const hash of treeHashes(input.trees)) {
          if (!blobs.has(hash)) throw new ServiceError('missing_blobs', 422);
        }

        const revision = (site.site.currentRevision ?? 0) + 1;
        site.revisions.push({ number: revision, trees: cloneTrees(input.trees), message: input.message });
        site.site = { ...site.site, currentRevision: revision, updatedAt: now() };
        return { revision, idempotent: false };
      });
    },

    getManifest(siteId, revision) {
      return invoke('getManifest', [siteId, revision], () =>
        cloneTrees(findRevision(siteId, revision).trees),
      );
    },

    downloadBlobs(siteId, revision, hashes) {
      return invoke('downloadBlobs', [siteId, revision, hashes], () => {
        const allowed = new Set(treeHashes(findRevision(siteId, revision).trees));
        const result = new Map<string, Uint8Array>();

        for (const hash of new Set(hashes)) {
          const bytes = blobs.get(hash);
          if (allowed.has(hash) && bytes) {
            result.set(hash, new Uint8Array(bytes));
          }
        }

        return result;
      });
    },
  };
}
