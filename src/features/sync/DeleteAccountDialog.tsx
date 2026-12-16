/**
 * The confirmation for deleting the account.
 *
 * Deletion is not a sign-out: sites go offline and billing stops as soon as it is requested, and
 * the only way back is the restore link, valid for 14 days. So the dialog states that plainly,
 * makes the person type the account's address, and refuses a session older than 15 minutes with
 * the usual sign-in-again prompt.
 *
 * Changes that only exist on this device would be lost when the account's cloud sites are purged,
 * so unsynced sites stop the deletion before it is sent and open the sign-out dialog the editor
 * already uses. Nothing is discarded on the person's behalf.
 *
 * After the service accepts, every session is already revoked. `onDeleted` hands the page the
 * local part: clear the account and the cloud sites exactly as a sign-out does.
 */
import { useEffect, useState, type FormEvent } from 'react';
import { Button } from '@/core/components/ui/button';
import { Input } from '@/core/components/ui/input';
import { Label } from '@/core/components/ui/label';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/core/components/ui/dialog';
import {
  findUnsyncedCloudSites,
  useAccountStore,
  type UnsyncedSite,
} from '@/core/services/sync/accountStore';
import {
  AuthError,
  STAFF_CANNOT_DELETE_MESSAGE,
  getAuthClient,
} from '@/core/services/sync/authClient';
import { deletionNotice } from './accountCopy';
import { getSyncEngine } from './engineInstance';
import { ReauthPrompt } from './ReauthPrompt';
import { SignOutDialog } from './SignOutDialog';
import { syncFailureReason } from './useSignOut';

export const DELETE_ACCOUNT_FAILED =
  "We couldn't delete your account. Check your connection and try again.";

/** What the service answered: the purge date, and whether this request started the deletion. */
export interface DeleteAccountResult {
  status: 'locked' | 'already_pending';
  purgeAt: string | null;
}

interface DeleteAccountDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The signed-in account's address, which the person has to type back. */
  email: string;
  /** The service deleted the account; the page clears this device and says what happens next. */
  onDeleted(result: DeleteAccountResult): void;
}

/** The typed address matches, ignoring case and surrounding spaces. */
function emailMatches(typed: string, email: string): boolean {
  const normalise = (value: string) => value.trim().toLowerCase();
  return normalise(typed) !== '' && normalise(typed) === normalise(email);
}

export function DeleteAccountDialog({
  open,
  onOpenChange,
  email,
  onDeleted,
}: DeleteAccountDialogProps) {
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reauthRequired, setReauthRequired] = useState(false);
  /** Unsynced cloud sites that stopped the deletion, shown with the sign-out dialog. */
  const [blocked, setBlocked] = useState<UnsyncedSite[] | null>(null);
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const [syncing, setSyncing] = useState(false);

  // Every opening starts clean; a half-typed address from last time is not a confirmation.
  useEffect(() => {
    if (!open) return;
    setTyped('');
    setBusy(false);
    setError(null);
    setReauthRequired(false);
    setBlocked(null);
    setReasons({});
    setSyncing(false);
  }, [open]);

  const matches = emailMatches(typed, email);

  const remove = async () => {
    setBusy(true);
    setError(null);
    setReauthRequired(false);

    try {
      const result = await getAuthClient().deleteAccount(typed.trim());
      setBlocked(null);
      onDeleted(result);
    } catch (failure) {
      if (failure instanceof AuthError) {
        if (failure.kind === 'reauth_required') {
          setReauthRequired(true);
          return;
        }
        if (failure.kind === 'staff_cannot_delete') {
          setError(STAFF_CANNOT_DELETE_MESSAGE);
          return;
        }
        if (
          failure.kind === 'offline' ||
          failure.kind === 'server' ||
          failure.kind === 'unauthorized'
        ) {
          // The deletion may have reached the service and the answer been lost: the session can
          // be revoked now, or the account may already be pending. Ask before showing the form
          // again, so the page can say what is actually true.
          void useAccountStore.getState().refresh();
        }
      }
      setError(
        failure instanceof Error && failure.message.trim()
          ? failure.message
          : DELETE_ACCOUNT_FAILED,
      );
    } finally {
      setBusy(false);
    }
  };

  const submit = async (event?: FormEvent<HTMLFormElement>) => {
    event?.preventDefault();
    if (!matches || busy) return;

    setBusy(true);
    setError(null);

    try {
      // Check for work that only exists on this device before anything is deleted. The service's
      // site list cannot bring it back.
      const unsynced = await findUnsyncedCloudSites();
      if (unsynced.length > 0) {
        setReasons({});
        setBlocked(unsynced);
        return;
      }

      await remove();
    } catch {
      setError(DELETE_ACCOUNT_FAILED);
    } finally {
      setBusy(false);
    }
  };

  const syncThenDelete = async () => {
    if (!blocked) return;
    setSyncing(true);

    try {
      const engine = getSyncEngine();
      for (const site of blocked) {
        try {
          await engine.syncNow(site.siteId);
        } catch {
          // The failure shows as the site's status; the re-check below lists what is left.
        }
      }

      const remaining = await findUnsyncedCloudSites();
      if (remaining.length === 0) {
        setBlocked(null);
        await remove();
        return;
      }

      const next: Record<string, string> = {};
      for (const site of remaining) next[site.siteId] = await syncFailureReason(site.siteId);
      setBlocked(remaining);
      setReasons(next);
    } finally {
      setSyncing(false);
    }
  };

  if (blocked) {
    return (
      <SignOutDialog
        sites={blocked}
        action="delete-account"
        reasons={reasons}
        online={typeof navigator === 'undefined' ? true : navigator.onLine}
        syncing={syncing}
        onSync={() => void syncThenDelete()}
        onDiscard={() => {
          // The person read the warning and chose to discard: that is the only path that loses
          // work, and it is never taken automatically.
          setBlocked(null);
          void remove();
        }}
        onCancel={() => {
          setBlocked(null);
          setReasons({});
        }}
      />
    );
  }

  return (
    <Dialog open={open} onOpenChange={(next) => (!next && !busy ? onOpenChange(false) : undefined)}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Delete account</DialogTitle>
          <DialogDescription>{deletionNotice()}</DialogDescription>
        </DialogHeader>

        <p className="text-sm text-muted-foreground">
          We email a restore link to {email}. Keep it until you are sure.
        </p>

        {reauthRequired ? (
          <ReauthPrompt message="Sign in again to delete your account" email={email} />
        ) : null}

        <form onSubmit={submit} className="space-y-3" noValidate>
          <div className="space-y-2">
            <Label htmlFor="delete-account-email">Type {email} to confirm</Label>
            <Input
              id="delete-account-email"
              type="email"
              autoComplete="off"
              value={typed}
              aria-invalid={typed !== '' && !matches ? true : undefined}
              onChange={(event) => {
                setTyped(event.target.value);
                setError(null);
              }}
            />
          </div>

          {error ? (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          ) : null}

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              className="rounded-full"
              disabled={busy}
              onClick={() => onOpenChange(false)}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              variant="destructive"
              className="rounded-full"
              disabled={!matches || busy}
            >
              Delete my account
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
