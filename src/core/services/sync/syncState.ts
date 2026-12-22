/**
 * Per-site state for Sparktype Services sync, and the development token.
 *
 * Both live in the existing metadata store rather than in `LocalSiteData`: sync state is
 * device-local bookkeeping, and the token must never be part of a site payload, a backup or
 * a tree. The token is read by the service client only and must never be logged.
 */

import {
  listMetadataKeys,
  readMetadata,
  removeMetadata,
  writeMetadata,
} from '@/core/services/storage/siteStorage.service';
import type { TreeIndex } from './types';

export type SyncStatus =
  | 'synced'
  | 'syncing'
  | 'offline'
  | 'conflict'
  | 'signed-out'
  | 'disconnected'
  /** The service refused the push until the updated terms are accepted; no automatic retry. */
  | 'blocked'
  | 'error';

export interface ServicesSyncState {
  /** The local site id (`manifest.siteId`), the key this record is stored under. */
  siteId: string;
  /** The id Sparktype Services assigned to the linked remote site. */
  remoteSiteId: string;
  /**
   * The id of the account that linked this site. Absent on records written before owners were
   * stored; the account store stamps it once it can tell the record belongs to the signed-in user.
   */
  ownerId?: string;
  /**
   * The signed-in account's role on the remote site. Optional so records written before roles
   * existed still type-check; a missing role means `owner`, as `syncRole` reads it.
   */
  role?: 'owner' | 'editor';
  /** Revision the local source tree matched at the last successful sync. */
  lastSyncedRevision: number | null;
  /** Source tree at `lastSyncedRevision`, the merge base for the next three-way merge. */
  baseIndex: TreeIndex;
  /** Hash over the sorted built index at the last built push. */
  lastBuiltHash: string | null;
  /**
   * `publicSnapshotHash` at the last built push; `null` means a build has never been recorded.
   * Optional so a record written before this field existed still type-checks; `get` reads a
   * missing value as `null`.
   */
  lastPublicHash?: string | null;
  /** The built index carried in the latest pushed revision, for carrying it forward. */
  lastBuiltIndex?: TreeIndex | null;
  /** True while local changes have not been pushed yet. */
  pending: boolean;
  status: SyncStatus;
  lastError: string | null;
  lastSyncedAt: number | null;
}

/**
 * Whether a sync record belongs to a different signed-in account. Only a known user hides a
 * site: while signed out (`userId` is null) cloud sites stay visible to the owner who is about
 * to sign back in, and a record with no owner is judged by the next refresh's backfill.
 */
export function isForeignOwner(ownerId: string | undefined, userId: string | null): boolean {
  return Boolean(ownerId && userId && ownerId !== userId);
}

/** The role a sync record names; a record written before roles existed is an owner's. */
export function syncRole(record: Pick<ServicesSyncState, 'role'>): 'owner' | 'editor' {
  return record.role === 'editor' ? 'editor' : 'owner';
}

const STATE_STORE = 'servicesSyncState';
const AUTH_STORE = 'servicesSyncAuth';
const TOKEN_KEY = 'token';

/**
 * Bumped whenever a sync record is saved or cleared, and remembered per site. A site list that
 * started at generation G cannot speak for a record saved after G (a shared site accepted or
 * opened while the list request was in flight), so reconciliation skips it.
 */
let recordGeneration = 0;
const recordGenerations = new Map<string, number>();

export function currentSyncRecordGeneration(): number {
  return recordGeneration;
}

/** The generation at which this site's record was last saved, or 0 when not seen this session. */
export function syncRecordGeneration(siteId: string): number {
  return recordGenerations.get(siteId) ?? 0;
}

export const servicesSyncState = {
  async get(siteId: string): Promise<ServicesSyncState | null> {
    const stored = await readMetadata<ServicesSyncState>(STATE_STORE, siteId);
    if (!stored) return null;

    // A record written before the built tree gained these fields has neither; read it as null so
    // the engine treats it as "no built tree has been recorded yet".
    return {
      ...stored,
      lastPublicHash: stored.lastPublicHash ?? null,
      lastBuiltIndex: stored.lastBuiltIndex ?? null,
    };
  },

  /** Every site id with stored sync state, for wake-up passes over connected sites. */
  listSiteIds(): Promise<string[]> {
    return listMetadataKeys(STATE_STORE);
  },

  async save(state: ServicesSyncState): Promise<void> {
    recordGeneration += 1;
    recordGenerations.set(state.siteId, recordGeneration);
    return writeMetadata(STATE_STORE, state.siteId, state);
  },

  async clear(siteId: string): Promise<void> {
    recordGeneration += 1;
    recordGenerations.delete(siteId);
    return removeMetadata(STATE_STORE, siteId);
  },
};

/** Development token for a local service. Never log its value. */
export const syncToken = {
  async get(): Promise<string | null> {
    return readMetadata<string>(AUTH_STORE, TOKEN_KEY);
  },

  async set(token: string): Promise<void> {
    await writeMetadata(AUTH_STORE, TOKEN_KEY, token);
  },

  async clear(): Promise<void> {
    await removeMetadata(AUTH_STORE, TOKEN_KEY);
  },
};

/**
 * Remote sites whose deletion failed after the first upload of a connect failed too.
 *
 * A remote site with no revision is invisible but still counts against the account, so it must
 * be deleted eventually. It lives in its own metadata store (not under a site id in
 * `servicesSyncState`, where `listSiteIds` would read it as a connected site) and holds one list.
 */
const PENDING_DELETES_STORE = 'servicesSyncPendingDeletes';
const PENDING_DELETES_KEY = 'pendingRemoteDeletes';

export const pendingRemoteDeletes = {
  async list(): Promise<string[]> {
    const stored = await readMetadata<string[]>(PENDING_DELETES_STORE, PENDING_DELETES_KEY);
    return Array.isArray(stored) ? stored.filter((id) => typeof id === 'string' && id) : [];
  },

  async save(remoteSiteIds: string[]): Promise<void> {
    const unique = [...new Set(remoteSiteIds.filter((id) => typeof id === 'string' && id))];
    if (unique.length === 0) {
      await removeMetadata(PENDING_DELETES_STORE, PENDING_DELETES_KEY);
      return;
    }
    await writeMetadata(PENDING_DELETES_STORE, PENDING_DELETES_KEY, unique);
  },

  async add(remoteSiteId: string): Promise<void> {
    const current = await pendingRemoteDeletes.list();
    if (current.includes(remoteSiteId)) return;
    await pendingRemoteDeletes.save([...current, remoteSiteId]);
  },

  async remove(remoteSiteId: string): Promise<void> {
    const current = await pendingRemoteDeletes.list();
    if (!current.includes(remoteSiteId)) return;
    await pendingRemoteDeletes.save(current.filter((id) => id !== remoteSiteId));
  },
};
