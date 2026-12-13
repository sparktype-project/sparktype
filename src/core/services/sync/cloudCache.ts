/**
 * The local copy of an account's cloud sites.
 *
 * A cloud site is an ordinary local site with a sync record, so it stays on the device after the
 * account signs out. That copy belongs to the account, not the browser: sign-out and a change of
 * account purge it. A site with no sync record is local-only and is never touched here.
 */
import { useAppStore } from '@/core/state/useAppStore';
import {
  isForeignOwner,
  pendingRemoteDeletes,
  servicesSyncState,
  type ServicesSyncState,
} from './syncState';
import { useServicesSyncStore } from './servicesSyncStore';

export interface CloudPurgeFailure {
  siteId: string;
  error: unknown;
}

export interface CloudPurgeResult {
  /** Site ids removed from this device. */
  purged: string[];
  failed: CloudPurgeFailure[];
}

export interface PurgeOptions {
  /** Return true to keep a site (and its record). Without it, every cloud site is purged. */
  keep?: (record: ServicesSyncState) => boolean;
}

/**
 * Delete cloud sites from this device. A site whose deletion fails keeps its sync record so a
 * later pass can retry it; one failure never stops the rest.
 */
export async function purgeCloudSites(options: PurgeOptions = {}): Promise<CloudPurgeResult> {
  const result: CloudPurgeResult = { purged: [], failed: [] };
  const siteIds = await servicesSyncState.listSiteIds();
  let keptAny = false;

  for (const siteId of siteIds) {
    try {
      const record = await servicesSyncState.get(siteId);
      if (!record) continue;

      if (options.keep?.(record)) {
        keptAny = true;
        continue;
      }

      await useAppStore.getState().deleteSiteAndState(siteId);
      await servicesSyncState.clear(siteId);

      if (useAppStore.getState().activeSiteId === siteId) {
        useAppStore.getState().setActiveSiteId(null);
      }

      useServicesSyncStore.setState((current) => {
        const statuses = { ...current.statuses };
        delete statuses[siteId];
        return { statuses };
      });

      result.purged.push(siteId);
    } catch (error) {
      result.failed.push({ siteId, error });
    }
  }

  // Queued remote deletions belong to the account that queued them; with every site purged
  // there is no account left that could run them.
  if (!options.keep && !keptAny && result.failed.length === 0) {
    try {
      await pendingRemoteDeletes.save([]);
    } catch {
      // Stale queue entries are harmless: the service refuses ids that are not the account's.
    }
  }

  return result;
}

/** Whether the site's sync record belongs to a different signed-in account than `userId`. */
export async function isForeignCloudSite(siteId: string, userId: string | null): Promise<boolean> {
  if (!userId) return false;
  const record = await servicesSyncState.get(siteId);
  return isForeignOwner(record?.ownerId, userId);
}
