// src/features/backup/useBackupReminders.ts

import { useEffect, useMemo, useState } from 'react';
import type { LocalSiteData } from '@/core/types';
import { getFirstSeenAt, getLastBackupAt, recordFirstSeen, subscribeToBackupChanges } from '@/core/services/backup/backupTracking.service';
import { REMINDER_DAYS, isBackupOverdue } from '@/core/services/backup/backupReminders';
import {
  areRemindersActive,
  loadReminderSettings,
  subscribeToReminderSettings,
} from '@/core/services/backup/reminderSettings';
import {
  getStoragePersistenceStatus,
  type StoragePersistenceStatus,
} from '@/core/services/storage/storagePersistence.service';

export interface OverdueSite {
  siteId: string;
  title: string;
  lastBackupAt: string | null;
}

export interface BackupReminderState {
  /** False until backup times and the storage status have loaded, so nothing flashes in early. */
  ready: boolean;
  /** Sites that need a backup, regardless of whether reminders are switched off or snoozed. */
  overdue: OverdueSite[];
  /** Whether reminders may be shown now (not turned off, not snoozed). */
  active: boolean;
  thresholdDays: number;
  storage: StoragePersistenceStatus;
}

/** Works out which sites are overdue for a backup. `now` is injected so tests control the clock. */
export function useBackupReminders(sites: LocalSiteData[], now: () => number = Date.now): BackupReminderState {
  const [lastBackups, setLastBackups] = useState<Record<string, string | null> | null>(null);
  const [firstSeen, setFirstSeen] = useState<Record<string, string | null>>({});
  // A new site is only counted once it has content: the reminder clock starts then.
  const contentKey = sites.filter((site) => site.manifest.structure.length > 0).map((site) => site.siteId).join('\n');
  const [storage, setStorage] = useState<StoragePersistenceStatus | null>(null);
  const [settings, setSettings] = useState(loadReminderSettings);
  const [clock, setClock] = useState(() => now());
  const siteKey = sites.map((site) => site.siteId).join('\n');

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      const ids = siteKey.split('\n').filter(Boolean);
      const withContent = new Set(contentKey.split('\n').filter(Boolean));
      const entries = await Promise.all(
        ids.map(async (siteId) => {
          const last = await getLastBackupAt(siteId).catch(() => null);
          let first = await getFirstSeenAt(siteId).catch(() => null);
          if (!last && !first && withContent.has(siteId)) {
            const startedAt = new Date(now());
            await recordFirstSeen(siteId, startedAt).catch(() => undefined);
            first = startedAt.toISOString();
          }
          return [siteId, last, first] as const;
        }),
      );
      if (!cancelled) {
        setLastBackups(Object.fromEntries(entries.map(([id, last]) => [id, last])));
        setFirstSeen(Object.fromEntries(entries.map(([id, , first]) => [id, first])));
        setClock(now());
      }
    };
    void load();
    const unsubscribe = subscribeToBackupChanges(() => void load());
    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, [siteKey, contentKey, now]);

  useEffect(() => {
    let cancelled = false;
    void getStoragePersistenceStatus().then((status) => !cancelled && setStorage(status));
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => subscribeToReminderSettings(() => setSettings(loadReminderSettings())), []);

  return useMemo(() => {
    const status = storage ?? 'best-effort';
    const overdue =
      lastBackups === null
        ? []
        : sites
            .filter((site) =>
              isBackupOverdue({
                lastBackupAt: lastBackups[site.siteId] ?? null,
                firstSeenAt: firstSeen[site.siteId] ?? null,
                hasContent: site.manifest.structure.length > 0,
                storage: status,
                now: clock,
              }),
            )
            .map((site) => ({
              siteId: site.siteId,
              title: site.manifest.title || 'Untitled site',
              lastBackupAt: lastBackups[site.siteId] ?? null,
            }));
    return {
      ready: lastBackups !== null && storage !== null,
      overdue,
      active: areRemindersActive(settings, clock),
      thresholdDays: REMINDER_DAYS[status],
      storage: status,
    };
  }, [sites, lastBackups, firstSeen, storage, settings, clock]);
}
