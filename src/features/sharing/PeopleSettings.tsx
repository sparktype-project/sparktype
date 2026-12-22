/**
 * The People section of a site's settings.
 *
 * For an owner on Sparktype Cloud: who edits the site, who has a pending invitation, an invite
 * field and the count against the plan's limit, with resend, cancel and confirmed remove.
 * For an editor: a confirmed "Leave site" that removes the share and purges this device's copy,
 * including changes that never synced. A local-only site has no people to manage.
 */
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/core/components/ui/button';
import { Input } from '@/core/components/ui/input';
import { Label } from '@/core/components/ui/label';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/core/components/ui/alert-dialog';
import { useAccountStore } from '@/core/services/sync/accountStore';
import { purgeCloudSite } from '@/core/services/sync/cloudCache';
import { ServiceError } from '@/core/services/sync/serviceClient';
import type { SiteInvite, SiteMember, SiteMembers } from '@/core/services/sync/serviceClient';
import { servicesSyncState, syncRole } from '@/core/services/sync/syncState';
import { getServiceClient } from '@/features/sync/engineInstance';
import { formatAccountDate } from '@/features/sync/accountDates';
import {
  LEAVE_ERROR,
  PEOPLE_ACTION_ERROR,
  PEOPLE_LOAD_ERROR,
  serviceErrorMessage,
} from './sharingCopy';

type RoleState = 'loading' | 'local' | 'owner' | 'editor' | 'error';

type MembersState =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'ready'; data: SiteMembers }
  | { status: 'error'; message: string };

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export interface PeopleSettingsProps {
  siteId: string;
  siteName: string;
}

export function PeopleSettings({ siteId, siteName }: PeopleSettingsProps) {
  const navigate = useNavigate();
  const [roleState, setRoleState] = useState<RoleState>('loading');
  const [roleError, setRoleError] = useState<string | null>(null);
  const [roleReloadKey, setRoleReloadKey] = useState(0);
  const [remoteSiteId, setRemoteSiteId] = useState<string | null>(null);
  const [members, setMembers] = useState<MembersState>({ status: 'idle' });

  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteBusy, setInviteBusy] = useState(false);
  const [inviteError, setInviteError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [removeTarget, setRemoveTarget] = useState<SiteMember | null>(null);

  const [leaveOpen, setLeaveOpen] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [leaveError, setLeaveError] = useState<string | null>(null);

  const loadMembers = useCallback(async (remoteId: string, keepData = false) => {
    if (!keepData) setMembers({ status: 'loading' });
    try {
      const data = await getServiceClient().listMembers(remoteId);
      setMembers({ status: 'ready', data });
    } catch (error) {
      setMembers({ status: 'error', message: serviceErrorMessage(error, PEOPLE_LOAD_ERROR) });
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    setRoleState('loading');
    setRoleError(null);
    setMembers({ status: 'idle' });
    setRemoteSiteId(null);
    setActionError(null);
    setInviteError(null);
    setStatusMessage(null);
    setLeaveError(null);

    void servicesSyncState
      .get(siteId)
      .then((record) => {
        if (cancelled) return;
        if (!record) {
          setRoleState('local');
          return;
        }
        setRemoteSiteId(record.remoteSiteId);
        if (syncRole(record) === 'editor') {
          setRoleState('editor');
          return;
        }
        setRoleState('owner');
        void loadMembers(record.remoteSiteId);
      })
      .catch(() => {
        if (cancelled) return;
        setRoleError(PEOPLE_LOAD_ERROR);
        setRoleState('error');
      });

    return () => {
      cancelled = true;
    };
  }, [siteId, roleReloadKey, loadMembers]);

  const withMembers = members.status === 'ready' ? members.data : null;
  const used = withMembers ? withMembers.editors.length + withMembers.invites.length : 0;
  const limit = withMembers?.limit ?? 3;
  const atLimit = withMembers !== null && used >= withMembers.limit;

  const refreshMembers = async (remoteId: string) => {
    await loadMembers(remoteId, true);
  };

  const submitInvite = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (inviteBusy || atLimit || !remoteSiteId) return;

    setInviteError(null);
    setActionError(null);
    setStatusMessage(null);
    const email = inviteEmail.trim();
    if (!EMAIL_PATTERN.test(email)) {
      setInviteError('Enter an email address');
      return;
    }

    setInviteBusy(true);
    try {
      const sent = await getServiceClient().invite(remoteSiteId, email);
      setInviteEmail('');
      const message = `Invitation sent to ${sent.email}.`;
      setStatusMessage(message);
      toast.success(message);
      await refreshMembers(remoteSiteId);
    } catch (error) {
      setInviteError(serviceErrorMessage(error, PEOPLE_ACTION_ERROR));
    } finally {
      setInviteBusy(false);
    }
  };

  const resendInvite = async (invite: SiteInvite) => {
    if (!remoteSiteId || busyKey) return;
    setBusyKey(`resend:${invite.id}`);
    setActionError(null);
    setStatusMessage(null);
    try {
      await getServiceClient().resendInvite(remoteSiteId, invite.id);
      const message = `Invitation resent to ${invite.email}.`;
      setStatusMessage(message);
      await refreshMembers(remoteSiteId);
    } catch (error) {
      setActionError(serviceErrorMessage(error, PEOPLE_ACTION_ERROR));
    } finally {
      setBusyKey(null);
    }
  };

  const cancelInvite = async (invite: SiteInvite) => {
    if (!remoteSiteId || busyKey) return;
    setBusyKey(`cancel:${invite.id}`);
    setActionError(null);
    setStatusMessage(null);
    try {
      await getServiceClient().cancelInvite(remoteSiteId, invite.id);
      setStatusMessage('Invitation cancelled.');
      await refreshMembers(remoteSiteId);
    } catch (error) {
      setActionError(serviceErrorMessage(error, PEOPLE_ACTION_ERROR));
    } finally {
      setBusyKey(null);
    }
  };

  const confirmRemove = async () => {
    const member = removeTarget;
    if (!member || !remoteSiteId || busyKey) return;
    setBusyKey(`remove:${member.userId}`);
    setActionError(null);
    setStatusMessage(null);
    try {
      await getServiceClient().removeMember(remoteSiteId, member.userId);
      const message = `Removed ${member.name}.`;
      setStatusMessage(message);
      toast.success(message);
      setRemoveTarget(null);
      await refreshMembers(remoteSiteId);
    } catch (error) {
      setActionError(serviceErrorMessage(error, PEOPLE_ACTION_ERROR));
      setRemoveTarget(null);
    } finally {
      setBusyKey(null);
    }
  };

  const confirmLeave = async () => {
    if (!remoteSiteId || leaving) return;
    setLeaving(true);
    setLeaveError(null);
    try {
      try {
        await getServiceClient().leaveSite(remoteSiteId);
      } catch (error) {
        // Already removed: the share is gone either way, so the local copy still goes.
        if (!(error instanceof ServiceError && error.code === 'not_found')) throw error;
      }
      await purgeCloudSite(siteId);
      try {
        await useAccountStore.getState().refreshRemoteSites();
      } catch {
        // The local copy is already gone; the next refresh catches the site list up.
      }
      toast.success(`You left ${siteName}.`);
      navigate('/', { replace: true });
    } catch (error) {
      setLeaveError(serviceErrorMessage(error, LEAVE_ERROR));
      setLeaveOpen(false);
    } finally {
      setLeaving(false);
    }
  };

  if (roleState === 'loading') {
    return (
      <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
        Loading people
      </p>
    );
  }

  if (roleState === 'error') {
    return (
      <div className="space-y-3">
        <p role="alert" className="text-sm text-destructive">
          {roleError ?? PEOPLE_LOAD_ERROR}
        </p>
        <Button
          type="button"
          variant="outline"
          className="rounded-full"
          onClick={() => setRoleReloadKey((key) => key + 1)}
        >
          Try again
        </Button>
      </div>
    );
  }

  if (roleState === 'local') {
    return (
      <div className="space-y-1.5">
        <p className="text-sm font-medium">This site isn&apos;t on Sparktype Cloud</p>
        <p className="text-sm text-muted-foreground">
          Move it to Sparktype Cloud to invite editors to work on it with you.
        </p>
      </div>
    );
  }

  if (roleState === 'editor') {
    return (
      <div className="space-y-4">
        <p className="text-sm text-muted-foreground">
          You&apos;re an editor on this site. You can edit and publish it.
        </p>
        {leaveError ? (
          <p role="alert" className="text-sm text-destructive">
            {leaveError}
          </p>
        ) : null}
        <Button
          type="button"
          variant="destructive"
          className="rounded-full"
          disabled={leaving}
          onClick={() => setLeaveOpen(true)}
        >
          Leave site
        </Button>

        <AlertDialog open={leaveOpen} onOpenChange={setLeaveOpen}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Leave {siteName}?</AlertDialogTitle>
              <AlertDialogDescription>
                You&apos;ll lose access to edit and publish this site. Its copy on this device,
                including changes that haven&apos;t synced, will be removed.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Cancel</AlertDialogCancel>
              <AlertDialogAction
                className="bg-destructive hover:bg-destructive/90"
                disabled={leaving}
                onClick={() => void confirmLeave()}
              >
                Leave site
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </div>
    );
  }

  // Owner view
  return (
    <div className="space-y-8">
      <section aria-labelledby="people-heading" className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="people-heading" className="text-base font-semibold">
            People
          </h2>
          {withMembers ? (
            <span className="text-sm text-muted-foreground">
              {used} of {limit}
            </span>
          ) : null}
        </div>

        <form onSubmit={submitInvite} className="space-y-2" noValidate>
          <Label htmlFor="people-invite-email">Email address</Label>
          <div className="flex flex-wrap items-center gap-2">
            <Input
              id="people-invite-email"
              type="email"
              autoComplete="email"
              placeholder="name@example.com"
              value={inviteEmail}
              className="max-w-sm"
              disabled={atLimit || inviteBusy}
              aria-invalid={inviteError ? true : undefined}
              aria-describedby={inviteError ? 'people-invite-error' : undefined}
              onChange={(event) => {
                setInviteEmail(event.target.value);
                setInviteError(null);
              }}
            />
            <Button
              type="submit"
              className="rounded-full"
              disabled={atLimit || inviteBusy}
            >
              Send invitation
            </Button>
          </div>
          {inviteError ? (
            <p id="people-invite-error" role="alert" className="text-sm text-destructive">
              {inviteError}
            </p>
          ) : null}
          {atLimit ? (
            <p className="text-sm text-muted-foreground">
              This site already has the most editors it can have.
            </p>
          ) : null}
        </form>

        {statusMessage ? (
          <p role="status" className="text-sm text-muted-foreground">
            {statusMessage}
          </p>
        ) : null}
        {actionError ? (
          <p role="alert" className="text-sm text-destructive">
            {actionError}
          </p>
        ) : null}
      </section>

      {members.status === 'loading' || members.status === 'idle' ? (
        <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          Loading editors
        </p>
      ) : null}

      {members.status === 'error' ? (
        <div className="space-y-3">
          <p role="alert" className="text-sm text-destructive">
            {members.message}
          </p>
          {remoteSiteId ? (
            <Button
              type="button"
              variant="outline"
              className="rounded-full"
              onClick={() => void loadMembers(remoteSiteId)}
            >
              Try again
            </Button>
          ) : null}
        </div>
      ) : null}

      {members.status === 'ready' ? (
        members.data.editors.length === 0 && members.data.invites.length === 0 ? (
          <div className="space-y-1.5 rounded-lg border bg-muted/30 px-4 py-6">
            <h3 className="text-sm font-semibold">No editors yet</h3>
            <p className="text-sm text-muted-foreground">
              Invite someone to edit this site. They&apos;ll be able to edit and publish it.
            </p>
          </div>
        ) : (
          <div className="space-y-6">
            {members.data.editors.length > 0 ? (
              <section aria-labelledby="editors-heading" className="space-y-2">
                <h3 id="editors-heading" className="text-sm font-semibold">
                  Editors
                </h3>
                <ul className="divide-y rounded-lg border">
                  {members.data.editors.map((member) => {
                    const added = formatAccountDate(member.addedAt);
                    return (
                      <li
                        key={member.userId}
                        className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"
                      >
                        <div className="min-w-0 flex-1 space-y-0.5">
                          <p className="truncate text-sm font-medium">{member.name}</p>
                          <p className="truncate text-sm text-muted-foreground">{member.email}</p>
                          {added ? (
                            <p className="text-xs text-muted-foreground">Added {added}</p>
                          ) : null}
                        </div>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className="rounded-full"
                          disabled={busyKey !== null}
                          aria-label={`Remove ${member.name}`}
                          onClick={() => setRemoveTarget(member)}
                        >
                          Remove
                        </Button>
                      </li>
                    );
                  })}
                </ul>
              </section>
            ) : null}

            {members.data.invites.length > 0 ? (
              <section aria-labelledby="invites-heading" className="space-y-2">
                <h3 id="invites-heading" className="text-sm font-semibold">
                  Pending invitations
                </h3>
                <ul className="divide-y rounded-lg border">
                  {members.data.invites.map((invite) => {
                    const sent = formatAccountDate(invite.sentAt);
                    const expires = formatAccountDate(invite.expiresAt);
                    return (
                      <li
                        key={invite.id}
                        className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"
                      >
                        <div className="min-w-0 flex-1 space-y-0.5">
                          <p className="truncate text-sm font-medium">{invite.email}</p>
                          {sent ? (
                            <p className="text-xs text-muted-foreground">Sent {sent}</p>
                          ) : null}
                          {expires ? (
                            <p className="text-xs text-muted-foreground">Expires {expires}</p>
                          ) : null}
                        </div>
                        <div className="flex flex-wrap gap-2">
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            className="rounded-full"
                            disabled={busyKey !== null}
                            aria-label={`Resend invitation for ${invite.email}`}
                            onClick={() => void resendInvite(invite)}
                          >
                            Resend
                          </Button>
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            className="rounded-full"
                            disabled={busyKey !== null}
                            aria-label={`Cancel invitation for ${invite.email}`}
                            onClick={() => void cancelInvite(invite)}
                          >
                            Cancel invite
                          </Button>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </section>
            ) : null}
          </div>
        )
      ) : null}

      <AlertDialog
        open={removeTarget !== null}
        onOpenChange={(open) => {
          if (!open) setRemoveTarget(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remove {removeTarget?.name}?</AlertDialogTitle>
            <AlertDialogDescription>
              They&apos;ll lose access to edit and publish {siteName} straight away.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive hover:bg-destructive/90"
              disabled={busyKey !== null}
              onClick={() => void confirmRemove()}
            >
              Remove
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
