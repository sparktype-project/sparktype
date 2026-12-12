/**
 * A tiny registry between the sync engine and the editor that owns the open page.
 *
 * The engine lives outside React, so it asks "is the open page dirty?" and "reload this page"
 * through whatever the editor registered on mount. With no editor mounted both are no-ops,
 * and a throwing editor can never break a sync cycle.
 */
import type { EditorHooks } from '@/core/services/sync/syncEngine';

export interface EditorBridge {
  /** The content path open with unsaved edits, if any. */
  getOpenDirtyPath(siteId: string): string | null;
  /**
   * Re-read a page from storage into the open editor, if it is the one on screen.
   * Returns `false` when the editor refused because the page is dirty; nothing is replaced then.
   */
  reloadOpenPath(siteId: string, path: string): boolean | void;
}

let registered: EditorBridge | null = null;

export function registerEditorBridge(bridge: EditorBridge | null): void {
  registered = bridge;
}

export function getOpenDirtyPath(siteId: string): string | null {
  if (!registered) return null;

  try {
    return registered.getOpenDirtyPath(siteId);
  } catch {
    return null;
  }
}

export function reloadOpenPath(siteId: string, path: string): boolean | void {
  if (!registered) return;

  try {
    return registered.reloadOpenPath(siteId, path);
  } catch {
    // A reload is a courtesy to the editor; a failure must not stop the sync cycle.
    return undefined;
  }
}

/** The hooks `createSyncEngine` receives. */
export const editorSyncHooks: EditorHooks = {
  getOpenDirtyPath,
  reloadOpenPath,
};
