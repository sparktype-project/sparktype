/**
 * Pending invitations to edit someone else's cloud site, shown on the sites page.
 *
 * The list asks `GET /v1/invites` for the signed-in, verified address. An invitation can be
 * accepted or declined here; accepting refreshes the account's site list so the shared site
 * appears on the page straight away. It never shows for a signed-out person.
 */
import { useCallback, useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/core/components/ui/button';
import { useAccountStore } from '@/core/services/sync/accountStore';
import { getServiceClient } from '@/features/sync/engineInstance';
import { ServiceError } from '@/core/services/sync/serviceClient';
import type { PendingInvite } from '@/core/services/sync/serviceClient';
import { formatAccountDate } from '@/features/sync/accountDates';
import {
  INVITE_DECLINE_ERROR,
  INVITES_LOAD_ERROR,
  invitationListError,
  serviceErrorMessage,
} from './sharingCopy';

type LoadState = 'idle' | 'loading' | 'ready' | 'error';

export function PendingInvites() {
  const status = useAccountStore((state) => state.status);
  const userId = useAccountStore((state) => state.userId);
  const [loadState, setLoadState] = useState<LoadState>('idle');
  const [invites, setInvites] = useState<PendingInvite[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actingId, setActingId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoadState('loading');
    setLoadError(null);
    try {
      const next = await getServiceClient().listInvites();
      setInvites(next);
      setLoadState('ready');
    } catch (error) {
      setLoadError(serviceErrorMessage(error, INVITES_LOAD_ERROR));
      setLoadState('error');
    }
  }, []);

  useEffect(() => {
    if (status !== 'signed-in') {
      setInvites([]);
      setLoadState('idle');
      setLoadError(null);
      setActionError(null);
      return;
    }

    let cancelled = false;
    setLoadState('loading');
    setLoadError(null);
    void getServiceClient()
      .listInvites()
      .then((next) => {
        if (cancelled) return;
        setInvites(next);
        setLoadState('ready');
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        setLoadError(serviceErrorMessage(error, INVITES_LOAD_ERROR));
        setLoadState('error');
      });

    return () => {
      cancelled = true;
    };
  }, [status, userId]);

  const accept = async (invite: PendingInvite) => {
    if (actingId) return;
    setActingId(invite.id);
    setActionError(null);
    try {
      const site = await getServiceClient().acceptInvite(invite.id);
      setInvites((current) => current.filter((entry) => entry.id !== invite.id));
      toast.success(`You're now an editor of ${site.name}.`);
      try {
        await useAccountStore.getState().refreshRemoteSites();
      } catch {
        // The invitation is accepted either way; the next refresh picks up the shared site.
      }
    } catch (error) {
      setActionError(invitationListError(error));
      if (
        error instanceof ServiceError &&
        (error.code === 'not_found' || error.code === 'invite_expired')
      ) {
        void load();
      }
    } finally {
      setActingId(null);
    }
  };

  const decline = async (invite: PendingInvite) => {
    if (actingId) return;
    setActingId(invite.id);
    setActionError(null);
    try {
      await getServiceClient().declineInvite(invite.id);
      setInvites((current) => current.filter((entry) => entry.id !== invite.id));
    } catch (error) {
      setActionError(serviceErrorMessage(error, INVITE_DECLINE_ERROR));
    } finally {
      setActingId(null);
    }
  };

  if (status !== 'signed-in') return null;
  if (loadState === 'idle') return null;
  if (loadState === 'ready' && invites.length === 0 && !actionError) return null;

  return (
    <section
      aria-labelledby="pending-invitations-heading"
      className="space-y-3 rounded-lg border bg-muted/20 p-4"
    >
      <h2 id="pending-invitations-heading" className="text-base font-semibold">
        Pending invitations
      </h2>

      {loadState === 'loading' ? (
        <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          Loading invitations
        </p>
      ) : null}

      {loadState === 'error' ? (
        <div className="space-y-2">
          <p role="alert" className="text-sm text-destructive">
            {loadError ?? INVITES_LOAD_ERROR}
          </p>
          <Button type="button" variant="outline" size="sm" className="rounded-full" onClick={() => void load()}>
            Try again
          </Button>
        </div>
      ) : null}

      {actionError ? (
        <p role="alert" className="text-sm text-destructive">
          {actionError}
        </p>
      ) : null}

      {invites.length > 0 ? (
        <ul className="space-y-2">
          {invites.map((invite) => {
            const busy = actingId === invite.id;
            const expires = formatAccountDate(invite.expiresAt);
            return (
              <li
                key={invite.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-md border bg-background px-3 py-2.5"
              >
                <div className="min-w-0 flex-1 space-y-0.5">
                  <p className="truncate text-sm font-medium">{invite.siteName}</p>
                  <p className="text-xs text-muted-foreground">Invited by {invite.inviterName}</p>
                  {expires ? (
                    <p className="text-xs text-muted-foreground">Expires {expires}</p>
                  ) : null}
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    size="sm"
                    className="rounded-full"
                    disabled={actingId !== null}
                    aria-label={`Accept invitation to ${invite.siteName}`}
                    onClick={() => void accept(invite)}
                  >
                    Accept
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="rounded-full"
                    disabled={actingId !== null}
                    aria-label={`Decline invitation to ${invite.siteName}`}
                    onClick={() => void decline(invite)}
                  >
                    Decline
                  </Button>
                </div>
                {busy ? <span className="sr-only">Working</span> : null}
              </li>
            );
          })}
        </ul>
      ) : null}
    </section>
  );
}
