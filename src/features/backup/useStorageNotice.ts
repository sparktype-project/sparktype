// src/features/backup/useStorageNotice.ts

import { useEffect, useState } from 'react';
import {
  areRemindersActive,
  loadReminderSettings,
  subscribeToReminderSettings,
} from '@/core/services/backup/reminderSettings';
import {
  subscribeToPersistenceRefusal,
  wasPersistenceRefused,
} from '@/core/services/storage/storagePersistence.service';

/**
 * Whether to remind the person to back up: the browser has declined to protect this site data,
 * and backup reminders are not turned off or snoozed. A quiet replacement for a warning toast.
 */
export function useStorageNotice(now: () => number = Date.now): boolean {
  const [refused, setRefused] = useState(wasPersistenceRefused);
  const [settings, setSettings] = useState(loadReminderSettings);

  useEffect(() => subscribeToPersistenceRefusal(() => setRefused(wasPersistenceRefused())), []);
  useEffect(() => subscribeToReminderSettings(() => setSettings(loadReminderSettings())), []);

  return refused && areRemindersActive(settings, now());
}
