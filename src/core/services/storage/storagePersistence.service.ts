export type StoragePersistenceStatus = 'persisted' | 'best-effort';

let request: Promise<StoragePersistenceStatus> | null = null;

const REFUSED_KEY = 'sparktype:storage-persistence-refused';

/**
 * Whether this browser has explicitly declined to protect site data from eviction. Remembered
 * across reloads so the backup notice can show without asking the browser again (asking can
 * raise a permission prompt in some browsers).
 */
export function wasPersistenceRefused(): boolean {
  try {
    return localStorage.getItem(REFUSED_KEY) === '1';
  } catch {
    return false;
  }
}

const refusalListeners = new Set<() => void>();

/** Calls `listener` whenever the remembered refusal changes. Returns the unsubscribe. */
export function subscribeToPersistenceRefusal(listener: () => void): () => void {
  refusalListeners.add(listener);
  return () => refusalListeners.delete(listener);
}

function rememberRefusal(refused: boolean): void {
  try {
    if (refused) localStorage.setItem(REFUSED_KEY, '1');
    else localStorage.removeItem(REFUSED_KEY);
  } catch {
    // The notice is a convenience; without storage it simply appears after the next refusal.
  }
  refusalListeners.forEach((listener) => listener());
}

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
      if (await storage.persisted?.()) {
        rememberRefusal(false);
        return 'persisted';
      }
      if (await storage.persist()) {
        rememberRefusal(false);
        return 'persisted';
      }
      rememberRefusal(true);
      onRefused();
    } catch {
      // Persistence is an optimisation; a failure must never block a save.
    }
    return 'best-effort';
  })();
  return request;
}

/** Call after a successful user-initiated save. Fire-and-forget. */
export function ensureStoragePersistence(): void {
  void requestStoragePersistence(() => {});
}

export function resetStoragePersistenceForTests(): void {
  request = null;
}
