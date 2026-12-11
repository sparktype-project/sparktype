import { toast } from 'sonner';
import { servicesSyncState } from '@/core/services/sync/syncState';

export type StoragePersistenceStatus = 'persisted' | 'best-effort';

let request: Promise<StoragePersistenceStatus> | null = null;
/** Set when the browser explicitly declined; a missing API or an error is not a refusal. */
let refusedByBrowser = false;
/** The refusal warning is shown at most once per session. */
let warned = false;
/** While above zero, no refusal warning is shown (a cloud site is being created). */
let suppressDepth = 0;

/** Live status for display; never throws. */
export async function getStoragePersistenceStatus(): Promise<StoragePersistenceStatus> {
  try {
    return (await navigator.storage?.persisted?.()) ? 'persisted' : 'best-effort';
  } catch {
    return 'best-effort';
  }
}

/**
 * Asks the browser once per session to protect site data from eviction.
 * `onRefused` runs only when the browser explicitly declines; a missing API or a thrown
 * error is "best-effort" but is not a refusal, so it raises no warning.
 */
export function requestStoragePersistence(onRefused: () => void): Promise<StoragePersistenceStatus> {
  request ??= (async () => {
    try {
      const storage = navigator.storage;
      if (!storage?.persist) return 'best-effort';
      if (await storage.persisted?.()) return 'persisted';
      if (await storage.persist()) return 'persisted';
      refusedByBrowser = true;
      onRefused();
    } catch {
      // Persistence is an optimisation; a failure must never block a save.
    }
    return 'best-effort';
  })();
  return request;
}

function showPersistenceWarning() {
  warned = true;
  toast.warning('Your browser may clear this site data', {
    description: 'Storage was not marked as persistent, so the browser can delete it when space runs low. Keep a backup.',
    action: {
      label: 'Export a backup',
      onClick: () => {
        window.location.hash = '#/';
      },
    },
  });
}

/** A site that syncs to Sparktype Cloud has a copy off this device, so the warning does not apply. */
async function isSyncedToCloud(siteId: string | undefined): Promise<boolean> {
  if (!siteId) return false;
  try {
    return (await servicesSyncState.get(siteId)) !== null;
  } catch {
    return false;
  }
}

/**
 * Runs `work` without the persistence warning. A new cloud site is saved on this device a moment
 * before it is connected to the cloud, and the warning is about data that only lives here.
 */
export async function withoutPersistenceWarning<T>(work: () => Promise<T>): Promise<T> {
  suppressDepth += 1;
  try {
    return await work();
  } finally {
    suppressDepth -= 1;
  }
}

/**
 * Call after a successful user-initiated save. Fire-and-forget. Warns once per session when the
 * browser refused persistence, unless the saved site is a cloud site (its data is safe off this
 * device) or a cloud site is being created.
 */
export function ensureStoragePersistence(siteId?: string): void {
  void requestStoragePersistence(() => {}).then(async () => {
    if (!refusedByBrowser || warned || suppressDepth > 0) return;
    if (await isSyncedToCloud(siteId)) return;
    if (warned || suppressDepth > 0) return;
    showPersistenceWarning();
  });
}

export function resetStoragePersistenceForTests(): void {
  request = null;
  refusedByBrowser = false;
  warned = false;
  suppressDepth = 0;
}
