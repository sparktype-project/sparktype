/**
 * UI-facing sync status per site, kept out of `useAppStore` so the editor does not re-render
 * on every status change. The sync engine writes; the settings page and header indicator read.
 */

import { create } from 'zustand';
import type { SyncStatus } from './syncState';
import type { SkippedFile } from './treeMapper';

interface ServicesSyncStatusEntry {
  status: SyncStatus;
  detail?: string;
  conflicts?: string[];
  updateAvailable?: string[];
  /** Files the last push could not carry (too large or invalid path); they never block a push. */
  skipped?: SkippedFile[];
}

interface ServicesSyncStore {
  statuses: Record<string, ServicesSyncStatusEntry>;
  setStatus(siteId: string, patch: Partial<ServicesSyncStatusEntry>): void;
}

export const useServicesSyncStore = create<ServicesSyncStore>()((set) => ({
  statuses: {},
  setStatus: (siteId, patch) =>
    set((state) => ({
      statuses: {
        ...state.statuses,
        [siteId]: { ...(state.statuses[siteId] ?? { status: 'synced' }), ...patch },
      },
    })),
}));
