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
  | 'error';

export interface ServicesSyncState {
  /** The local site id (`manifest.siteId`), the key this record is stored under. */
  siteId: string;
  /** The id Sparktype Services assigned to the linked remote site. */
  remoteSiteId: string;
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

const STATE_STORE = 'servicesSyncState';
const AUTH_STORE = 'servicesSyncAuth';
const TOKEN_KEY = 'token';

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

  save(state: ServicesSyncState): Promise<void> {
    return writeMetadata(STATE_STORE, state.siteId, state);
  },

  clear(siteId: string): Promise<void> {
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
