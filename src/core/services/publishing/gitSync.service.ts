// src/core/services/gitSync.service.ts
import { listMetadataValues, readMetadata, removeMetadata, writeMetadata } from '@/core/services/storage/siteStorage.service';
import { withSiteSyncLock } from '@/core/services/sync/syncEngine';

export interface GitSyncState {
  siteId: string;
  lastKnownCommitSHA: string;
  lastSyncTimestamp: number;
  syncStatus: 'synced' | 'ahead' | 'behind' | 'diverged' | 'conflict';
  conflictedFiles?: string[];
  branch: string;
}

export interface SimpleConflict {
  filePath: string;
  fileName: string;
  conflictType: 'content' | 'frontmatter' | 'both';
  localModified: number; // timestamp
  remoteModified: number; // timestamp
  remoteAuthor?: string;
}

export type ConflictResolution = 'keep-local' | 'accept-remote';

export interface ConflictChoice {
  filePath: string;
  resolution: ConflictResolution;
}

/**
 * Service for managing Git sync state and operations
 */
export class GitSyncService {
  
  /**
   * Get the current sync state for a site
   */
  async getSyncState(siteId: string): Promise<GitSyncState | null> {
    return await readMetadata<GitSyncState>('gitSyncState', siteId);
  }

  /**
   * Update the sync state for a site
   */
  updateSyncState(siteId: string, updates: Partial<GitSyncState>): Promise<void> {
    return withSiteSyncLock(siteId, () => this.applySyncState(siteId, updates));
  }

  private async applySyncState(siteId: string, updates: Partial<GitSyncState>): Promise<void> {
    const existing = await this.getSyncState(siteId) || {
      siteId,
      lastKnownCommitSHA: '',
      lastSyncTimestamp: 0,
      syncStatus: 'synced' as const,
      branch: 'main'
    };

    const updated = { ...existing, ...updates, lastSyncTimestamp: Date.now() };
    await writeMetadata('gitSyncState', siteId, updated);
    console.log(`[GitSyncService] Updated sync state for ${siteId}:`, updated);
  }

  /**
   * Initialize sync state for a new repository
   */
  initializeSyncState(siteId: string, commitSHA: string, branch: string = 'main'): Promise<void> {
    return withSiteSyncLock(siteId, () =>
      this.applySyncState(siteId, {
        siteId,
        lastKnownCommitSHA: commitSHA,
        syncStatus: 'synced',
        branch,
        conflictedFiles: []
      })
    );
  }

  /**
   * Check if local site has unsaved changes
   */
  async hasLocalChanges(siteId: string): Promise<boolean> {
    void siteId;
    // For now, we'll assume if the user is in the editor, there might be changes
    // In a more sophisticated implementation, we'd track dirty state
    return false; // Simplified for now
  }

  /**
   * Clear sync state (useful for cleanup)
   */
  clearSyncState(siteId: string): Promise<void> {
    return withSiteSyncLock(siteId, async () => {
      await removeMetadata('gitSyncState', siteId);
      console.log(`[GitSyncService] Cleared sync state for ${siteId}`);
    });
  }

  /**
   * Get all sites with sync state (useful for background sync)
   */
  async getAllSyncStates(): Promise<GitSyncState[]> {
    return listMetadataValues<GitSyncState>('gitSyncState');
  }
}

// Export singleton instance
export const gitSyncService = new GitSyncService();
