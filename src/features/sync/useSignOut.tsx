/**
 * Sign out of Sparktype Cloud. When the account store refuses because cloud sites have changes
 * that have not synced, this opens `SignOutDialog` and handles its three choices: sync then sign
 * out, discard and sign out, or cancel.
 */
import { useCallback, useState, type ReactNode } from 'react';
import { toast } from 'sonner';
import { useAccountStore, type UnsyncedSite } from '@/core/services/sync/accountStore';
import { useServicesSyncStore } from '@/core/services/sync/servicesSyncStore';
import { servicesSyncState } from '@/core/services/sync/syncState';
import { getSyncEngine } from './engineInstance';
import { SignOutDialog } from './SignOutDialog';

export const SIGNED_OUT_MESSAGE = 'Signed out. Your cloud sites were removed from this device.';
export const SIGN_OUT_FAILED_MESSAGE =
  "We couldn't sign you out. Check your connection and try again.";
const PURGE_FAILED_MESSAGE =
  "Signed out, but some cloud sites couldn't be removed from this device.";

/** Why a site did not sync, in a few words. */
export async function syncFailureReason(siteId: string): Promise<string> {
  const entry = useServicesSyncStore.getState().statuses[siteId];
  if (entry?.status === 'conflict') return 'Has a conflict to resolve';
  if (entry?.status === 'offline') return "Couldn't reach Sparktype";
  if (entry?.detail) return entry.detail;

  try {
    const record = await servicesSyncState.get(siteId);
    if (record?.lastError) return record.lastError;
  } catch {
    // Fall through to the generic reason.
  }
  return 'Sync failed';
}

/** Sign out, opening the unsynced-changes dialog when the store asks for a decision. */
export function useSignOut(): { signOut(): Promise<void>; signOutDialog: ReactNode } {
  const storeSignOut = useAccountStore((state) => state.signOut);
  const [sites, setSites] = useState<UnsyncedSite[] | null>(null);
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const [syncing, setSyncing] = useState(false);

  const attempt = useCallback(
    async (discardUnsynced: boolean): Promise<boolean> => {
      try {
        const result = await storeSignOut(discardUnsynced ? { discardUnsynced: true } : undefined);
        if (!result.ok) {
          setSites(result.sites);
          return false;
        }
        setSites(null);
        setReasons({});
        if (result.purgeFailed.length > 0) toast.warning(PURGE_FAILED_MESSAGE);
        else toast.success(SIGNED_OUT_MESSAGE);
        return true;
      } catch {
        // The account store keeps the signed-in state when the service did not confirm.
        toast.error(SIGN_OUT_FAILED_MESSAGE);
        return false;
      }
    },
    [storeSignOut],
  );

  const signOut = useCallback(async () => {
    setReasons({});
    await attempt(false);
  }, [attempt]);

  const syncThenSignOut = useCallback(async () => {
    if (!sites) return;
    setSyncing(true);

    try {
      const engine = getSyncEngine();
      for (const site of sites) {
        try {
          await engine.syncNow(site.siteId);
        } catch {
          // The failure shows as the site's status; the re-check below lists what is left.
        }
      }

      // The store re-checks every cloud site, so a site that still has changes stays listed.
      const signedOut = await attempt(false);
      if (!signedOut) {
        const remaining = useAccountStore.getState().status === 'signed-in';
        if (remaining) {
          const next: Record<string, string> = {};
          for (const site of sites) next[site.siteId] = await syncFailureReason(site.siteId);
          setReasons(next);
        }
      }
    } finally {
      setSyncing(false);
    }
  }, [sites, attempt]);

  const discardAndSignOut = useCallback(async () => {
    await attempt(true);
  }, [attempt]);

  const signOutDialog = sites ? (
    <SignOutDialog
      sites={sites}
      reasons={reasons}
      online={typeof navigator === 'undefined' ? true : navigator.onLine}
      syncing={syncing}
      onSync={() => void syncThenSignOut()}
      onDiscard={() => void discardAndSignOut()}
      onCancel={() => {
        setSites(null);
        setReasons({});
      }}
    />
  ) : null;

  return { signOut, signOutDialog };
}
