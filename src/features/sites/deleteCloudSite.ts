/**
 * Delete a cloud site everywhere: the Sparktype Cloud copy first, then the copy on this device.
 *
 * The cloud copy goes first so a refusal from the service leaves the whole site untouched. A cloud
 * copy that is already gone (`not_found`) counts as deleted, the same rule the sync engine uses
 * for its own cleanup. If the device copy then fails to delete, the cloud copy is already gone,
 * so that failure is its own error and the caller can say exactly what remains.
 */
import { ServiceError } from '@/core/services/sync/serviceClient';
import { useAppStore } from '@/core/state/useAppStore';
import { getServiceClient, getSyncEngine } from '@/features/sync/engineInstance';

export class DeviceCopyNotDeletedError extends Error {
  constructor(cause: unknown) {
    super('The cloud copy was deleted but the copy on this device could not be.', { cause });
    this.name = 'DeviceCopyNotDeletedError';
  }
}

export async function deleteCloudSite({
  remoteSiteId,
  localSiteId,
}: {
  remoteSiteId: string;
  localSiteId?: string;
}): Promise<void> {
  try {
    await getServiceClient().deleteSite(remoteSiteId);
  } catch (error) {
    if (!(error instanceof ServiceError && error.code === 'not_found')) throw error;
  }

  if (!localSiteId) return;

  try {
    await getSyncEngine().disconnect(localSiteId);
    await useAppStore.getState().deleteSiteAndState(localSiteId);
  } catch (error) {
    throw new DeviceCopyNotDeletedError(error);
  }
}
