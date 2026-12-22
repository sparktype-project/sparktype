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
import { getManifestById, runExclusiveForSite } from '@/core/services/localFileSystem.service';
import { applySnapshotToLocal, loadLocalSnapshot } from './applyTree';
import { buildPublicTree, publicSnapshotHash, treeIndexHash } from './builtTree';
import { onSiteChange, siteChangeCount } from './changeBus';
import { sha256Hex } from './hash';
import { mergeManifest } from './merge/mergeManifest';
import { mergeText } from './merge/mergeText';
import { mergeTreeIndexes } from './merge/mergeTrees';
import { ServiceError } from './serviceClient';
import type { RemoteSite, ServiceClient } from './serviceClient';
import { cloudSiteName, purgeCloudSite, reportSiteRemoved } from './cloudCache';
import { useServicesSyncStore } from './servicesSyncStore';
import { MissingLocalBytesError, pullRevision, pushSnapshot } from './syncOps';
import type { BuiltTreeInput } from './syncOps';
import { servicesSyncState, pendingRemoteDeletes, syncRole } from './syncState';
import type { ServicesSyncState, SyncStatus } from './syncState';
import { onTermsAccepted, reportTermsNotAccepted, reportTermsRefusal } from './termsGate';
import type { SkippedFile } from './treeMapper';
import { sourceTreeToSite, stripDeviceLocalManifestFields } from './treeMapper';
import type { MergeConflict, SourceSnapshot, TreeEntry, TreeFiles, TreeIndex } from './types';

/** Thrown by `openRemote` when this device already holds the site; carries its local id. */
export class LocalSiteExistsError extends Error {
  readonly siteId: string;

  constructor(siteId: string) {
    super(`A local site with id ${siteId} already exists`);
    this.name = 'LocalSiteExistsError';
    this.siteId = siteId;
  }
}

/**
 * Thrown by `openRemote` when the pulled tree's manifest siteId belongs to another local site.
 * Opening the remote would mean either overwriting that site or opening the wrong one.
 */
export class LocalSiteIdConflictError extends Error {
  readonly siteId: string;

  constructor(siteId: string) {
    super("This cloud site's data belongs to a different site on this device, so it can't be opened here.");
    this.name = 'LocalSiteIdConflictError';
    this.siteId = siteId;
  }
}

export interface EditorHooks {
  /** The content path open with unsaved edits, if any. */
  getOpenDirtyPath(siteId: string): string | null;
  /** Called after a pulled tree was applied, for a path the editor may have open. */
  reloadOpenPath(siteId: string, path: string): boolean | void;
  /**
   * Called after a pulled tree was applied: reload the store entry from storage so an editor
   * save made from the in-memory copy cannot write stale data back over the pull.
   */
  refreshSite?(siteId: string): Promise<void> | void;
}

export interface SyncEngine {
  /**
   * Create the remote site (name from the manifest title), push revision 1 and store the state.
   * `slug` is the address the person chose; without it the service picks one from the name.
   * `onProgress` counts the files the initial push had to upload, out of those the service was
   * missing, and reports after each one.
   */
  connect(
    siteId: string,
    options?: {
      slug?: string;
      onProgress?(progress: { done: number; total: number }): void;
    },
  ): Promise<void>;
  /** New device: pull the latest revision, create the local site and store the state. */
  openRemote(
    remoteSiteId: string,
    options?: { onProgress?(progress: { done: number; total: number }): void },
  ): Promise<{ siteId: string }>;
  /** Clear the sync state and status only; the remote site is untouched. */
  disconnect(siteId: string): Promise<void>;
  syncNow(siteId: string): Promise<void>;
  /**
   * Delete the remote sites an earlier connect could not clean up after a failed first upload.
   * Sites that are gone (`not_found`) count as deleted; the rest stay queued for a later try.
   */
  retryPendingRemoteDeletes(): Promise<void>;
  /**
   * Try the sites the terms refusal blocked once more. Called when the current terms are
   * accepted; nothing else retries them, so a refused push never becomes a request loop.
   */
  retryBlockedSites(): Promise<void>;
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
/**
 * Attempts to delete a remote site whose first upload failed. The usual failure is a network
 * loss, which breaks the first attempt too, so a couple of short retries recover most of them.
 */
const CLEANUP_DELETE_ATTEMPTS = 3;
const CLEANUP_RETRY_DELAY_MS = 200;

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

/** A pulled revision, with the built index its manifest carried when it has one. */
type PulledSnapshot = SourceSnapshot & { builtIndex?: TreeIndex };

interface MergeContext {
  /** The local site before the merge, used to keep secrets and device-local manifest fields. */
  site: LocalSiteData;
  local: SourceSnapshot;
  pulled: PulledSnapshot;
  remote: RemoteSite;
  /** `state.baseIndex` before this cycle, the three-way merge base. */
  previousBase: TreeIndex;
  /** `state.lastSyncedRevision` before this cycle. */
  priorSyncedRevision: number | null;
  /** Change-bus generation the merge was built from. */
  generation: number;
  /** Files the source tree could not carry (too large or invalid path). */
  skipped: SkippedFile[];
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

/**
 * The built tree a push will carry, decided before the commit.
 *
 * `changed` means the freshly built index differs from the one already carried in the latest
 * revision, so a source-unchanged cycle must still push to keep the built tree current.
 */
interface BuiltPlan {
  built?: BuiltTreeInput;
  builtIndex: TreeIndex | null;
  builtHash: string | null;
  /** `publicSnapshotHash` to store after the push; the previous value means "leave unchanged". */
  publicHash: string | null;
  detail?: string;
  skipped: SkippedFile[];
  changed: boolean;
}

/** The detail shown when the site could not be rebuilt; kept short and free of file contents. */
function builtFailureDetail(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  return `Built site not updated: ${message.slice(0, 200)}`;
}

function entryAt(index: TreeIndex, path: string): TreeEntry | undefined {
  return Object.prototype.hasOwnProperty.call(index, path) ? index[path] : undefined;
}

function sameEntry(a: TreeEntry | undefined, b: TreeEntry | undefined): boolean {
  if (a === undefined || b === undefined) return a === b;
  return a.hash === b.hash && a.size === b.size;
}

/** Assign without invoking a `__proto__` setter for a path that happens to be named like one. */
function setEntry(index: TreeIndex, path: string, entry: TreeEntry): void {
  Object.defineProperty(index, path, {
    value: entry,
    enumerable: true,
    writable: true,
    configurable: true,
  });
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
 * The base for the next merge: `target`, except paths kept because a page open with unsaved
 * edits also changed remotely (or the editor refused to reload it). Those paths keep their
 * previous base entries so the remote version stays unmerged until the user saves, deleting
 * the entry when the previous base had none.
 */
function baseAfter(target: TreeIndex, previous: TreeIndex, keepPaths: string[]): TreeIndex {
  const next: TreeIndex = { ...target };

  for (const keepPath of keepPaths) {
    const entry = entryAt(previous, keepPath);
    if (entry) setEntry(next, keepPath, entry);
    else delete next[keepPath];
  }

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
    setEntry(index, path, localEntry);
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
      Object.defineProperty(sorted, key, {
        value: sortJsonValue(source[key]),
        enumerable: true,
        writable: true,
        configurable: true,
      });
    }
    return sorted;
  }
  return value;
}

function manifestBytes(manifest: unknown): Uint8Array {
  return encoder.encode(`${JSON.stringify(sortJsonValue(manifest), null, 2)}\n`);
}

/**
 * Prepares a manifest for a three-way merge: uses the linked local site id and removes fields
 * that only ever belong to the device. A manifest from an older revision or another person must
 * not be able to change the site id, leak a publishing target or cause a conflict over one.
 */
function prepareManifestForMerge(value: unknown, siteId: string): unknown {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return value;

  const manifest = value as Record<string, unknown>;
  manifest.siteId = siteId;
  stripDeviceLocalManifestFields(manifest);
  return manifest;
}

/** Parses a manifest that needs no three-way merge and rewrites it for the linked local site. */
function normaliseManifestBytes(bytes: Uint8Array, siteId: string): Uint8Array {
  const manifest = prepareManifestForMerge(parseJson(bytes), siteId);
  if (typeof manifest !== 'object' || manifest === null || Array.isArray(manifest)) {
    throw new Error('Source tree manifest.json is not a JSON object');
  }
  return manifestBytes(manifest);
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
  private readonly cleanupRetryDelayMs: number;
  private readonly cleanupDelay: (ms: number) => Promise<void>;

  private readonly generation = new Map<string, number>();
  /** Change count at which the last cycle settled with nothing pending for the site. */
  private readonly settledChangeCount = new Map<string, number>();
  private readonly debounceTimers = new Map<string, ReturnType<typeof setTimeout>>();
  private readonly backoffTimers = new Map<string, ReturnType<typeof setTimeout>>();
  private readonly backoffAttempts = new Map<string, number>();
  private readonly lastFocusSync = new Map<string, number>();
  private readonly conflictContexts = new Map<string, ConflictContext>();
  /** Choices submitted with no in-memory conflict context, applied by the next cycle that finds one. */
  private readonly pendingChoices = new Map<
    string,
    Record<string, 'keep-local' | 'accept-remote'>
  >();
  /** Editor sites a cycle found removed; purged after the site lock is released. */
  private readonly removedEditorSites = new Set<string>();

  private stopSubscriptions: (() => void) | null = null;
  /** One pending-cleanup pass at a time; app start and a sign-in can both ask for one. */
  private pendingCleanupRun: Promise<void> | null = null;

  constructor(deps: {
    client: ServiceClient;
    hooks?: EditorHooks;
    debounceMs?: number;
    backoffStartMs?: number;
    backoffMaxMs?: number;
    /** Base wait between cleanup delete attempts; tests pass 0 or a fake delay. */
    cleanupRetryDelayMs?: number;
    /** How the cleanup waits; replaceable so a test never really sleeps. */
    cleanupDelay?: (ms: number) => Promise<void>;
  }) {
    this.client = deps.client;
    this.hooks = deps.hooks ?? {
      getOpenDirtyPath: () => null,
      reloadOpenPath: () => {},
    };
    this.debounceMs = deps.debounceMs ?? DEFAULT_DEBOUNCE_MS;
    this.backoffStartMs = deps.backoffStartMs ?? DEFAULT_BACKOFF_START_MS;
    this.backoffMaxMs = deps.backoffMaxMs ?? DEFAULT_BACKOFF_MAX_MS;
    this.cleanupRetryDelayMs = deps.cleanupRetryDelayMs ?? CLEANUP_RETRY_DELAY_MS;
    this.cleanupDelay =
      deps.cleanupDelay ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
  }

  /**
   * The signed-in account's id, to stamp on a new sync record. A failure leaves the record
   * without an owner; the account store backfills it on the next refresh.
   */
  private async currentOwnerId(): Promise<string | undefined> {
    try {
      const { id } = await this.client.me();
      return id || undefined;
    } catch {
      return undefined;
    }
  }

  // --- public surface -------------------------------------------------------------------

  async connect(
    siteId: string,
    options: {
      slug?: string;
      onProgress?(progress: { done: number; total: number }): void;
    } = {},
  ): Promise<void> {
    try {
      await this.connectSite(siteId, options);
    } catch (error) {
      // Moving a site to the cloud is the person's own action, so a terms refusal may open the
      // dialog: unlike a background push, they are waiting on this answer.
      reportTermsRefusal(error);
      throw error;
    }
  }

  private async connectSite(
    siteId: string,
    options: {
      slug?: string;
      onProgress?(progress: { done: number; total: number }): void;
    },
  ): Promise<void> {
    await withSiteSyncLock(siteId, async () => {
      if (await servicesSyncState.get(siteId)) {
        throw new Error('Site is already connected');
      }

      const { site, snapshot, skipped } = await loadLocalSnapshot(siteId);
      const ownerId = await this.currentOwnerId();
      const name = site.manifest.title?.trim() || siteId;
      const remote = await this.client.createSite(name, options.slug);

      let pushed: { revision: number; plan: BuiltPlan; detail?: string };
      try {
        const plan = await this.planBuiltTree(site, snapshot.index, null, null);
        pushed = await this.pushWithBuilt({
          remoteSiteId: remote.id,
          baseRevision: null,
          source: snapshot,
          site,
          plan,
          carryIndex: null,
          priorPublicHash: null,
          onProgress: options.onProgress,
        });
      } catch (error) {
        // The site was created but its first revision never landed. Remove the empty remote site
        // so connecting again starts clean; the original error is what the user sees.
        await this.cleanupRemoteAfterFailedConnect(remote.id);
        throw error;
      }

      const state: ServicesSyncState = {
        siteId,
        remoteSiteId: remote.id,
        ...(ownerId ? { ownerId } : {}),
        role: remote.role,
        lastSyncedRevision: pushed.revision,
        baseIndex: snapshot.index,
        lastBuiltHash: pushed.plan.builtHash,
        lastPublicHash: pushed.plan.publicHash,
        lastBuiltIndex: pushed.plan.builtIndex,
        pending: false,
        status: 'synced',
        lastError: null,
        lastSyncedAt: Date.now(),
      };

      await servicesSyncState.save(state);
      this.conflictContexts.delete(siteId);
      this.clearBackoff(siteId);
      this.settledChangeCount.set(siteId, siteChangeCount(siteId));
      this.publishStatus(siteId, {
        status: 'synced',
        skipped: [...skipped, ...pushed.plan.skipped],
        updateAvailable: [],
        detail: pushed.detail ?? pushed.plan.detail,
      });
    });
  }

  async openRemote(
    remoteSiteId: string,
    options: { onProgress?(progress: { done: number; total: number }): void } = {},
  ): Promise<{ siteId: string }> {
    // A remote already linked here is already on this device, whatever the tree's manifest says.
    const linked = await this.findLinkedSiteId(remoteSiteId);
    if (linked) {
      throw new LocalSiteExistsError(linked);
    }

    // A first open has no linked local site yet, so the network read happens before the local
    // lock can be taken on the right site. Nothing is written until the lock is held.
    const remote = await this.client.getSite(remoteSiteId);
    if (remote.currentRevision === null) throw new ServiceError('invalid');
    const ownerId = await this.currentOwnerId();

    const pulled = await pullRevision(this.client, remoteSiteId, remote.currentRevision, undefined, {
      onProgress: options.onProgress,
    });
    const { site: pulledSite } = sourceTreeToSite(pulled.files);
    const siteId = pulledSite.siteId;

    return withSiteSyncLock(siteId, async () => {
      const linkedNow = await this.findLinkedSiteId(remoteSiteId);
      if (linkedNow) {
        throw new LocalSiteExistsError(linkedNow);
      }

      if (await getManifestById(siteId)) {
        throw new LocalSiteIdConflictError(siteId);
      }

      await applySnapshotToLocal(pulled.files);
      // The store may hold this site already (open from a stale tab). Reload it before anything
      // else reads it, so a later save writes what the pull brought in.
      await this.hooks.refreshSite?.(siteId);

      // Adopt the built tree the pulled revision carries so a later push can carry it forward.
      // The public hash lets the first cycle skip a rebuild the revision already matches.
      let lastPublicHash: string | null = null;
      if (pulled.builtIndex) {
        try {
          lastPublicHash = await publicSnapshotHash(pulledSite, pulled.index);
        } catch {
          // A site that cannot be built (for example a draft homepage) retries on the next cycle.
          lastPublicHash = null;
        }
      }

      const state: ServicesSyncState = {
        siteId,
        remoteSiteId,
        ...(ownerId ? { ownerId } : {}),
        role: remote.role,
        lastSyncedRevision: remote.currentRevision,
        baseIndex: pulled.index,
        lastBuiltHash: pulled.builtIndex ? await treeIndexHash(pulled.builtIndex) : null,
        lastPublicHash,
        lastBuiltIndex: pulled.builtIndex ?? null,
        pending: false,
        status: 'synced',
        lastError: null,
        lastSyncedAt: Date.now(),
      };

      await servicesSyncState.save(state);
      this.conflictContexts.delete(siteId);
      this.settledChangeCount.set(siteId, siteChangeCount(siteId));
      this.publishStatus(siteId, { status: 'synced', updateAvailable: [] });

      return { siteId };
    });
  }

  /** The local site id linked to a remote site on this device, if any. */
  private async findLinkedSiteId(remoteSiteId: string): Promise<string | null> {
    for (const siteId of await servicesSyncState.listSiteIds()) {
      const state = await servicesSyncState.get(siteId);
      if (state?.remoteSiteId === remoteSiteId) {
        return state.siteId || siteId;
      }
    }
    return null;
  }

  async disconnect(siteId: string): Promise<void> {
    await withSiteSyncLock(siteId, async () => {
      this.clearTimers(siteId);
      this.conflictContexts.delete(siteId);
      this.pendingChoices.delete(siteId);
      this.settledChangeCount.delete(siteId);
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

  async retryBlockedSites(): Promise<void> {
    try {
      for (const siteId of await servicesSyncState.listSiteIds()) {
        const state = await servicesSyncState.get(siteId);
        if (!state || state.status !== 'blocked') continue;

        // Clear the block so the one retry is allowed to run; a further refusal blocks it again.
        state.status = 'error';
        state.lastError = null;
        await servicesSyncState.save(state);
        this.publishStatus(siteId, { status: 'syncing', detail: undefined });
        void this.syncNow(siteId);
      }
    } catch {
      // Reading the site list must never break the acceptance that asked for the retry.
    }
  }

  retryPendingRemoteDeletes(): Promise<void> {
    if (this.pendingCleanupRun) return this.pendingCleanupRun;

    const run = this.deletePendingRemotes().finally(() => {
      if (this.pendingCleanupRun === run) this.pendingCleanupRun = null;
    });

    this.pendingCleanupRun = run;
    return run;
  }

  start(): () => void {
    if (this.stopSubscriptions) return this.stopSubscriptions;

    // A connect whose cleanup failed left an invisible remote site behind; app start is the
    // first moment it can be tried again without the person doing anything.
    void this.retryPendingRemoteDeletes();

    const unsubscribe = onSiteChange((siteId) => {
      void this.onLocalChange(siteId);
    });
    const stopTerms = onTermsAccepted(() => {
      void this.retryBlockedSites();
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
      stopTerms();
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
        // No conflict is held in memory (for example after a reload). Remember what the user
        // chose, run a fresh cycle, and let it apply the choices if it finds the same paths.
        this.pendingChoices.set(siteId, choices);

        try {
          await this.runCycleLoop(siteId);
        } finally {
          this.pendingChoices.delete(siteId);
        }
        return;
      }

      await this.resolveConflictContext(siteId, choices);
    });
    await this.finishRemovedEditorSites(siteId);
  }

  private async resolveConflictContext(
    siteId: string,
    choices: Record<string, 'keep-local' | 'accept-remote'>,
  ): Promise<void> {
    const context = this.conflictContexts.get(siteId);
    if (!context) return;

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
    context.skipped = fresh.skipped;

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
        setEntry(index, path, entry);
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
  }

  // --- the cycle ------------------------------------------------------------------------

  private async runLockedCycle(siteId: string): Promise<void> {
    await withSiteSyncLock(siteId, async () => {
      try {
        await this.runCycleLoop(siteId);
      } catch (error) {
        await this.failCycle(siteId, error);
      }
    });
    await this.finishRemovedEditorSites(siteId);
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

    // A blocked site waits for acceptance, not for a timer: no request is sent meanwhile.
    if (state.status === 'blocked') {
      this.publishStatus(siteId, {
        status: 'blocked',
        detail: state.lastError ?? undefined,
      });
      return 'stop';
    }

    const generation = this.generationOf(siteId);
    const priorSyncedRevision = state.lastSyncedRevision;
    state.status = 'syncing';
    this.publishStatus(siteId, { status: 'syncing' });

    // Fetch the remote site before reading (and hashing) every local file: a focus cycle with
    // nothing to do must cost one request, not a full local snapshot.
    let remote: RemoteSite;
    try {
      remote = await this.client.getSite(state.remoteSiteId);
    } catch (error) {
      await this.applyFailure(siteId, state, error);
      return 'stop';
    }

    const updateAvailable = useServicesSyncStore.getState().statuses[siteId]?.updateAvailable ?? [];
    // A change event bumps the change count synchronously, but persisting `pending` is async.
    // An early exit is only safe when nothing has been written since the last settled cycle,
    // which the count tells us without reading the local snapshot.
    const settledCount = this.settledChangeCount.get(siteId) ?? 0;
    const upToDate =
      !state.pending &&
      siteChangeCount(siteId) === settledCount &&
      remote.currentRevision === state.lastSyncedRevision &&
      updateAvailable.length === 0;

    if (upToDate) {
      this.clearBackoff(siteId);
      state.status = 'synced';
      state.pending = false;
      state.lastError = null;
      await servicesSyncState.save(state);
      this.publishStatus(siteId, { status: 'synced', detail: undefined });
      return 'done';
    }

    let local: Awaited<ReturnType<typeof loadLocalSnapshot>>;
    try {
      local = await loadLocalSnapshot(siteId);
    } catch (error) {
      await this.applyFailure(siteId, state, error);
      return 'stop';
    }

    this.publishStatus(siteId, { status: 'syncing', skipped: local.skipped });

    const previousBase = state.baseIndex;

    if (remote.currentRevision !== null && remote.currentRevision !== state.lastSyncedRevision) {
      let pulled: PulledSnapshot;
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
          skipped: local.skipped,
          partial: merged,
          conflicts: paths,
        });

        // A choice submitted while the app had no conflict in memory applies to this fresh
        // conflict as soon as every conflicting path has one.
        const stashed = this.pendingChoices.get(siteId);
        if (stashed && paths.every((path) => stashed[path])) {
          this.pendingChoices.delete(siteId);
          await this.resolveConflictContext(siteId, stashed);
          return 'done';
        }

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
          skipped: local.skipped,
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
        skipped: local.skipped,
      },
      local.snapshot,
      [],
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
    const keepPaths = new Set<string>();

    // A page open with unsaved edits that also changed remotely is never replaced.
    const initiallyDirty = this.hooks.getOpenDirtyPath(siteId);
    if (initiallyDirty && remoteChanged.has(initiallyDirty)) {
      keepPaths.add(initiallyDirty);
    }

    let applied = merged;
    for (const path of keepPaths) {
      applied = keepLocalEntry(applied, context.local, path);
    }

    // A change arrived while this merge was built (during the network read or a long merge).
    // Appending it would let `applySnapshotToLocal` overwrite it, so start the cycle again with a
    // fresh local snapshot instead of applying anything.
    if (this.generationOf(siteId) !== context.generation) {
      return 'repeat';
    }

    if (!sameIndex(applied.index, context.local.index)) {
      const outcome = await this.applyMergedTree(
        siteId,
        state,
        applied.files,
        context.site,
        context.skipped,
        context.generation,
      );
      if (outcome !== 'applied') return outcome;

      // The store copy must follow storage before the editor is asked to reload anything.
      await this.hooks.refreshSite?.(siteId);
    }

    // Re-check dirtiness immediately before each reload: applying an image-heavy site is slow,
    // and text typed while it ran must not be replaced by a reload.
    for (const path of remoteChanged) {
      if (!isContentPath(path) || keepPaths.has(path)) continue;

      if (this.hooks.getOpenDirtyPath(siteId) === path) {
        keepPaths.add(path);
        continue;
      }

      // `false` means the editor refused because the page became dirty meanwhile.
      if (this.hooks.reloadOpenPath(siteId, path) === false) {
        keepPaths.add(path);
      }
    }

    const kept = [...keepPaths];

    // A page kept local must keep the *previous* synced revision, so the next cycle re-pulls the
    // remote revision and merges it properly instead of pushing over the other device's edit.
    state.lastSyncedRevision = kept.length > 0
      ? context.priorSyncedRevision
      : context.remote.currentRevision;
    state.baseIndex = baseAfter(context.pulled.index, context.previousBase, kept);
    // Rule 6: a pulled revision that carries a built tree is the tree to carry forward, so this
    // device does not build again merely because another device built. A rebuild still happens
    // when this device's public content differs.
    if (context.pulled.builtIndex) state.lastBuiltIndex = context.pulled.builtIndex;
    state.lastSyncedAt = Date.now();
    await servicesSyncState.save(state);
    this.publishStatus(siteId, {
      status: 'syncing',
      updateAvailable: kept,
    });

    return this.pushAndFinish(siteId, state, context, merged, kept, context.pulled.index);
  }

  /**
   * Applies a merged tree under the same per-site local write lock every editor write uses.
   *
   * The generation is re-read inside the lock, immediately before anything is written: a save
   * that was already running when the merge was built has by now emitted its change and bumped
   * the generation, so the cycle repeats instead of the apply overwriting that save.
   */
  private async applyMergedTree(
    siteId: string,
    state: ServicesSyncState,
    files: TreeFiles,
    previous: LocalSiteData,
    keep: SkippedFile[],
    generation: number,
  ): Promise<'applied' | 'repeat' | 'stop'> {
    try {
      return await runExclusiveForSite(siteId, async () => {
        if (this.generationOf(siteId) !== generation) return 'repeat';
        await applySnapshotToLocal(files, previous, { keep, alreadyLocked: true });
        return 'applied';
      });
    } catch (error) {
      await this.applyFailure(siteId, state, error);
      return 'stop';
    }
  }

  private async pushAndFinish(
    siteId: string,
    state: ServicesSyncState,
    context: MergeContext,
    merged: SourceSnapshot,
    keepPaths: string[],
    remoteIndex: TreeIndex | null,
  ): Promise<CycleResult> {
    // The builder must see the merged content that is about to be pushed, not the pre-merge site
    // and not a page deliberately kept local under the open page rule.
    let site: LocalSiteData;
    try {
      site = sameIndex(merged.index, context.local.index)
        ? context.site
        : sourceTreeToSite(merged.files, context.site).site;
    } catch (error) {
      await this.applyFailure(siteId, state, error);
      return 'stop';
    }

    const priorBuiltIndex = state.lastBuiltIndex ?? null;
    const priorPublicHash = state.lastPublicHash ?? null;
    const plan = await this.planBuiltTree(site, merged.index, priorBuiltIndex, priorPublicHash);

    const needsSourcePush = remoteIndex === null || !sameIndex(merged.index, remoteIndex);
    // Rule 8: a built tree that changed must be pushed even when the source did not.
    const shouldPush = needsSourcePush || plan.changed;
    let revision: number | null = null;
    let finalPlan = plan;
    let detail = plan.detail;

    if (shouldPush) {
      try {
        const pushed = await this.pushWithBuilt({
          remoteSiteId: state.remoteSiteId,
          baseRevision: context.remote.currentRevision,
          source: merged,
          site,
          plan,
          carryIndex: priorBuiltIndex,
          priorPublicHash,
        });
        revision = pushed.revision;
        finalPlan = pushed.plan;
        detail = pushed.detail ?? detail;
      } catch (error) {
        if (error instanceof ServiceError && error.code === 'stale') return 'stale';
        await this.applyFailure(siteId, state, error);
        return 'stop';
      }
    }

    // The kept page stays behind, so `lastSyncedRevision` must not advance to the pushed
    // revision: the next cycle has to re-pull and merge the remote version of that page.
    if (revision !== null && keepPaths.length === 0) state.lastSyncedRevision = revision;
    if (revision !== null) state.lastSyncedAt = Date.now();

    state.lastBuiltIndex = finalPlan.builtIndex;
    state.lastBuiltHash = finalPlan.builtHash;
    state.lastPublicHash = finalPlan.publicHash;

    // The pushed index is the next merge base (except a page kept local under the open page rule).
    state.baseIndex = baseAfter(merged.index, context.previousBase, keepPaths);
    state.lastError = null;
    await servicesSyncState.save(state);

    return this.finishCycle(siteId, state, context.generation, keepPaths, [
      ...context.skipped,
      ...finalPlan.skipped,
    ], detail);
  }

  /**
   * Decides what built tree the next commit carries (rules 1 to 3).
   *
   * Builds only when the public snapshot hash changed. An identical rebuild is not pushed again,
   * but the previous built index is still carried forward. A failed build never fails the sync:
   * the previous built tree is carried, the public hash is left alone so the next change retries,
   * and a short detail explains it.
   */
  private async planBuiltTree(
    site: LocalSiteData,
    sourceIndex: TreeIndex,
    priorBuiltIndex: TreeIndex | null,
    priorPublicHash: string | null,
  ): Promise<BuiltPlan> {
    const priorHash = priorBuiltIndex ? await treeIndexHash(priorBuiltIndex) : null;

    let publicHash: string | null = null;
    let needsBuild: boolean;
    try {
      publicHash = await publicSnapshotHash(site, sourceIndex);
      needsBuild = priorPublicHash === null || publicHash !== priorPublicHash;
    } catch {
      // The public snapshot itself cannot be derived (a draft homepage, for example). Try the
      // build below so its error becomes the status detail instead of failing the sync.
      needsBuild = true;
    }

    if (!needsBuild) {
      return {
        built: priorBuiltIndex ? { index: priorBuiltIndex } : undefined,
        builtIndex: priorBuiltIndex,
        builtHash: priorHash,
        publicHash: priorPublicHash,
        skipped: [],
        changed: false,
      };
    }

    try {
      const result = await buildPublicTree(site);

      if (priorBuiltIndex !== null && priorHash !== null && result.treeHash === priorHash) {
        return {
          built: { index: priorBuiltIndex },
          builtIndex: priorBuiltIndex,
          builtHash: priorHash,
          publicHash,
          skipped: result.skipped,
          changed: false,
        };
      }

      return {
        built: result.snapshot,
        builtIndex: result.snapshot.index,
        builtHash: result.treeHash,
        publicHash,
        skipped: result.skipped,
        changed: true,
      };
    } catch (error) {
      return {
        built: priorBuiltIndex ? { index: priorBuiltIndex } : undefined,
        builtIndex: priorBuiltIndex,
        builtHash: priorHash,
        publicHash: priorPublicHash,
        detail: builtFailureDetail(error),
        skipped: [],
        changed: false,
      };
    }
  }

  /**
   * Commits one revision with source and built together (rule 5), recovering from the two push
   * failures the built tree can cause:
   * - `too_large`: drop the newly built tree, keep carrying the previous one, and never loop.
   * - `MissingLocalBytesError`: a carried-forward built blob was garbage collected; rebuild once
   *   so the bytes exist again and retry. A second failure reaches the caller.
   */
  private async pushWithBuilt(args: {
    remoteSiteId: string;
    baseRevision: number | null;
    source: SourceSnapshot;
    site: LocalSiteData;
    plan: BuiltPlan;
    carryIndex: TreeIndex | null;
    priorPublicHash: string | null;
    onProgress?(progress: { done: number; total: number }): void;
  }): Promise<{ revision: number; plan: BuiltPlan; detail?: string }> {
    const { remoteSiteId, baseRevision, source, site, plan, onProgress } = args;

    try {
      const result = await pushSnapshot(this.client, remoteSiteId, {
        baseRevision,
        source,
        built: plan.built,
        onProgress,
      });
      return { revision: result.revision, plan };
    } catch (error) {
      const isTooLarge = error instanceof ServiceError && error.code === 'too_large';
      const isMissingBytes = error instanceof MissingLocalBytesError;

      if (isMissingBytes && plan.builtIndex !== null) {
        let rebuilt: Awaited<ReturnType<typeof buildPublicTree>>;

        try {
          rebuilt = await buildPublicTree(site);
        } catch (buildError) {
          // The rebuild cannot produce bytes either. Source is what matters most: push it with
          // no built tree rather than failing the whole sync, and report the build problem.
          const retried = await pushSnapshot(this.client, remoteSiteId, {
            baseRevision,
            source,
            onProgress,
          });

          return {
            revision: retried.revision,
            detail: builtFailureDetail(buildError),
            plan: {
              built: undefined,
              builtIndex: null,
              builtHash: null,
              publicHash: args.priorPublicHash,
              skipped: [],
              changed: false,
            },
          };
        }

        const retried = await pushSnapshot(this.client, remoteSiteId, {
          baseRevision,
          source,
          built: rebuilt.snapshot,
          onProgress,
        });

        return {
          revision: retried.revision,
          plan: {
            built: rebuilt.snapshot,
            builtIndex: rebuilt.snapshot.index,
            builtHash: rebuilt.treeHash,
            publicHash: plan.publicHash,
            skipped: rebuilt.skipped,
            changed: true,
          },
        };
      }

      if (isTooLarge && plan.changed) {
        // Too many files or too large with the new built tree. Retry once with source plus the
        // carried-forward built tree (or none). A source that is itself too large throws here.
        const carried: BuiltTreeInput | undefined = args.carryIndex
          ? { index: args.carryIndex }
          : undefined;
        const retried = await pushSnapshot(this.client, remoteSiteId, {
          baseRevision,
          source,
          built: carried,
          onProgress,
        });

        return {
          revision: retried.revision,
          detail: 'Built site too large to sync',
          plan: {
            built: carried,
            builtIndex: args.carryIndex,
            builtHash: args.carryIndex ? await treeIndexHash(args.carryIndex) : null,
            publicHash: args.priorPublicHash,
            skipped: [],
            changed: false,
          },
        };
      }

      throw error;
    }
  }

  private async finishCycle(
    siteId: string,
    state: ServicesSyncState,
    generation: number,
    keepPaths: string[],
    skipped: SkippedFile[],
    detail: string | undefined,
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
    this.settledChangeCount.set(siteId, siteChangeCount(siteId));

    // A kept page keeps its "update available" until it is no longer dirty. With nothing dirty
    // the banner has nothing to point at; otherwise leave the list as the pull left it.
    const dirtyPath = this.hooks.getOpenDirtyPath(siteId);
    const keepUpdate = keepPaths.length > 0 ? keepPaths : dirtyPath ? null : [];

    this.publishStatus(siteId, {
      status: 'synced',
      conflicts: [],
      detail,
      skipped,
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

      if (path === MANIFEST_PATH) {
        try {
          fileData.set(path, normaliseManifestBytes(bytes, state.siteId));
        } catch {
          mergeConflict(path, conflicted);
        }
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
          baseJson = prepareManifestForMerge(parseJson(baseData), state.siteId);
          localJson = prepareManifestForMerge(parseJson(localData), state.siteId);
          remoteJson = prepareManifestForMerge(parseJson(remoteData), state.siteId);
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
      setEntry(index, path, { hash: await sha256Hex(bytes), size: bytes.length });
    }

    return { index, files: fileData, conflicts: conflicted };
  }

  // --- change events, wake-ups and backoff ----------------------------------------------

  private async onLocalChange(siteId: string): Promise<void> {
    // Bumped synchronously at event time, before any await: a cycle that is between its own
    // generation check and its write must see that a local save exists and step aside.
    this.generation.set(siteId, this.generationOf(siteId) + 1);

    const state = await servicesSyncState.get(siteId);
    if (!state) return;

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
        // A disconnected remote site stays untouched. A signed-out one is retried: the user may
        // have signed in again, so one cycle (which ends signed-out again while the session is
        // still bad) is cheaper than never resuming until the app restarts.
        if (state.status === 'disconnected') continue;
        // A terms block is not retried by focus, online or app start: the service would refuse
        // again until the person accepts, and accepting retries it exactly once.
        if (state.status === 'blocked') continue;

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

  // --- remote cleanup ----------------------------------------------------------------

  /**
   * Removes the remote site a failed connect created. Retries cover the common case (the first
   * upload fell over because the network did); a site that still will not delete is queued in
   * the metadata store and retried on app start and after signing in.
   */
  private async cleanupRemoteAfterFailedConnect(remoteSiteId: string): Promise<void> {
    if (await this.deleteRemoteSite(remoteSiteId)) return;

    try {
      await pendingRemoteDeletes.add(remoteSiteId);
    } catch {
      // Storage being unavailable is no worse than the orphan it would have recorded.
    }
  }

  private async deletePendingRemotes(): Promise<void> {
    let remoteSiteIds: string[];
    try {
      remoteSiteIds = await pendingRemoteDeletes.list();
    } catch {
      return;
    }

    for (const remoteSiteId of remoteSiteIds) {
      if (!(await this.deleteRemoteSite(remoteSiteId))) continue;

      try {
        await pendingRemoteDeletes.remove(remoteSiteId);
      } catch {
        // The delete worked; a stale entry only costs one `not_found` on the next pass.
      }
    }
  }

  /**
   * Deletes one remote site, trying a few times with a short backoff. True when the site is
   * gone: deleted now, or answered `not_found` because an earlier attempt already got through.
   */
  private async deleteRemoteSite(remoteSiteId: string): Promise<boolean> {
    for (let attempt = 0; attempt < CLEANUP_DELETE_ATTEMPTS; attempt += 1) {
      try {
        await this.client.deleteSite(remoteSiteId);
        return true;
      } catch (error) {
        if (error instanceof ServiceError && error.code === 'not_found') return true;
        if (attempt === CLEANUP_DELETE_ATTEMPTS - 1) return false;

        const delay = this.cleanupRetryDelayMs * 2 ** attempt;
        if (delay > 0) await this.cleanupDelay(delay);
      }
    }

    return false;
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
      if (syncRole(state) === 'editor') {
        // The person no longer edits this site: remove the local copy, unsynced changes included,
        // once the cycle releases the site lock (deleting clears git sync state under that lock).
        this.removedEditorSites.add(siteId);
        this.clearBackoff(siteId);
        return;
      }

      state.status = 'disconnected';
      state.lastError = null;
      await servicesSyncState.save(state);
      this.clearBackoff(siteId);
      this.publishStatus(siteId, { status: 'disconnected', detail: undefined });
      return;
    }

    if (code === 'terms_not_accepted') {
      // Not an error: the service will keep refusing this sync until the person accepts the
      // updated terms. Keep the work pending so it is still counted as unpublished, schedule
      // nothing, and tell the account store without asking for the dialog.
      state.status = 'blocked';
      state.lastError = detail;
      await servicesSyncState.save(state);
      this.clearBackoff(siteId);
      this.publishStatus(siteId, { status: 'blocked', detail });
      reportTermsNotAccepted('background');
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

  /** Remove the local copy of a site whose editor access is gone and tell the person its name. */
  private async finishRemovedEditorSites(siteId: string): Promise<void> {
    if (!this.removedEditorSites.delete(siteId)) return;
    try {
      await this.removeEditorSite(siteId);
    } catch (error) {
      const state = await servicesSyncState.get(siteId);
      if (!state) return;
      state.status = 'error';
      state.lastError = shortDetail(error);
      await servicesSyncState.save(state);
      this.publishStatus(siteId, { status: 'error', detail: state.lastError });
    }
  }

  private async removeEditorSite(siteId: string): Promise<void> {
    const name = await cloudSiteName(siteId);
    this.clearTimers(siteId);
    this.conflictContexts.delete(siteId);
    this.pendingChoices.delete(siteId);
    this.settledChangeCount.delete(siteId);
    await purgeCloudSite(siteId);
    reportSiteRemoved(name);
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
  cleanupRetryDelayMs?: number;
  cleanupDelay?: (ms: number) => Promise<void>;
}): SyncEngine {
  return new SyncEngineInstance(deps);
}
