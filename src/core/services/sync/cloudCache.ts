/**
 * The local copy of an account's cloud sites.
 *
 * A cloud site is an ordinary local site with a sync record, so it stays on the device after the
 * account signs out. That copy belongs to the account, not the browser: sign-out and a change of
 * account purge it. A site with no sync record is local-only and is never touched here.
 */
import { toast } from 'sonner';
import { useAppStore } from '@/core/state/useAppStore';
import { getManifestById } from '@/core/services/localFileSystem.service';
import {
  isForeignOwner,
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

/** The local display name for a cloud site, falling back to its id when storage has none. */
export async function cloudSiteName(siteId: string): Promise<string> {
  const live = useAppStore.getState().getSiteById(siteId)?.manifest.title?.trim();
  if (live) return live;
  try {
    const title = (await getManifestById(siteId))?.title?.trim();
    if (title) return title;
  } catch {
    // Fall through to the id.
  }
  return siteId;
}

export function removedSiteMessage(name: string): string {
  return `You no longer have access to "${name}". Its copy on this device was removed.`;
}

/** Tell the person a site they edited was removed from this device. */
export function reportSiteRemoved(name: string): void {
  toast.error(removedSiteMessage(name));
}

/** Remove one cloud site's local copy, sync record and live status. */
export async function purgeCloudSite(siteId: string): Promise<void> {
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
}

/**
 * Delete cloud sites from this device. A site whose deletion fails keeps its sync record so a
 * later pass can retry it; one failure never stops the rest.
 */
export async function purgeCloudSites(options: PurgeOptions = {}): Promise<CloudPurgeResult> {
  const result: CloudPurgeResult = { purged: [], failed: [] };
  const siteIds = await servicesSyncState.listSiteIds();

  for (const siteId of siteIds) {
    try {
      const record = await servicesSyncState.get(siteId);
      if (!record) continue;

      if (options.keep?.(record)) {
        continue;
      }

      await purgeCloudSite(siteId);
      result.purged.push(siteId);
    } catch (error) {
      result.failed.push({ siteId, error });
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
