/**
 * In-process bus for local site writes.
 *
 * `localFileSystem.service.ts` emits after every write that lands in storage, so the sync
 * engine can mark a site pending without every editor action knowing about sync. Emission
 * happens after the write has resolved and after `withSiteOperation` has committed, so a
 * listener sees the stored value and a failed write emits nothing.
 */

export type SiteChangeReason = 'content' | 'manifest' | 'image' | 'data' | 'site';

const listeners = new Set<(siteId: string, reason: SiteChangeReason) => void>();

/**
 * Synchronous count of emitted (non-suppressed) changes per site.
 *
 * Unlike a listener, this counts a write even when nothing subscribed yet, so a sync engine can
 * tell whether anything was written since its last settled cycle without reading local storage.
 */
const changeCounts = new Map<string, number>();

/** How many local change events this site has seen; monotonic within the page. */
export function siteChangeCount(siteId: string): number {
  return changeCounts.get(siteId) ?? 0;
}

/**
 * Depth of nested suppression windows. A counter rather than a boolean so concurrent and
 * nested `withChangeEventsSuppressed` calls cannot re-enable events while another window is
 * still open (the sync engine applies a pulled tree inside one).
 */
let suppressionDepth = 0;

export function emitSiteChange(siteId: string, reason: SiteChangeReason): void {
  if (suppressionDepth > 0) {
    return;
  }

  changeCounts.set(siteId, siteChangeCount(siteId) + 1);

  // Snapshot so a listener that unsubscribes during delivery cannot skip the next one.
  for (const listener of [...listeners]) {
    try {
      listener(siteId, reason);
    } catch (error) {
      // A broken listener must not break other listeners or the write that triggered it.
      console.error('[SiteChangeBus] Site change listener threw:', error);
    }
  }
}

export function onSiteChange(listener: (siteId: string, reason: SiteChangeReason) => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/**
 * Runs `fn` with all local change events dropped.
 *
 * Used when writing a pulled tree locally: those writes are not local edits and must not be
 * pushed back to the service. Events resume even when `fn` throws.
 */
export async function withChangeEventsSuppressed<T>(fn: () => Promise<T>): Promise<T> {
  suppressionDepth += 1;
  try {
    return await fn();
  } finally {
    suppressionDepth -= 1;
  }
}
