/**
 * Assembles the inputs for `buildSiteRows` from the app's stores.
 *
 * The pure row model lives in `siteRows.ts`. This hook is the only place that knows where the
 * four inputs come from: local sites from the app store, sync state from storage merged with the
 * live status store, cloud sites and billing from the account store, and a clock that ticks every
 * 30 seconds so a "Publishing" row becomes "Live" on its own.
 */
import { useEffect, useState } from 'react';
import { useAppStore } from '@/core/state/useAppStore';
import {
  billingBanner,
  useAccountStore,
  type AccountStatus,
  type BillingBanner,
  type RemoteStatus,
} from '@/core/services/sync/accountStore';
import { useServicesSyncStore } from '@/core/services/sync/servicesSyncStore';
import { servicesSyncState, type ServicesSyncState } from '@/core/services/sync/syncState';
import {
  buildSiteRows,
  countCloudSites,
  type LocalSiteSummary,
  type SiteRow,
  type SiteSyncState,
} from './siteRows';

export const SITE_ROWS_CLOCK_MS = 30_000;

export interface SiteRowCounts {
  total: number;
  cloud: number;
  local: number;
}

export interface UseSiteRowsResult {
  rows: SiteRow[];
  counts: SiteRowCounts;
  accountStatus: AccountStatus;
  remoteStatus: RemoteStatus;
  billing: BillingBanner;
}

/** Pages in the site's structure (nested ones too) plus items in its collections. */
function countPages(nodes: ReadonlyArray<{ children?: unknown[] }> | undefined): number {
  return (nodes ?? []).reduce(
    (total, node) => total + 1 + countPages(node.children as Array<{ children?: unknown[] }> | undefined),
    0,
  );
}

function localSiteSummaries(sites: ReturnType<typeof useAppStore.getState>['sites']): LocalSiteSummary[] {
  return sites
    .filter((site) => Boolean(site?.manifest))
    .map((site) => ({
      id: site.manifest.siteId,
      name: site.manifest.title || 'Untitled site',
      pageCount: countPages(site.manifest.structure) + (site.manifest.collectionItems?.length ?? 0),
    }));
}

function mergeSyncStates(
  persisted: Record<string, ServicesSyncState>,
  live: Record<string, { status: SiteSyncState['status'] } | undefined>,
): Record<string, SiteSyncState> {
  const merged: Record<string, SiteSyncState> = {};

  for (const [siteId, entry] of Object.entries(persisted)) {
    merged[siteId] = {
      remoteSiteId: entry.remoteSiteId,
      ...(entry.ownerId ? { ownerId: entry.ownerId } : {}),
      ...(entry.role ? { role: entry.role } : {}),
      // The store is the freshest signal; storage is only the fallback after a reload.
      status: live[siteId]?.status ?? entry.status,
      ...(entry.lastSyncedAt !== null ? { lastSyncedAt: entry.lastSyncedAt } : {}),
      ...(entry.lastError ? { lastError: entry.lastError } : {}),
    };
  }

  return merged;
}

export function useSiteRows(): UseSiteRowsResult {
  const sites = useAppStore((state) => state.sites);
  const accountStatus = useAccountStore((state) => state.status);
  const billingSummary = useAccountStore((state) => state.billing);
  const remoteSites = useAccountStore((state) => state.remoteSites);
  const userId = useAccountStore((state) => state.userId);
  const remoteStatus = useAccountStore((state) => state.remoteStatus);
  const liveStatuses = useServicesSyncStore((state) => state.statuses);

  const [persistedSync, setPersistedSync] = useState<Record<string, ServicesSyncState>>({});
  const [now, setNow] = useState(() => new Date());

  // Reload the persisted entries whenever a live status changes: the engine writes both, and the
  // remote id or error may be new after a sync cycle.
  useEffect(() => {
    let cancelled = false;

    const load = async () => {
      try {
        const siteIds = await servicesSyncState.listSiteIds();
        const entries = await Promise.all(
          siteIds.map(async (siteId) => [siteId, await servicesSyncState.get(siteId)] as const),
        );
        if (cancelled) return;

        const next: Record<string, ServicesSyncState> = {};
        for (const [siteId, entry] of entries) {
          if (entry) next[siteId] = entry;
        }
        setPersistedSync(next);
      } catch {
        // Storage can be unavailable or blocked; rows fall back to local-only.
      }
    };

    void load();

    return () => {
      cancelled = true;
    };
  }, [liveStatuses]);

  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), SITE_ROWS_CLOCK_MS);
    return () => clearInterval(timer);
  }, []);

  const account = { status: accountStatus, billing: billingSummary, remoteSites };
  const billing = billingBanner(account);
  const rows = buildSiteRows({
    localSites: localSiteSummaries(sites),
    syncStates: mergeSyncStates(persistedSync, liveStatuses),
    remoteSites,
    account: { status: accountStatus, billingBanner: billing },
    userId,
    now,
  });
  const cloud = countCloudSites(rows);

  return {
    rows,
    counts: { total: rows.length, cloud, local: rows.length - cloud },
    accountStatus,
    remoteStatus,
    billing,
  };
}
