/**
 * Runs thumbnail captures one at a time, in the background.
 *
 * A request is dropped if the same site is already waiting, and a capture is skipped when the
 * site has not changed since the stored one, unless the request is forced (publishing forces).
 * Nothing here throws: a failed capture leaves the old thumbnail, or none, in place.
 */
import { captureHomePage, computeContentHash } from './captureHomePage';
import { getThumbnail, putThumbnail } from './siteThumbnail.store';

/** The pause before a capture starts, so editing and navigation are not held up. */
const START_DELAY_MS = 500;

interface Job {
  siteId: string;
  force: boolean;
}

let waiting: Job[] = [];
/** Sites cancelled since they were last requested; a capture already running for one is thrown away. */
const cancelled = new Set<string>();
let running = false;
let timer: ReturnType<typeof setTimeout> | null = null;
const listeners = new Set<(siteId: string) => void>();

function schedulePump(): void {
  if (timer !== null || running || waiting.length === 0) return;
  timer = setTimeout(() => {
    timer = null;
    void pump();
  }, START_DELAY_MS);
}

async function runJob({ siteId, force }: Job): Promise<void> {
  // Loaded on demand: the app store's site slice imports this module, so a static import would be circular.
  // Loaded on demand: the app store's site slice imports this module, so a static import would be circular.
  const { useAppStore } = await import('@/core/state/useAppStore');
  const site = useAppStore.getState().getSiteById(siteId);
  if (!site) return;

  if (!force) {
    const [stored, currentHash] = await Promise.all([getThumbnail(siteId), computeContentHash(site)]);
    if (stored && stored.contentHash === currentHash) return;
  }

  const captured = await captureHomePage(site);
  if (!captured) return;
  // The site may have been deleted while it was being captured.
  if (cancelled.has(siteId) || !useAppStore.getState().getSiteById(siteId)) return;

  await putThumbnail(siteId, { blob: captured.blob, capturedAt: Date.now(), contentHash: captured.contentHash });
  listeners.forEach((listener) => listener(siteId));
}

async function pump(): Promise<void> {
  const job = waiting.shift();
  if (!job) return;
  running = true;
  try {
    await runJob(job);
  } catch (error) {
    console.warn('Thumbnail capture failed:', error);
  } finally {
    running = false;
    schedulePump();
  }
}

/** Asks for a capture of a site's home page. Fire and forget. */
export function requestThumbnail(siteId: string, options: { force?: boolean } = {}): void {
  const force = options.force === true;
  cancelled.delete(siteId);
  const queued = waiting.find((job) => job.siteId === siteId);
  if (queued) {
    queued.force = queued.force || force;
  } else {
    waiting.push({ siteId, force });
  }
  schedulePump();
}

/** Drops a waiting capture, for a site that has been deleted. */
export function cancelThumbnail(siteId: string): void {
  cancelled.add(siteId);
  waiting = waiting.filter((job) => job.siteId !== siteId);
}

/** Tells a listener whenever a site gets a new thumbnail. Returns the unsubscribe function. */
export function onThumbnailChange(listener: (siteId: string) => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function resetThumbnailQueueForTests(): void {
  waiting = [];
  cancelled.clear();
  running = false;
  if (timer !== null) clearTimeout(timer);
  timer = null;
  listeners.clear();
}
