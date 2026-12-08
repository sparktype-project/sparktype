/**
 * "Open from Sparktype Services" on the site list: choose a site stored in the service and
 * pull it onto this device. The new local site keeps the site id inside the pulled manifest,
 * so every device edits the same site.
 */
import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { CloudDownload } from 'lucide-react';
import { Button } from '@/core/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/core/components/ui/dialog';
import { useAppStore } from '@/core/state/useAppStore';
import { ServiceError } from '@/core/services/sync/serviceClient';
import type { RemoteSite } from '@/core/services/sync/serviceClient';
import { getServiceClient, getSyncEngine } from './engineInstance';
import { SignInDialog } from './SignInDialog';

interface OpenFromServicesDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

type LoadState = 'loading' | 'ready' | 'unauthorized' | 'error';

/** The engine reports an existing local site in its message; pull the id out so we can go there. */
function localSiteIdFromMessage(message: string): string | null {
  const match = /local site with id (\S+) already exists/i.exec(message);
  return match ? match[1] : null;
}

function formatUpdated(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleDateString();
}

export function OpenFromServicesDialog({ open, onOpenChange }: OpenFromServicesDialogProps) {
  const navigate = useNavigate();
  const [state, setState] = useState<LoadState>('loading');
  const [sites, setSites] = useState<RemoteSite[]>([]);
  const [openingId, setOpeningId] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [isSignInOpen, setIsSignInOpen] = useState(false);

  const load = useCallback(async () => {
    setState('loading');
    setMessage(null);

    try {
      const remoteSites = await getServiceClient().listSites();
      setSites(remoteSites);
      setState('ready');
    } catch (error) {
      if (error instanceof ServiceError && error.code === 'unauthorized') {
        setState('unauthorized');
        return;
      }

      setState('error');
      setMessage('We could not load your sites from Sparktype Services. Try again.');
    }
  }, []);

  useEffect(() => {
    if (open) void load();
  }, [open, load]);

  const openSite = async (site: RemoteSite) => {
    setOpeningId(site.id);
    setMessage(null);

    try {
      const { siteId } = await getSyncEngine().openRemote(site.id);

      // Refresh the app's site list from storage, then finish loading the new site.
      await useAppStore.getState().initializeSites();
      await useAppStore.getState().loadSite(siteId);

      onOpenChange(false);
      navigate(`/sites/${siteId}/edit`);
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : '';

      if (/already exists/i.test(errorMessage)) {
        setMessage('This site is already on this device.');
        const localSiteId = localSiteIdFromMessage(errorMessage);
        if (localSiteId) navigate(`/sites/${localSiteId}/edit`);
      } else if (error instanceof ServiceError && error.code === 'unauthorized') {
        setState('unauthorized');
      } else {
        setMessage(
          error instanceof ServiceError
            ? error.message
            : 'We could not open this site. Check your connection and try again.',
        );
      }
    } finally {
      setOpeningId(null);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Open from Sparktype Services</DialogTitle>
          <DialogDescription>
            Choose a site to bring onto this device. Your latest pages arrive with it.
          </DialogDescription>
        </DialogHeader>

        {state === 'loading' && (
          <p className="text-sm text-muted-foreground">Loading your sites...</p>
        )}

        {state === 'unauthorized' && (
          <div className="space-y-3">
            <p className="text-sm">
              Sign in to see the sites in your Sparktype Services account.
            </p>
            <div className="flex gap-2">
              <Button onClick={() => setIsSignInOpen(true)}>Sign in</Button>
              <Button variant="outline" onClick={() => void load()}>
                Try again
              </Button>
            </div>
          </div>
        )}

        {state === 'error' && (
          <div className="space-y-3">
            <p role="alert" className="text-sm text-destructive">
              {message}
            </p>
            <Button variant="outline" onClick={() => void load()}>
              Try again
            </Button>
          </div>
        )}

        {state === 'ready' && (
          <div className="space-y-2">
            {sites.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                Your Sparktype Services account has no sites yet.
              </p>
            ) : (
              sites.map((site) => (
                <Button
                  key={site.id}
                  type="button"
                  variant="outline"
                  className="h-auto w-full flex-col items-start gap-1 py-3 text-left"
                  disabled={openingId !== null}
                  onClick={() => void openSite(site)}
                >
                  <span className="flex items-center gap-2 font-medium">
                    <CloudDownload className="h-4 w-4" aria-hidden="true" />
                    {site.name}
                  </span>
                  <span className="text-xs font-normal text-muted-foreground">
                    Last updated {formatUpdated(site.updatedAt)}
                  </span>
                </Button>
              ))
            )}

            {message && (
              <p role="alert" className="text-sm text-destructive">
                {message}
              </p>
            )}

            {openingId !== null && (
              <p className="text-sm text-muted-foreground">Opening the site...</p>
            )}
          </div>
        )}

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
        </DialogFooter>

        <SignInDialog open={isSignInOpen} onOpenChange={setIsSignInOpen} />
      </DialogContent>
    </Dialog>
  );
}
