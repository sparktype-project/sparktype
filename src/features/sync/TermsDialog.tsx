/**
 * The blocking terms dialog for a signed-in account that has not accepted the current version.
 *
 * `TermsDialogHost` reads the account store: the dialog shows while the account summary says
 * `termsAccepted` is false, and a cloud call the service refused with `403 terms_not_accepted`
 * reports through the store so the same dialog appears wherever the person was working. Accepting
 * records the version and closes it; the refused action is the caller's to retry. "Not now" closes
 * it so local sites keep working, but it accepts nothing, and the next refused cloud call opens it
 * again.
 */
import { useEffect, useState } from 'react';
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
import { getAuthClient } from '@/core/services/sync/authClient';

export const TERMS_URL = 'https://sparktype.org/terms';
export const PRIVACY_URL = 'https://sparktype.org/privacy';
export const TERMS_ACCEPT_ERROR =
  "We couldn't save your acceptance. Check your connection and try again.";

interface TermsDialogProps {
  open: boolean;
  /** The version the service asked for; recorded when the person accepts. */
  termsVersion: string;
  onAccepted(): void;
  onDismiss(): void;
}

export function TermsDialog({ open, termsVersion, onAccepted, onDismiss }: TermsDialogProps) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Every fresh opening starts without the previous attempt's error.
  useEffect(() => {
    if (!open) return;
    setBusy(false);
    setError(null);
  }, [open]);

  const accept = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);

    try {
      await getAuthClient().acceptTerms(termsVersion);
      onAccepted();
    } catch (failure) {
      setError(failure instanceof Error && failure.message.trim() ? failure.message : TERMS_ACCEPT_ERROR);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        // Escape and the overlay are a dismissal, never an acceptance.
        if (!next && !busy) onDismiss();
      }}
    >
      <DialogContent showCloseButton={false}>
        <DialogHeader>
          <DialogTitle>Accept the updated terms</DialogTitle>
          <DialogDescription>
            Read the updated{' '}
            <a
              href={TERMS_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="font-medium text-foreground underline underline-offset-4"
            >
              terms
            </a>{' '}
            and{' '}
            <a
              href={PRIVACY_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="font-medium text-foreground underline underline-offset-4"
            >
              privacy policy
            </a>
            , then accept them to use Sparktype Cloud.
          </DialogDescription>
        </DialogHeader>

        <p className="text-sm text-muted-foreground">
          You can keep working on sites saved on this device.
        </p>

        {error ? (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        ) : null}

        <DialogFooter>
          <Button type="button" variant="outline" disabled={busy} onClick={onDismiss}>
            Not now
          </Button>
          <Button type="button" disabled={busy} onClick={() => void accept()}>
            Accept and continue
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/**
 * The app-wide mount for the terms dialog. It renders nothing while signed out and nothing once
 * the terms are accepted, so local use is never interrupted by it.
 */
export function TermsDialogHost() {
  const signedIn = useAccountStore((state) => state.status === 'signed-in');
  const termsAccepted = useAccountStore((state) => state.termsAccepted);
  const termsVersion = useAccountStore((state) => state.termsVersion);
  const termsBlockedCount = useAccountStore((state) => state.termsBlockedCount);
  const refresh = useAccountStore((state) => state.refresh);
  /** The `termsBlockedCount` value the person dismissed; a newer refusal opens the dialog again. */
  const [dismissedAt, setDismissedAt] = useState<number | null>(null);

  // A fresh acceptance (or a sign-out) clears the dismissal, so a later version still shows.
  useEffect(() => {
    if (termsAccepted !== false) setDismissedAt(null);
  }, [termsAccepted]);

  const open = signedIn && termsAccepted === false && dismissedAt !== termsBlockedCount;

  // A refusal can arrive before the account summary named the version; ask again for it.
  useEffect(() => {
    if (!open || termsVersion) return;
    void refresh();
  }, [open, termsVersion, refresh]);

  if (!open) return null;

  return (
    <TermsDialog
      open
      termsVersion={termsVersion ?? ''}
      onAccepted={() => {
        useAccountStore.getState().markTermsAccepted(termsVersion ?? '');
        setDismissedAt(null);
      }}
      onDismiss={() => setDismissedAt(termsBlockedCount)}
    />
  );
}
