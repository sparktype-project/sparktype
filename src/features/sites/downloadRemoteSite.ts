/**
 * Download a cloud site that is not on this device and return its local id. Used when a cloud
 * site has to be exported before it is deleted. A site that is already here counts as downloaded.
 */
import { LocalSiteExistsError } from '@/core/services/sync/syncEngine';
import { useAppStore } from '@/core/state/useAppStore';
import { getSyncEngine } from '@/features/sync/engineInstance';

export async function downloadRemoteSite(remoteSiteId: string): Promise<string> {
  let siteId: string;
  try {
    ({ siteId } = await getSyncEngine().openRemote(remoteSiteId));
  } catch (error) {
    if (!(error instanceof LocalSiteExistsError)) throw error;
    siteId = error.siteId;
  }
  // The sites page reads the stored list, so refresh it for the new local copy.
  await useAppStore.getState().initializeSites();
  return siteId;
}
