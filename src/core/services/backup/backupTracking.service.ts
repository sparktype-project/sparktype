// src/core/services/backup/backupTracking.service.ts

import { readMetadata, removeMetadata, writeMetadata } from '@/core/services/storage/siteStorage.service';

/**
 * When each site was last backed up, kept in the `backupState` metadata store (the same pattern
 * as `publishHistory`). The record means "an export finished and was handed to the browser", so
 * callers record it only after success; a failed export leaves the previous timestamp alone.
 */

const BACKUP_STORE = 'backupState';

interface BackupRecord {
  lastBackupAt?: string;
  /** When the app first saw the site with content; the reminder clock for a site never backed up. */
  firstSeenAt?: string;
}

type Listener = (siteId: string) => void;
const listeners = new Set<Listener>();

/** Lets the UI refresh a "Last backed up" line when a backup is recorded elsewhere in the app. */
export function subscribeToBackupChanges(listener: Listener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** ISO timestamp of the site's last successful backup, or `null` if it has never been backed up. */
export async function getLastBackupAt(siteId: string): Promise<string | null> {
  const record = await readMetadata<BackupRecord>(BACKUP_STORE, siteId);
  return typeof record?.lastBackupAt === 'string' ? record.lastBackupAt : null;
}

/** ISO timestamp of when the site was first seen with content, or `null` if not yet. */
export async function getFirstSeenAt(siteId: string): Promise<string | null> {
  const record = await readMetadata<BackupRecord>(BACKUP_STORE, siteId);
  return typeof record?.firstSeenAt === 'string' ? record.firstSeenAt : null;
}

/** Starts the reminder clock for a site, only the first time. Does not notify subscribers. */
export async function recordFirstSeen(siteId: string, at: Date): Promise<void> {
  const record = await readMetadata<BackupRecord>(BACKUP_STORE, siteId);
  if (typeof record?.firstSeenAt === 'string') return;
  await writeMetadata<BackupRecord>(BACKUP_STORE, siteId, { ...record, firstSeenAt: at.toISOString() });
}

export async function recordBackup(siteId: string, at: Date): Promise<void> {
  const record = await readMetadata<BackupRecord>(BACKUP_STORE, siteId);
  await writeMetadata<BackupRecord>(BACKUP_STORE, siteId, { ...record, lastBackupAt: at.toISOString() });
  listeners.forEach((listener) => listener(siteId));
}

export async function clearBackupRecord(siteId: string): Promise<void> {
  await removeMetadata(BACKUP_STORE, siteId);
  listeners.forEach((listener) => listener(siteId));
}
