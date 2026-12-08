/**
 * The one sync engine the app created at start, for code that only knows a site id.
 *
 * The editor calls `notifySiteOpened` after a site loads; when no engine is registered (web
 * builds without sync configured, tests, the desktop shell) it is a harmless no-op.
 */
import type { SyncEngine } from './syncEngine';

let engine: SyncEngine | null = null;

export function registerSyncEngine(next: SyncEngine | null): void {
  engine = next;
}

export function notifySiteOpened(siteId: string): void {
  if (!engine) return;

  try {
    engine.siteOpened(siteId);
  } catch {
    // Opening a site must never fail because sync's in-process notification threw.
  }
}
