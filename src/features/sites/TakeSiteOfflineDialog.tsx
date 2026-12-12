/* eslint-disable react-refresh/only-export-components */
/**
 * The confirmation for taking a cloud site offline, and the hook that opens it.
 *
 * Both the site header badge and the sites page row menu use this one implementation. Taking a
 * site offline is reversible and never blocked, but it is confirmed because visitors see an
 * offline page until it is taken back online. A failed call keeps the dialog open with an
 * inline error so the person can try again.
 */
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { toast } from 'sonner';
import { Button } from '@/core/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/core/components/ui/dialog';
import { useAccountStore } from '@/core/services/sync/accountStore';
import { getServiceClient } from '@/features/sync/engineInstance';

export const TAKE_OFFLINE_FAILED =
  "We couldn't take your site offline. Check your connection and try again.";
export const TAKE_OFFLINE_DONE = 'Your site is offline';

export interface TakeSiteOfflineDialogProps {
  siteId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Called after the service confirmed the site is offline. */
  onTakenOffline?(): void;
}

export function TakeSiteOfflineDialog({
  siteId,
  open,
  onOpenChange,
  onTakenOffline,
}: TakeSiteOfflineDialogProps) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) setError(null);
  }, [open]);

  const confirm = useCallback(async () => {
    if (busy || !siteId) return;
    setBusy(true);
    setError(null);

    try {
      await getServiceClient().setSiteOnline(siteId, false);
      // The badge and the row read the account store's site list, so refresh it before saying
      // the site is offline.
      await useAccountStore.getState().refreshRemoteSites();
      toast.success(TAKE_OFFLINE_DONE);
      onOpenChange(false);
      onTakenOffline?.();
    } catch {
      setError(TAKE_OFFLINE_FAILED);
    } finally {
      setBusy(false);
    }
  }, [busy, onOpenChange, onTakenOffline, siteId]);

  return (
    <Dialog open={open} onOpenChange={(next) => !busy && onOpenChange(next)}>
      <DialogContent className="sm:max-w-md" showCloseButton={!busy}>
        <DialogHeader>
          <DialogTitle>Take your site offline?</DialogTitle>
          <DialogDescription>
            Visitors will see an offline page until you take the site online again. Your pages
            stay saved and you can keep editing.
          </DialogDescription>
        </DialogHeader>

        {error ? (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        ) : null}

        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            disabled={busy}
            onClick={() => onOpenChange(false)}
          >
            Cancel
          </Button>
          <Button type="button" disabled={busy} onClick={() => void confirm()}>
            Take site offline
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export interface TakeSiteOfflineController {
  requestTakeOffline(siteId: string): void;
  /** Render this once, next to the screen that opens the confirmation. */
  takeOfflineDialog: ReactNode;
}

/** The confirmation for one screen: `requestTakeOffline` opens it for the site given. */
export function useTakeSiteOffline(): TakeSiteOfflineController {
  const [siteId, setSiteId] = useState<string | null>(null);

  const requestTakeOffline = useCallback((id: string) => setSiteId(id), []);

  const takeOfflineDialog = (
    <TakeSiteOfflineDialog
      siteId={siteId ?? ''}
      open={siteId !== null}
      onOpenChange={(open) => {
        if (!open) setSiteId(null);
      }}
    />
  );

  return { requestTakeOffline, takeOfflineDialog };
}
