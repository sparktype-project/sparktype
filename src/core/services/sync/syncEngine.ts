/**
 * The per-site sync engine: pull, three-way merge, apply, push, retry.
 *
 * One cycle for a connected site fetches the remote site, pulls a newer revision, merges it
 * against the local snapshot with the last synced tree as the base, applies the merge locally
 * (honouring a page open with unsaved edits), then pushes whatever the remote does not have.
 * Local edits are always an input to the merge and are never discarded; a merge that cannot be
 * resolved stops before anything is written and waits for `resolveConflicts`.
 *
 * Every operation for a site runs through `withSiteSyncLock`, the same promise chain the GitHub
 * sync entry points use, so the two syncs never overlap on one site.
 *
 * Nothing here logs file contents, tokens or URLs; failures surface as a status and a fixed,
 * human-readable message from `ServiceError`.
 */
import type { LocalSiteData } from '@/core/types';
import { getManifestById } from '@/core/services/localFileSystem.service';
import { applySnapshotToLocal, loadLocalSnapshot } from './applyTree';
import { onSiteChange } from './changeBus';
import { sha256Hex } from './hash';
import { mergeManifest } from './merge/mergeManifest';
import { mergeText } from './merge/mergeText';
import { mergeTreeIndexes } from './merge/mergeTrees';
import { ServiceError } from './serviceClient';
import type { RemoteSite, ServiceClient } from './serviceClient';
import { useServicesSyncStore } from './servicesSyncStore';
import { pullRevision, pushSnapshot } from './syncOps';
import { servicesSyncState } from './syncState';
import type { ServicesSyncState, SyncStatus } from './syncState';
import type { SkippedFile } from './treeMapper';
import { sourceTreeToSite } from './treeMapper';
import type { MergeConflict, SourceSnapshot, TreeEntry, TreeFiles, TreeIndex } from './types';

export interface EditorHooks {
  /** The content path open with unsaved edits, if any. */
  getOpenDirtyPath(siteId: string): string | null;
  /** Called after a pulled tree was applied, for a path the editor may have open. */
  reloadOpenPath(siteId: string, path: string): void;
}

export interface SyncEngine {
  /** Create the remote site (name from the manifest title), push revision 1 and store the state. */
  connect(siteId: string): Promise<void>;
  /** New device: pull the latest revision, create the local site and store the state. */
  openRemote(remoteSiteId: string): Promise<{ siteId: string }>;
  /** Clear the sync state and status only; the remote site is untouched. */
  disconnect(siteId: string): Promise<void>;
  syncNow(siteId: string): Promise<void>;
  /** Subscribe to local changes, window focus and the online event; returns stop. */
  start(): () => void;
  /** The editor calls this when a site loads: pull and merge if the site is connected. */
  siteOpened(siteId: string): void;
  resolveConflicts(
    siteId: string,
    choices: Record<string, 'keep-local' | 'accept-remote'>,
  ): Promise<void>;
}

const DEFAULT_DEBOUNCE_MS = 5000;
const DEFAULT_BACKOFF_START_MS = 30_000;
const DEFAULT_BACKOFF_MAX_MS = 600_000;
const MAX_STALE_ATTEMPTS = 5;
/** A focus event no more often than this per site; `online` and app start always run. */
const FOCUS_THROTTLE_MS = 15_000;

const MANIFEST_PATH = 'manifest.json';
const CONTENT_PREFIX = 'content/';

const encoder = new TextEncoder();
const decoder = new TextDecoder();

/**
 * Per-site promise chain shared by the engine and GitHub sync. A caller never runs before the
 * previous operation for the same site has settled, and one failure does not break the chain.
 */
const siteLocks = new Map<string, Promise<void>>();

export function withSiteSyncLock<T>(siteId: string, fn: () => Promise<T>): Promise<T> {
  const previous = siteLocks.get(siteId) ?? Promise.resolve();
  const result = previous.then(fn, fn);
  const settled = result.then(
    () => undefined,
    () => undefined,
  );

  siteLocks.set(siteId, settled);
  void settled.then(() => {
    if (siteLocks.get(siteId) === settled) siteLocks.delete(siteId);
  });

  return result;
}

type CycleResult = 'done' | 'stop' | 'repeat' | 'stale';

interface MergeContext {
  /** The local site before the merge, used to keep secrets and device-local manifest fields. */
  site: LocalSiteData;
  local: SourceSnapshot;
  pulled: SourceSnapshot;
  remote: RemoteSite;
  /** `state.baseIndex` before this cycle, the three-way merge base. */
  previousBase: TreeIndex;
  /** `state.lastSyncedRevision` before this cycle. */
  priorSyncedRevision: number | null;
  /** Change-bus generation the merge was built from. */
  generation: number;
}

interface ConflictContext extends MergeContext {
  /** The merge with every non-conflicting path resolved; conflicted paths are absent. */
  partial: SourceSnapshot;
  conflicts: string[];
  /** Choices already given for this conflict, kept across attempts while the user resolves. */
  choices?: Record<string, 'keep-local' | 'accept-remote'>;
}

type StatusPatch = { status: SyncStatus } & Partial<{
  detail: string;
  conflicts: string[];
  updateAvailable: string[];
  skipped: SkippedFile[];
}>;

function entryAt(index: TreeIndex, path: string): TreeEntry | undefined {
  return Object.prototype.hasOwnProperty.call(index, path) ? index[path] : undefined;
}

function sameEntry(a: TreeEntry | undefined, b: TreeEntry | undefined): boolean {
  if (a === undefined || b === undefined) return a === b;
  return a.hash === b.hash && a.size === b.size;
}

function sameIndex(a: TreeIndex, b: TreeIndex): boolean {
  const aKeys = Object.keys(a);
  const bKeys = Object.keys(b);
  if (aKeys.length !== bKeys.length) return false;

  for (const path of aKeys) {
    const other = entryAt(b, path);
    if (!other || !sameEntry(a[path], other)) return false;
  }

  return true;
}

/** Paths whose entry differs between two indexes, deletions included. */
function changedPaths(before: TreeIndex, after: TreeIndex): Set<string> {
  const paths = new Set([...Object.keys(before), ...Object.keys(after)]);
  const changed = new Set<string>();

  for (const path of paths) {
    if (!sameEntry(entryAt(before, path), entryAt(after, path))) changed.add(path);
  }

  return changed;
}

/**
 * The base for the next merge: `target`, except a path kept because a page open with unsaved
 * edits also changed remotely. That path keeps its previous base entry so the remote version
 * stays unmerged until the user saves (deleting the entry when the previous base had none).
 */
function baseAfter(target: TreeIndex, previous: TreeIndex, keepPath: string | null): TreeIndex {
  const next: TreeIndex = { ...target };
  if (!keepPath) return next;

  const entry = entryAt(previous, keepPath);
  if (entry) next[keepPath] = entry;
  else delete next[keepPath];

  return next;
}

/** `merged` with a kept local entry (or deletion) at `path`. */
function keepLocalEntry(
  merged: SourceSnapshot,
  local: SourceSnapshot,
  path: string,
): SourceSnapshot {
  const index: TreeIndex = { ...merged.index };
  const files = new Map(merged.files);
  const localEntry = entryAt(local.index, path);
  const localBytes = local.files.get(path);

  if (localEntry && localBytes) {
    index[path] = localEntry;
    files.set(path, localBytes);
  } else {
    delete index[path];
    files.delete(path);
  }

  return { index, files };
}

function isContentPath(path: string): boolean {
  return path.startsWith(CONTENT_PREFIX) && path.endsWith('.md');
}

/** Sorts object keys at every level so a merged manifest hashes the same as a mapped one. */
function sortJsonValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortJsonValue);
  if (value !== null && typeof value === 'object') {
    const source = value as Record<string, unknown>;
    const sorted: Record<string, unknown> = {};
    for (const key of Object.keys(source).sort()) {
      if (source[key] === undefined) continue;
      sorted[key] = sortJsonValue(source[key]);
    }
    return sorted;
  }
  return value;
}

function manifestBytes(manifest: unknown): Uint8Array {
  return encoder.encode(`${JSON.stringify(sortJsonValue(manifest), null, 2)}\n`);
}

function parseJson(bytes: Uint8Array): unknown {
  return JSON.parse(decoder.decode(bytes)) as unknown;
}

/** A short, safe detail for the status store. Service errors carry fixed messages. */
function shortDetail(error: unknown): string {
  if (error instanceof ServiceError) return error.message;
  return 'Sync failed.';
}

/** Splits a merge result into paths to write and paths still in conflict. */
function mergeConflict(path: string, conflicts: MergeConflict[]): void {
  conflicts.push({ path, kind: 'both-changed' });
}

class SyncEngineInstance implements SyncEngine {
  private readonly client: ServiceClient;
  private readonly hooks: EditorHooks;
  private readonly debounceMs: number;
  private readonly backoffStartMs: number;
  private readonly backoffMaxMs: number;

  private readonly generation = new Map<string, number>();
  private readonly debounceTimers = new Map<string, ReturnType<typeof setTimeout>>();
  private readonly backoffTimers = new Map<string, ReturnType<typeof setTimeout>>();
  private readonly backoffAttempts = new Map<string, number>();
  private readonly lastFocusSync = new Map<string, number>();
  private readonly conflictContexts = new Map<string, ConflictContext>();

  private stopSubscriptions: (() => void) | null = null;

  constructor(deps: {
    client: ServiceClient;
    hooks?: EditorHooks;
    debounceMs?: number;
    backoffStartMs?: number;
    backoffMaxMs?: number;
  }) {
    this.client = deps.client;
    this.hooks = deps.hooks ?? {
      getOpenDirtyPath: () => null,
      reloadOpenPath: () => {},
    };
    this.debounceMs = deps.debounceMs ?? DEFAULT_DEBOUNCE_MS;
    this.backoffStartMs = deps.backoffStartMs ?? DEFAULT_BACKOFF_START_MS;
    this.backoffMaxMs = deps.backoffMaxMs ?? DEFAULT_BACKOFF_MAX_MS;
  }

  // --- public surface -------------------------------------------------------------------

  async connect(siteId: string): Promise<void> {
    await withSiteSyncLock(siteId, async () => {
      if (await servicesSyncState.get(siteId)) {
        throw new Error('Site is already connected');
      }

      const { site, snapshot, skipped } = await loadLocalSnapshot(siteId);
      const name = site.manifest.title?.trim() || siteId;
      const remote = await this.client.createSite(name);
      const { revision } = await pushSnapshot(this.client, remote.id, {
        baseRevision: null,
        source: snapshot,
      });

      const state: ServicesSyncState = {
        siteId,
        remoteSiteId: remote.id,
        lastSyncedRevision: revision,
        baseIndex: snapshot.index,
        lastBuiltHash: null,
        pending: false,
        status: 'synced',
        lastError: null,
        lastSyncedAt: Date.now(),
      };

      await servicesSyncState.save(state);
      this.conflictContexts.delete(siteId);
      this.clearBackoff(siteId);
      this.publishStatus(siteId, { status: 'synced', skipped, updateAvailable: [] });
    });
  }

  async openRemote(remoteSiteId: string): Promise<{ siteId: string }> {
    // The local site id lives inside the pulled manifest, so the network read happens before the
    // local lock can be taken on the right site. Nothing is written until the lock is held.
    const remote = await this.client.getSite(remoteSiteId);
    if (remote.currentRevision === null) throw new ServiceError('invalid');

    const pulled = await pullRevision(this.client, remoteSiteId, remote.currentRevision);
    const { site: pulledSite } = sourceTreeToSite(pulled.files);
    const siteId = pulledSite.siteId;

    return withSiteSyncLock(siteId, async () => {
      if (await getManifestById(siteId)) {
        throw new Error(`A local site with id ${siteId} already exists`);
      }

      await applySnapshotToLocal(pulled.files);

      const state: ServicesSyncState = {
        siteId,
        remoteSiteId,
        lastSyncedRevision: remote.currentRevision,
        baseIndex: pulled.index,
        lastBuiltHash: null,
        pending: false,
        status: 'synced',
        lastError: null,
        lastSyncedAt: Date.now(),
      };

      await servicesSyncState.save(state);
      this.conflictContexts.delete(siteId);
      this.publishStatus(siteId, { status: 'synced', updateAvailable: [] });

      return { siteId };
    });
  }

  async disconnect(siteId: string): Promise<void> {
    await withSiteSyncLock(siteId, async () => {
      this.clearTimers(siteId);
      this.conflictContexts.delete(siteId);
      await servicesSyncState.clear(siteId);
      useServicesSyncStore.setState((current) => {
        const statuses = { ...current.statuses };
        delete statuses[siteId];
        return { statuses };
      });
    });
  }

  syncNow(siteId: string): Promise<void> {
    // A user or change-triggered attempt starts the backoff ladder again.
    this.clearBackoff(siteId);
    return this.runLockedCycle(siteId);
  }

  start(): () => void {
    if (this.stopSubscriptions) return this.stopSubscriptions;

    const unsubscribe = onSiteChange((siteId) => {
      void this.onLocalChange(siteId);
    });
    const onFocus = () => {
      void this.resume('focus');
    };
    const onOnline = () => {
      void this.resume('online');
    };

    window.addEventListener('focus', onFocus);
    window.addEventListener('online', onOnline);
    void this.resume('start');

    const stop = () => {
      unsubscribe();
      window.removeEventListener('focus', onFocus);
      window.removeEventListener('online', onOnline);
      this.clearAllTimers();
      this.stopSubscriptions = null;
    };

    this.stopSubscriptions = stop;
    return stop;
  }

  siteOpened(siteId: string): void {
    void this.syncNow(siteId);
  }

  async resolveConflicts(
    siteId: string,
    choices: Record<string, 'keep-local' | 'accept-remote'>,
  ): Promise<void> {
    await withSiteSyncLock(siteId, async () => {
      const context = this.conflictContexts.get(siteId);

      if (!context) {
        // No conflict is held in memory (for example after a reload): rebuild one.
        await this.runCycleLoop(siteId);
        return;
      }

      const state = await servicesSyncState.get(siteId);
      if (!state) {
        this.conflictContexts.delete(siteId);
        return;
      }

      // The user may have kept editing while the dialog was open, so merge the current local
      // snapshot afresh instead of trusting the one captured when the conflict was found. If a
      // save lands while the merge is being built, rebuild from the newer snapshot.
      let fresh: Awaited<ReturnType<typeof loadLocalSnapshot>>;
      let merged: { index: TreeIndex; files: TreeFiles; conflicts: MergeConflict[] };
      let generation = this.generationOf(siteId);

      for (;;) {
        try {
          fresh = await loadLocalSnapshot(siteId);
          merged = await this.mergeSnapshots(state, fresh.snapshot, context.pulled);
        } catch (error) {
          await this.applyFailure(siteId, state, error);
          return;
        }

        if (this.generationOf(siteId) === generation) break;
        generation = this.generationOf(siteId);
      }

      const storedChoices = { ...(context.choices ?? {}), ...choices };
      const conflictPaths = merged.conflicts.map((conflict) => conflict.path);
      const missing = conflictPaths.filter((path) => !storedChoices[path]);

      // Keep the context on the fresh view so a later attempt resolves what the user now has.
      context.site = fresh.site;
      context.local = fresh.snapshot;
      context.partial = { index: merged.index, files: merged.files };
      context.conflicts = conflictPaths;
      context.choices = storedChoices;
      context.generation = generation;
      context.priorSyncedRevision = state.lastSyncedRevision;

      if (missing.length > 0) {
        state.status = 'conflict';
        state.pending = true;
        state.lastError = null;
        await servicesSyncState.save(state);
        this.publishStatus(siteId, {
          status: 'conflict',
          conflicts: conflictPaths,
          updateAvailable: [],
        });
        return;
      }

      const index: TreeIndex = { ...merged.index };
      const files = new Map(merged.files);

      for (const path of conflictPaths) {
        const source = storedChoices[path] === 'keep-local' ? fresh.snapshot : context.pulled;
        const entry = entryAt(source.index, path);
        const bytes = source.files.get(path);

        if (entry && bytes) {
          index[path] = entry;
          files.set(path, bytes);
        } else {
          delete index[path];
          files.delete(path);
        }
      }

      this.conflictContexts.delete(siteId);
      this.publishStatus(siteId, { status: 'syncing', conflicts: [] });

      const resolved: SourceSnapshot = { index, files };
      const result = await this.continueAfterMerge(siteId, state, context, resolved);
      await this.handleCycleResult(siteId, result);
    });
  }

  // --- the cycle ------------------------------------------------------------------------

  private runLockedCycle(siteId: string): Promise<void> {
    return withSiteSyncLock(siteId, async () => {
      try {
        await this.runCycleLoop(siteId);
      } catch (error) {
        await this.failCycle(siteId, error);
      }
    });
  }

  private async runCycleLoop(siteId: string): Promise<void> {
    let staleAttempts = 0;

    for (;;) {
      const result = await this.cycleOnce(siteId);

      if (result === 'stop' || result === 'done') return;

      if (result === 'stale') {
        staleAttempts += 1;
        if (staleAttempts >= MAX_STALE_ATTEMPTS) {
          await this.markError(siteId, new ServiceError('stale'));
          return;
        }
        continue;
      }

      // 'repeat': a change arrived during the cycle. Run again without waiting for the debounce.
    }
  }

  private async cycleOnce(siteId: string): Promise<CycleResult> {
    const state = await servicesSyncState.get(siteId);
    if (!state) {
      this.conflictContexts.delete(siteId);
      return 'stop';
    }

    const generation = this.generationOf(siteId);
    const priorSyncedRevision = state.lastSyncedRevision;
    state.status = 'syncing';
    this.publishStatus(siteId, { status: 'syncing' });

    let local: Awaited<ReturnType<typeof loadLocalSnapshot>>;
    try {
      local = await loadLocalSnapshot(siteId);
    } catch (error) {
      await this.applyFailure(siteId, state, error);
      return 'stop';
    }

    this.publishStatus(siteId, { status: 'syncing', skipped: local.skipped });

    let remote: RemoteSite;
    try {
      remote = await this.client.getSite(state.remoteSiteId);
    } catch (error) {
      await this.applyFailure(siteId, state, error);
      return 'stop';
    }

    const previousBase = state.baseIndex;

    if (remote.currentRevision !== null && remote.currentRevision !== state.lastSyncedRevision) {
      let pulled: SourceSnapshot;
      try {
        pulled = await pullRevision(
          this.client,
          state.remoteSiteId,
          remote.currentRevision,
          local.snapshot,
        );
      } catch (error) {
        await this.applyFailure(siteId, state, error);
        return 'stop';
      }

      let merged: SourceSnapshot;
      let conflicts: MergeConflict[];
      try {
        const result = await this.mergeSnapshots(state, local.snapshot, pulled);
        merged = { index: result.index, files: result.files };
        conflicts = result.conflicts;
      } catch (error) {
        await this.applyFailure(siteId, state, error);
        return 'stop';
      }

      if (conflicts.length > 0) {
        const paths = conflicts.map((conflict) => conflict.path);
        this.conflictContexts.set(siteId, {
          site: local.site,
          local: local.snapshot,
          pulled,
          remote,
          previousBase,
          priorSyncedRevision,
          generation,
          partial: merged,
          conflicts: paths,
        });

        state.status = 'conflict';
        state.pending = true;
        state.lastError = null;
        await servicesSyncState.save(state);
        this.publishStatus(siteId, { status: 'conflict', conflicts: paths, updateAvailable: [] });
        return 'stop';
      }

      this.conflictContexts.delete(siteId);

      return this.continueAfterMerge(
        siteId,
        state,
        {
          site: local.site,
          local: local.snapshot,
          pulled,
          remote,
          previousBase,
          priorSyncedRevision,
          generation,
        },
        merged,
      );
    }

    // Nothing to pull: push local work if the remote does not already hold it. The remote tree
    // at `lastSyncedRevision` is `state.baseIndex`; comparing against it (rather than the merged
    // tree) is what keeps a page deliberately left "unmerged" under the open page rule.
    const remoteIndex = remote.currentRevision === null ? null : state.baseIndex;
    return this.pushAndFinish(
      siteId,
      state,
      {
        site: local.site,
        local: local.snapshot,
        pulled: local.snapshot,
        remote,
        previousBase,
        priorSyncedRevision,
        generation,
      },
      local.snapshot,
      null,
      remoteIndex,
    );
  }

  /**
   * Steps 5 to 7: apply the merged tree (honouring the open page rule), then push if the remote
   * does not already hold the merged index, then settle pending and status.
   */
  private async continueAfterMerge(
    siteId: string,
    state: ServicesSyncState,
    context: MergeContext,
    merged: SourceSnapshot,
  ): Promise<CycleResult> {
    const remoteChanged = changedPaths(context.previousBase, context.pulled.index);
    const dirtyPath = this.hooks.getOpenDirtyPath(siteId);
    const keepPath = dirtyPath && remoteChanged.has(dirtyPath) ? dirtyPath : null;

    const applied = keepPath ? keepLocalEntry(merged, context.local, keepPath) : merged;

    // A change arrived while this merge was built (during the network read or a long merge).
    // Appending it would let `applySnapshotToLocal` overwrite it, so start the cycle again with a
    // fresh local snapshot instead of applying anything.
    if (this.generationOf(siteId) !== context.generation) {
      return 'repeat';
    }

    if (!sameIndex(applied.index, context.local.index)) {
      try {
        await applySnapshotToLocal(applied.files, context.site);
      } catch (error) {
        await this.applyFailure(siteId, state, error);
        return 'stop';
      }
    }

    for (const path of remoteChanged) {
      if (isContentPath(path) && path !== keepPath) {
        this.hooks.reloadOpenPath(siteId, path);
      }
    }

    // A page kept local must keep the *previous* synced revision, so the next cycle re-pulls the
    // remote revision and merges it properly instead of pushing over the other device's edit.
    state.lastSyncedRevision = keepPath
      ? context.priorSyncedRevision
      : context.remote.currentRevision;
    state.baseIndex = baseAfter(context.pulled.index, context.previousBase, keepPath);
    state.lastSyncedAt = Date.now();
    await servicesSyncState.save(state);
    this.publishStatus(siteId, {
      status: 'syncing',
      updateAvailable: keepPath ? [keepPath] : [],
    });

    return this.pushAndFinish(siteId, state, context, merged, keepPath, context.pulled.index);
  }

  private async pushAndFinish(
    siteId: string,
    state: ServicesSyncState,
    context: MergeContext,
    merged: SourceSnapshot,
    keepPath: string | null,
    remoteIndex: TreeIndex | null,
  ): Promise<CycleResult> {
    const needsPush = remoteIndex === null || !sameIndex(merged.index, remoteIndex);

    if (needsPush) {
      let revision: number;
      try {
        const result = await pushSnapshot(this.client, state.remoteSiteId, {
          baseRevision: context.remote.currentRevision,
          source: merged,
        });
        revision = result.revision;
      } catch (error) {
        if (error instanceof ServiceError && error.code === 'stale') return 'stale';
        await this.applyFailure(siteId, state, error);
        return 'stop';
      }

      // Task 7: built tree
      // The kept page stays behind, so `lastSyncedRevision` must not advance to the pushed
      // revision: the next cycle has to re-pull and merge the remote version of that page.
      if (!keepPath) state.lastSyncedRevision = revision;
      state.lastSyncedAt = Date.now();
    }

    // The pushed index is the next merge base (except a page kept local under the open page rule).
    state.baseIndex = baseAfter(merged.index, context.previousBase, keepPath);
    state.lastError = null;
    await servicesSyncState.save(state);

    return this.finishCycle(siteId, state, context.generation, keepPath);
  }

  private async finishCycle(
    siteId: string,
    state: ServicesSyncState,
    generation: number,
    keepPath: string | null,
  ): Promise<CycleResult> {
    this.clearBackoff(siteId);

    if (this.generationOf(siteId) !== generation) {
      state.pending = true;
      await servicesSyncState.save(state);
      this.publishStatus(siteId, { status: 'syncing' });
      return 'repeat';
    }

    state.pending = false;
    state.status = 'synced';
    await servicesSyncState.save(state);

    // A kept page keeps its "update available" until it is no longer dirty. With nothing dirty
    // the banner has nothing to point at; otherwise leave the list as the pull left it.
    const dirtyPath = this.hooks.getOpenDirtyPath(siteId);
    const keepUpdate = keepPath ? [keepPath] : dirtyPath ? null : [];

    this.publishStatus(siteId, {
      status: 'synced',
      conflicts: [],
      detail: undefined,
      ...(keepUpdate ? { updateAvailable: keepUpdate } : {}),
    });

    return 'done';
  }

  // --- merging --------------------------------------------------------------------------

  private async mergeSnapshots(
    state: ServicesSyncState,
    local: SourceSnapshot,
    remote: SourceSnapshot,
  ): Promise<{ index: TreeIndex; files: TreeFiles; conflicts: MergeConflict[] }> {
    const { merged, conflicts, bothChanged } = mergeTreeIndexes(
      state.baseIndex,
      local.index,
      remote.index,
    );
    const conflicted: MergeConflict[] = [...conflicts];
    const baseBytes = new Map<string, Uint8Array>();
    const missingBaseHashes = new Set<string>();

    for (const path of bothChanged) {
      const baseEntry = entryAt(state.baseIndex, path);
      if (!baseEntry) continue;

      if (local.index[path]?.hash === baseEntry.hash) {
        const bytes = local.files.get(path);
        if (bytes) baseBytes.set(path, bytes);
      } else if (remote.index[path]?.hash === baseEntry.hash) {
        const bytes = remote.files.get(path);
        if (bytes) baseBytes.set(path, bytes);
      } else {
        missingBaseHashes.add(baseEntry.hash);
      }
    }

    if (missingBaseHashes.size > 0 && state.lastSyncedRevision !== null) {
      try {
        const downloaded = await this.client.downloadBlobs(
          state.remoteSiteId,
          state.lastSyncedRevision,
          [...missingBaseHashes],
        );

        for (const path of bothChanged) {
          if (baseBytes.has(path)) continue;
          const baseEntry = entryAt(state.baseIndex, path);
          const bytes = baseEntry ? downloaded.get(baseEntry.hash) : undefined;
          if (bytes) baseBytes.set(path, bytes);
        }
      } catch {
        // The base revision is gone or unreadable; those paths become conflicts below.
      }
    }

    const fileData: TreeFiles = new Map();
    const mergedText = new Map<string, Uint8Array>();

    for (const [path, entry] of Object.entries(merged)) {
      const fromLocal = local.index[path]?.hash === entry.hash ? local.files.get(path) : undefined;
      const fromRemote =
        remote.index[path]?.hash === entry.hash ? remote.files.get(path) : undefined;
      const bytes = fromLocal ?? fromRemote;

      if (!bytes) {
        mergeConflict(path, conflicted);
        continue;
      }

      fileData.set(path, bytes);
    }

    for (const path of bothChanged) {
      const baseData = baseBytes.get(path);
      const localData = local.files.get(path);
      const remoteData = remote.files.get(path);

      if (!baseData || !localData || !remoteData) {
        mergeConflict(path, conflicted);
        continue;
      }

      if (path === MANIFEST_PATH) {
        let baseJson: unknown;
        let localJson: unknown;
        let remoteJson: unknown;

        try {
          baseJson = parseJson(baseData);
          localJson = parseJson(localData);
          remoteJson = parseJson(remoteData);
        } catch {
          mergeConflict(path, conflicted);
          continue;
        }

        const result = mergeManifest(baseJson, localJson, remoteJson);
        if (result.conflicts.length > 0) {
          mergeConflict(path, conflicted);
          continue;
        }

        mergedText.set(path, manifestBytes(result.manifest));
        continue;
      }

      if (isContentPath(path)) {
        const result = mergeText(
          decoder.decode(baseData),
          decoder.decode(localData),
          decoder.decode(remoteData),
        );

        if (result.conflict) {
          mergeConflict(path, conflicted);
          continue;
        }

        mergedText.set(path, encoder.encode(result.text));
        continue;
      }

      mergeConflict(path, conflicted);
    }

    for (const conflict of conflicted) fileData.delete(conflict.path);
    for (const [path, bytes] of mergedText) {
      if (!conflicted.some((conflict) => conflict.path === path)) fileData.set(path, bytes);
    }

    const index: TreeIndex = {};
    for (const [path, bytes] of fileData) {
      index[path] = { hash: await sha256Hex(bytes), size: bytes.length };
    }

    return { index, files: fileData, conflicts: conflicted };
  }

  // --- change events, wake-ups and backoff ----------------------------------------------

  private async onLocalChange(siteId: string): Promise<void> {
    const state = await servicesSyncState.get(siteId);
    if (!state) return;

    this.generation.set(siteId, this.generationOf(siteId) + 1);
    state.pending = true;
    await servicesSyncState.save(state);

    const status = useServicesSyncStore.getState().statuses[siteId]?.status ?? state.status;
    if (status !== 'conflict' && status !== 'signed-out' && status !== 'disconnected') {
      this.publishStatus(siteId, { status: 'syncing' });
    }

    this.scheduleDebounce(siteId);
  }

  private async resume(reason: 'start' | 'focus' | 'online'): Promise<void> {
    try {
      const siteIds = await servicesSyncState.listSiteIds();
      const now = Date.now();

      for (const siteId of siteIds) {
        const state = await servicesSyncState.get(siteId);
        if (!state) continue;
        if (state.status === 'signed-out' || state.status === 'disconnected') continue;

        if (reason === 'focus') {
          const lastFocus = this.lastFocusSync.get(siteId) ?? 0;
          if (now - lastFocus < FOCUS_THROTTLE_MS) continue;
          this.lastFocusSync.set(siteId, now);
        }

        void this.syncNow(siteId);
      }
    } catch {
      // Reading the site list must never break app start or a focus event.
    }
  }

  private scheduleDebounce(siteId: string): void {
    const existing = this.debounceTimers.get(siteId);
    if (existing !== undefined) clearTimeout(existing);

    const timer = setTimeout(() => {
      this.debounceTimers.delete(siteId);
      void this.syncNow(siteId);
    }, this.debounceMs);

    this.debounceTimers.set(siteId, timer);
  }

  private scheduleBackoff(siteId: string): void {
    const existing = this.backoffTimers.get(siteId);
    if (existing !== undefined) clearTimeout(existing);

    const attempt = this.backoffAttempts.get(siteId) ?? 0;
    const delay = Math.min(this.backoffStartMs * 2 ** attempt, this.backoffMaxMs);
    this.backoffAttempts.set(siteId, attempt + 1);

    const timer = setTimeout(() => {
      this.backoffTimers.delete(siteId);
      // A retry keeps the ladder so consecutive failures keep doubling.
      void this.runLockedCycle(siteId);
    }, delay);

    this.backoffTimers.set(siteId, timer);
  }

  private clearBackoff(siteId: string): void {
    const timer = this.backoffTimers.get(siteId);
    if (timer !== undefined) {
      clearTimeout(timer);
      this.backoffTimers.delete(siteId);
    }
    this.backoffAttempts.delete(siteId);
  }

  private clearTimers(siteId: string): void {
    const debounce = this.debounceTimers.get(siteId);
    if (debounce !== undefined) {
      clearTimeout(debounce);
      this.debounceTimers.delete(siteId);
    }
    this.clearBackoff(siteId);
  }

  private clearAllTimers(): void {
    for (const timer of this.debounceTimers.values()) clearTimeout(timer);
    this.debounceTimers.clear();
    for (const timer of this.backoffTimers.values()) clearTimeout(timer);
    this.backoffTimers.clear();
    this.backoffAttempts.clear();
  }

  private generationOf(siteId: string): number {
    return this.generation.get(siteId) ?? 0;
  }

  // --- status and failures --------------------------------------------------------------

  private publishStatus(siteId: string, patch: StatusPatch): void {
    useServicesSyncStore.getState().setStatus(siteId, patch);
  }

  private async applyFailure(
    siteId: string,
    state: ServicesSyncState,
    error: unknown,
  ): Promise<void> {
    const code = error instanceof ServiceError ? error.code : null;
    const detail = shortDetail(error);

    if (code === 'unauthorized') {
      state.status = 'signed-out';
      state.lastError = null;
      await servicesSyncState.save(state);
      this.clearBackoff(siteId);
      this.publishStatus(siteId, { status: 'signed-out', detail: undefined });
      return;
    }

    if (code === 'not_found') {
      state.status = 'disconnected';
      state.lastError = null;
      await servicesSyncState.save(state);
      this.clearBackoff(siteId);
      this.publishStatus(siteId, { status: 'disconnected', detail: undefined });
      return;
    }

    if (code === 'offline' || code === 'server') {
      state.status = 'offline';
      state.lastError = detail;
      await servicesSyncState.save(state);
      this.scheduleBackoff(siteId);
      this.publishStatus(siteId, { status: 'offline', detail });
      return;
    }

    state.status = 'error';
    state.lastError = detail;
    await servicesSyncState.save(state);
    this.clearBackoff(siteId);
    this.publishStatus(siteId, { status: 'error', detail });
  }

  private async failCycle(siteId: string, error: unknown): Promise<void> {
    const state = await servicesSyncState.get(siteId);
    if (!state) return;
    await this.applyFailure(siteId, state, error);
  }

  private async markError(siteId: string, error: unknown): Promise<void> {
    const state = await servicesSyncState.get(siteId);
    if (!state) return;
    await this.applyFailure(siteId, state, error);
  }

  /**
   * Handles the outcome of a continue step that was not run through the cycle loop (conflict
   * resolution). `'repeat'` and `'stale'` both need a fresh cycle, exactly as the loop does.
   */
  private async handleCycleResult(siteId: string, result: CycleResult): Promise<void> {
    if (result === 'repeat' || result === 'stale') {
      await this.runCycleLoop(siteId);
    }
  }
}

export function createSyncEngine(deps: {
  client: ServiceClient;
  hooks?: EditorHooks;
  debounceMs?: number;
  backoffStartMs?: number;
  backoffMaxMs?: number;
}): SyncEngine {
  return new SyncEngineInstance(deps);
}
