/**
 * Site settings for Sparktype Services sync: the account, the per-site switch, live status,
 * the last synced time, skipped files and the development token field (development builds
 * only). Sync itself runs in the engine; this page only reads and steers it.
 */
import { useCallback, useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { Button } from '@/core/components/ui/button';
import { Input } from '@/core/components/ui/input';
import { Label } from '@/core/components/ui/label';
import { Switch } from '@/core/components/ui/switch';
import { useServicesSyncStore } from '@/core/services/sync/servicesSyncStore';
import { servicesSyncState } from '@/core/services/sync/syncState';
import type { ServicesSyncState, SyncStatus } from '@/core/services/sync/syncState';
import { ServiceError } from '@/core/services/sync/serviceClient';
import type { RemoteSite } from '@/core/services/sync/serviceClient';
import { getServiceClient, getSyncEngine, setDevToken } from '@/features/sync/engineInstance';
import { SignInDialog } from '@/features/sync/SignInDialog';

const STATUS_COPY: Record<SyncStatus, string> = {
  synced: 'Synced',
  syncing: 'Syncing',
  offline: 'Offline and will retry',
  conflict: 'Conflict',
  'signed-out': 'Signed out',
  disconnected: 'Disconnected because the site no longer exists in Sparktype Services',
  error: 'Sync failed',
};

type Account =
  | { state: 'loading' }
  | { state: 'signed-in'; email: string }
  | { state: 'signed-out' }
  | { state: 'error' };

/** Longest detail text shown in the settings page before it is cut with an ellipsis. */
const DETAIL_PREVIEW_LENGTH = 120;

/**
 * A short, plain-text preview of a status detail. React escapes the text, so builder messages
 * can never render as markup; the full text stays on the element's `title`.
 */
function detailPreview(detail: string): string {
  if (detail.length <= DETAIL_PREVIEW_LENGTH) return detail;
  return `${detail.slice(0, DETAIL_PREVIEW_LENGTH).trimEnd()}…`;
}

function formatLastSynced(timestamp: number | null): string {
  if (!timestamp) return 'Never';
  return new Date(timestamp).toLocaleString();
}

export default function SyncPage() {
  const { siteId = '' } = useParams<{ siteId: string }>();
  const statusEntry = useServicesSyncStore((state) => state.statuses[siteId]);

  const [account, setAccount] = useState<Account>({ state: 'loading' });
  const [syncState, setSyncState] = useState<ServicesSyncState | null>(null);
  const [connected, setConnected] = useState(false);
  const [remoteSite, setRemoteSite] = useState<RemoteSite | null>(null);
  const [isBusy, setIsBusy] = useState(false);
  const [isConfirmingDisconnect, setIsConfirmingDisconnect] = useState(false);
  const [isSignInOpen, setIsSignInOpen] = useState(false);
  const [pageMessage, setPageMessage] = useState<string | null>(null);
  const [devTokenValue, setDevTokenValue] = useState('');
  const [tokenSaved, setTokenSaved] = useState(false);

  const refreshAccount = useCallback(async () => {
    setAccount({ state: 'loading' });

    try {
      const me = await getServiceClient().me();
      setAccount({ state: 'signed-in', email: me.email });
    } catch (error) {
      if (error instanceof ServiceError && error.code === 'unauthorized') {
        setAccount({ state: 'signed-out' });
      } else {
        setAccount({ state: 'error' });
      }
    }
  }, []);

  const refreshSyncState = useCallback(async () => {
    try {
      const state = await servicesSyncState.get(siteId);
      setSyncState(state);
      setConnected(Boolean(state));
    } catch {
      setSyncState(null);
      setConnected(false);
    }
  }, [siteId]);

  useEffect(() => {
    void refreshAccount();
  }, [refreshAccount]);

  useEffect(() => {
    void refreshSyncState();
  }, [refreshSyncState, statusEntry?.status]);

  useEffect(() => {
    if (!connected || !syncState?.remoteSiteId) {
      setRemoteSite(null);
      return;
    }

    let cancelled = false;

    getServiceClient()
      .getSite(syncState.remoteSiteId)
      .then((site) => {
        if (!cancelled) setRemoteSite(site);
      })
      .catch(() => {
        if (!cancelled) setRemoteSite(null);
      });

    return () => {
      cancelled = true;
    };
  }, [connected, syncState?.remoteSiteId]);

  const handleToggle = async (next: boolean) => {
    setPageMessage(null);

    if (!next) {
      setIsConfirmingDisconnect(true);
      return;
    }

    setIsBusy(true);
    try {
      await getSyncEngine().connect(siteId);
      setConnected(true);
    } catch (error) {
      setPageMessage(
        error instanceof ServiceError
          ? error.message
          : 'We could not connect this site. Check your connection and try again.',
      );
    } finally {
      setIsBusy(false);
    }
  };

  const handleDisconnect = async () => {
    setIsBusy(true);
    try {
      await getSyncEngine().disconnect(siteId);
      setIsConfirmingDisconnect(false);
      setConnected(false);
      setSyncState(null);
      setRemoteSite(null);
    } catch {
      setPageMessage('We could not disconnect this site. Try again.');
    } finally {
      setIsBusy(false);
    }
  };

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

  const handleSaveToken = async () => {
    try {
      await setDevToken(devTokenValue);
      setDevTokenValue('');
      setTokenSaved(true);
    } catch {
      setPageMessage('We could not save the development token.');
    }
  };

  const status = statusEntry?.status ?? syncState?.status ?? 'synced';
  const skipped = statusEntry?.skipped ?? [];
  const tooLarge = skipped.filter((file) => file.reason === 'too_large');
  const invalidPaths = skipped.filter((file) => file.reason !== 'too_large');
  const updateAvailable = statusEntry?.updateAvailable ?? [];

  return (
    <>
      <title>Sync with Sparktype Services | Sparktype</title>

      <div className="max-w-2xl space-y-6 p-6">
        <div>
          <h1 className="text-2xl font-bold">Sync with Sparktype Services</h1>
          <p className="text-muted-foreground">
            Keep this site in your Sparktype Services account and edit it from any device.
          </p>
        </div>

        <section className="space-y-2" aria-label="Account">
          <h2 className="text-lg font-semibold">Account</h2>

          {account.state === 'loading' && (
            <p className="text-sm text-muted-foreground">Checking your account...</p>
          )}

          {account.state === 'signed-in' && (
            <p className="text-sm">
              Signed in as <span className="font-medium">{account.email}</span>
            </p>
          )}

          {account.state === 'signed-out' && (
            <div className="flex items-center gap-3">
              <p className="text-sm">Not signed in</p>
              <Button variant="outline" onClick={() => setIsSignInOpen(true)}>
                Sign in
              </Button>
            </div>
          )}

          {account.state === 'error' && (
            <div className="flex items-center gap-3">
              <p className="text-sm">We could not check your account.</p>
              <Button variant="outline" onClick={() => void refreshAccount()}>
                Check again
              </Button>
            </div>
          )}
        </section>

        <hr />

        <section className="space-y-3" aria-label="Site sync">
          <div className="flex items-center justify-between gap-4">
            <Label htmlFor="services-sync-toggle" className="font-normal">
              Sync this site with Sparktype Services
            </Label>
            <Switch
              id="services-sync-toggle"
              checked={connected}
              disabled={isBusy}
              onCheckedChange={(next) => void handleToggle(next)}
            />
          </div>

          {isConfirmingDisconnect && (
            <div className="space-y-2 rounded-md border p-3">
              <p className="text-sm">
                The copy in Sparktype Services is kept. You can connect this site again later.
              </p>
              <div className="flex gap-2">
                <Button
                  variant="outline"
                  onClick={() => setIsConfirmingDisconnect(false)}
                  disabled={isBusy}
                >
                  Keep syncing
                </Button>
                <Button variant="destructive" onClick={handleDisconnect} disabled={isBusy}>
                  Disconnect
                </Button>
              </div>
            </div>
          )}

          {connected && remoteSite && (
            <p className="text-sm text-muted-foreground">
              Connected to {remoteSite.name} ({remoteSite.id}).
            </p>
          )}

          {connected && !remoteSite && syncState?.remoteSiteId && (
            <p className="text-sm text-muted-foreground">
              Connected to site {syncState.remoteSiteId}.
            </p>
          )}

          <div className="flex flex-wrap items-center gap-3">
            {connected && (
              <p className="text-sm" role="status">
                {STATUS_COPY[status]}
              </p>
            )}
            {connected && (
              <Button variant="outline" size="sm" onClick={handleSyncNow} disabled={isBusy}>
                Sync now
              </Button>
            )}
          </div>

          {connected && (
            <p className="text-sm text-muted-foreground">
              Last synced: {formatLastSynced(syncState?.lastSyncedAt ?? null)}
            </p>
          )}

          {statusEntry?.detail && (
            <p className="text-sm text-muted-foreground" title={statusEntry.detail}>
              {detailPreview(statusEntry.detail)}
            </p>
          )}

          {tooLarge.length > 0 && (
            <div className="text-sm">
              <p>
                {tooLarge.length} file{tooLarge.length === 1 ? '' : 's'}{' '}
                {tooLarge.length === 1 ? 'is' : 'are'} too large to sync
              </p>
              <ul className="list-inside list-disc text-muted-foreground">
                {tooLarge.map((file) => (
                  <li key={file.path}>{file.path}</li>
                ))}
              </ul>
            </div>
          )}

          {invalidPaths.length > 0 && (
            <div className="text-sm">
              <p>
                {invalidPaths.length} file{invalidPaths.length === 1 ? '' : 's'} cannot sync
                because of the name
              </p>
              <ul className="list-inside list-disc text-muted-foreground">
                {invalidPaths.map((file) => (
                  <li key={file.path}>{file.path}</li>
                ))}
              </ul>
            </div>
          )}

          {updateAvailable.length > 0 && (
            <div className="text-sm">
              <p>A newer version from Sparktype Services is waiting for these pages:</p>
              <ul className="list-inside list-disc text-muted-foreground">
                {updateAvailable.map((path) => (
                  <li key={path}>{path}</li>
                ))}
              </ul>
            </div>
          )}

          {pageMessage && (
            <p role="alert" className="text-sm text-destructive">
              {pageMessage}
            </p>
          )}
        </section>

        {import.meta.env.DEV && (
          <>
            <hr />
            <section className="space-y-2" aria-label="Development">
              <h2 className="text-lg font-semibold">Development</h2>
              <p className="text-sm text-muted-foreground">
                Set a bearer token for a local Sparktype Services instance.
              </p>
              <div className="flex items-end gap-2">
                <div className="flex-1 space-y-2">
                  <Label htmlFor="dev-token">Development token</Label>
                  <Input
                    id="dev-token"
                    type="password"
                    value={devTokenValue}
                    onChange={(event) => {
                      setDevTokenValue(event.target.value);
                      setTokenSaved(false);
                    }}
                  />
                </div>
                <Button variant="outline" onClick={() => void handleSaveToken()}>
                  Save token
                </Button>
              </div>
              {tokenSaved && <p className="text-sm text-muted-foreground">Token saved.</p>}
            </section>
          </>
        )}
      </div>

      <SignInDialog open={isSignInOpen} onOpenChange={setIsSignInOpen} />
    </>
  );
}
