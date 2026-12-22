/**
 * The Sparktype Cloud half of the Publishing page, for a site that is on Sparktype Cloud: its
 * address, the account, sync status, a local copy and removing the site from the cloud. Sync
 * itself runs in the engine; this section only reads and steers it.
 */
import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { Button } from '@/core/components/ui/button';
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/core/components/ui/alert-dialog';
import { useServicesSyncStore } from '@/core/services/sync/servicesSyncStore';
import { servicesSyncState } from '@/core/services/sync/syncState';
import type { ServicesSyncState, SyncStatus } from '@/core/services/sync/syncState';
import { ServiceError } from '@/core/services/sync/serviceClient';
import { getServiceClient, getSyncEngine } from '@/features/sync/engineInstance';
import { SignInDialog } from '@/features/sync/SignInDialog';
import { duplicateSiteAsLocal } from '@/features/sites/duplicateSiteAsLocal';
import { toastLocalCopyReady } from '@/features/sites/siteToasts';

const STATUS_COPY: Record<SyncStatus, string> = {
  synced: 'Synced',
  syncing: 'Syncing',
  offline: 'Offline and will retry',
  conflict: 'Conflict',
  'signed-out': 'Signed out',
  disconnected: 'Disconnected because the site no longer exists in Sparktype Cloud',
  blocked: 'Blocked until the updated terms are accepted',
  error: 'Sync failed',
};

type Account =
  | { state: 'loading' }
  | { state: 'signed-in'; email: string }
  | { state: 'signed-out' }
  | { state: 'error' };

/** Longest detail text shown before it is cut with an ellipsis. */
const DETAIL_PREVIEW_LENGTH = 120;

/** Plain-text preview of a status detail. React escapes it, so builder messages never render as markup. */
function detailPreview(detail: string): string {
  if (detail.length <= DETAIL_PREVIEW_LENGTH) return detail;
  return `${detail.slice(0, DETAIL_PREVIEW_LENGTH).trimEnd()}…`;
}

function formatLastSynced(timestamp: number | null): string {
  if (!timestamp) return 'Never';
  return new Date(timestamp).toLocaleString();
}

interface CloudPublishingProps {
  siteId: string;
  siteName: string;
  /** The live address, or null when the site has none yet. */
  address: string | null;
}

export default function CloudPublishing({ siteId, siteName, address }: CloudPublishingProps) {
  const navigate = useNavigate();
  const statusEntry = useServicesSyncStore((state) => state.statuses[siteId]);

  const [account, setAccount] = useState<Account>({ state: 'loading' });
  const [syncState, setSyncState] = useState<ServicesSyncState | null>(null);
  const [isBusy, setIsBusy] = useState(false);
  const [isSignInOpen, setIsSignInOpen] = useState(false);
  const [isConfirmingRemove, setIsConfirmingRemove] = useState(false);
  const [pageMessage, setPageMessage] = useState<string | null>(null);

  const refreshAccount = useCallback(async () => {
    setAccount({ state: 'loading' });
    try {
      const me = await getServiceClient().me();
      setAccount({ state: 'signed-in', email: me.email });
    } catch (error) {
      setAccount(error instanceof ServiceError && error.code === 'unauthorized' ? { state: 'signed-out' } : { state: 'error' });
    }
  }, []);

  const refreshSyncState = useCallback(async () => {
    try {
      setSyncState(await servicesSyncState.get(siteId));
    } catch {
      setSyncState(null);
    }
  }, [siteId]);

  useEffect(() => {
    void refreshAccount();
  }, [refreshAccount]);

  useEffect(() => {
    void refreshSyncState();
  }, [refreshSyncState, statusEntry?.status]);

  const handleSyncNow = async () => {
    setPageMessage(null);
    setIsBusy(true);
    try {
      await getSyncEngine().syncNow(siteId);
    } catch (error) {
      setPageMessage(
        error instanceof ServiceError
          ? error.message
          : 'We could not sync this site. Check your connection and try again.',
      );
    } finally {
      setIsBusy(false);
    }
  };

  const handleDownloadCopy = async () => {
    try {
      const copy = await duplicateSiteAsLocal(siteId);
      toastLocalCopyReady({ name: copy.name, onOpen: () => navigate(`/sites/${copy.siteId}/edit`) });
    } catch (error) {
      console.error('Error duplicating site:', error);
      toast.error(`Couldn't download a local copy of ${siteName}. Try again.`);
    }
  };

  // The cloud copy goes first. If the service refuses, nothing is disconnected, so the site
  // never ends up half removed.
  const handleRemove = async () => {
    const remoteSiteId = syncState?.remoteSiteId;
    setIsBusy(true);
    setPageMessage(null);
    try {
      if (!remoteSiteId) throw new Error('No cloud site to remove.');
      await getServiceClient().deleteSite(remoteSiteId);
      await getSyncEngine().disconnect(siteId);
      setSyncState(null);
    } catch (error) {
      console.error('Failed to remove site from Sparktype Cloud:', error);
      setPageMessage(`Couldn't remove ${siteName} from Sparktype Cloud. Nothing was changed.`);
    } finally {
      setIsBusy(false);
      setIsConfirmingRemove(false);
    }
  };

  const isEditor = syncState?.role === 'editor';
  const status = statusEntry?.status ?? syncState?.status ?? 'synced';
  const skipped = statusEntry?.skipped ?? [];
  const tooLarge = skipped.filter((file) => file.reason === 'too_large');
  const invalidPaths = skipped.filter((file) => file.reason !== 'too_large');
  const updateAvailable = statusEntry?.updateAvailable ?? [];
  const host = address ? address.replace(/^https?:\/\//, '').replace(/\/$/, '') : null;

  return (
    <div className="space-y-6">
      {!isEditor ? (
        <>
          <section className="space-y-2" aria-label="Address">
            <h2 className="text-lg font-semibold">Address</h2>
            {host && address ? (
              <a className="text-sm underline underline-offset-4" href={address} target="_blank" rel="noopener noreferrer">
                {host}
              </a>
            ) : (
              <p className="text-sm text-muted-foreground">No address yet.</p>
            )}
          </section>

          <hr />
        </>
      ) : null}

      <section className="space-y-2" aria-label="Account">
        <h2 className="text-lg font-semibold">Account</h2>
        {account.state === 'loading' && <p className="text-sm text-muted-foreground">Checking your account...</p>}
        {account.state === 'signed-in' && (
          <p className="text-sm">
            Signed in as <span className="font-medium">{account.email}</span>
          </p>
        )}
        {account.state === 'signed-out' && (
          <div className="flex items-center gap-3">
            <p className="text-sm">Not signed in</p>
            <Button variant="outline" onClick={() => setIsSignInOpen(true)}>Sign in</Button>
          </div>
        )}
        {account.state === 'error' && (
          <div className="flex items-center gap-3">
            <p className="text-sm">We could not check your account.</p>
            <Button variant="outline" onClick={() => void refreshAccount()}>Check again</Button>
          </div>
        )}
      </section>

      <hr />

      <section className="space-y-3" aria-label="Sync">
        <h2 className="text-lg font-semibold">Sync</h2>
        <div className="flex flex-wrap items-center gap-3">
          <p className="text-sm" role="status">{STATUS_COPY[status]}</p>
          <Button variant="outline" size="sm" onClick={handleSyncNow} disabled={isBusy}>Sync now</Button>
        </div>
        <p className="text-sm text-muted-foreground">Last synced: {formatLastSynced(syncState?.lastSyncedAt ?? null)}</p>

        {statusEntry?.detail && (
          <p className="text-sm text-muted-foreground" title={statusEntry.detail}>
            {detailPreview(statusEntry.detail)}
          </p>
        )}

        {tooLarge.length > 0 && (
          <div className="text-sm">
            <p>{tooLarge.length} file{tooLarge.length === 1 ? '' : 's'} {tooLarge.length === 1 ? 'is' : 'are'} too large to sync</p>
            <ul className="list-inside list-disc text-muted-foreground">
              {tooLarge.map((file) => <li key={file.path}>{file.path}</li>)}
            </ul>
          </div>
        )}

        {invalidPaths.length > 0 && (
          <div className="text-sm">
            <p>{invalidPaths.length} file{invalidPaths.length === 1 ? '' : 's'} cannot sync because of the name</p>
            <ul className="list-inside list-disc text-muted-foreground">
              {invalidPaths.map((file) => <li key={file.path}>{file.path}</li>)}
            </ul>
          </div>
        )}

        {updateAvailable.length > 0 && (
          <div className="text-sm">
            <p>A newer version from Sparktype Cloud is waiting for these pages:</p>
            <ul className="list-inside list-disc text-muted-foreground">
              {updateAvailable.map((path) => <li key={path}>{path}</li>)}
            </ul>
          </div>
        )}
      </section>

      {!isEditor ? (
        <>
          <hr />

          <section className="space-y-3" aria-label="Local copy">
            <h2 className="text-lg font-semibold">Local copy</h2>
            <p className="text-sm text-muted-foreground">
              Make a separate copy of this site on this device. It does not sync, and the cloud site is untouched.
            </p>
            <Button variant="outline" onClick={() => void handleDownloadCopy()}>Download a local copy</Button>
          </section>

          <hr />

          <section className="space-y-3" aria-label="Remove from Sparktype Cloud">
            <h2 className="text-lg font-semibold">Remove from Sparktype Cloud</h2>
            <p className="text-sm text-muted-foreground">
              The site goes offline and its address stops working. The site stays on this device.
            </p>
            <Button variant="destructive" disabled={isBusy} onClick={() => setIsConfirmingRemove(true)}>
              Remove from Sparktype Cloud
            </Button>
          </section>
        </>
      ) : null}

      {pageMessage && <p role="alert" className="text-sm text-destructive">{pageMessage}</p>}

      {!isEditor ? (
        <AlertDialog open={isConfirmingRemove} onOpenChange={(open) => { if (!isBusy) setIsConfirmingRemove(open); }}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Remove {siteName} from Sparktype Cloud?</AlertDialogTitle>
              <AlertDialogDescription>
                The site goes offline and its address stops working. The site stays on this device, and you can move it to Sparktype Cloud again later.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel disabled={isBusy}>Cancel</AlertDialogCancel>
              <Button variant="destructive" disabled={isBusy} onClick={() => void handleRemove()}>
                Remove from Sparktype Cloud
              </Button>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      ) : null}

      <SignInDialog open={isSignInOpen} onOpenChange={setIsSignInOpen} />
    </div>
  );
}
