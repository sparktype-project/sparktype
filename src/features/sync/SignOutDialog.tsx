/**
 * The dialog `useSignOut` opens when signing out would lose changes that have not synced, and the
 * one the delete flow opens for the same reason.
 *
 * Signing out removes the account's cloud sites from this device, so a site with unsynced changes
 * or an open conflict would lose work. The dialog offers to sync them first, to discard the
 * changes (behind a second confirmation), or to cancel. A failed sync keeps the dialog open and
 * keeps the site listed with the reason. Offline, only discard and cancel remain.
 *
 * `action` changes the wording, not the steps. Saying "sign out" while the person is deleting
 * their account would misdescribe the button that erases it.
 */
import { useState } from 'react';
import { Button } from '@/core/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/core/components/ui/dialog';
import type { UnsyncedSite } from '@/core/services/sync/accountStore';

type Step = 'choose' | 'confirm-discard';

/** What the person is about to do, so the copy names it. */
export type SignOutDialogAction = 'sign-out' | 'delete-account';

function siteCountText(count: number): string {
  return count === 1 ? '1 site has' : `${count} sites have`;
}

interface ActionCopy {
  title: string;
  online(count: number): string;
  offline(count: number): string;
  discard: string;
  confirmDiscard: string;
}

const COPY: Record<SignOutDialogAction, ActionCopy> = {
  'sign-out': {
    title: "Changes haven't synced",
    online: (count) =>
      `${siteCountText(count)} changes that haven't synced. Sync them before you sign out, or discard the changes.`,
    offline: (count) =>
      `${siteCountText(count)} changes that haven't synced. Sync isn't possible while you're offline. Discard the changes to sign out, or cancel.`,
    discard: 'Discard changes and sign out',
    confirmDiscard: 'Discard and sign out',
  },
  'delete-account': {
    title: 'Delete account',
    online: (count) =>
      `${siteCountText(count)} changes that haven't synced. Sync them before you delete your account, or discard the changes.`,
    offline: (count) =>
      `${siteCountText(count)} changes that haven't synced. Sync isn't possible while you're offline. Discard the changes to delete your account, or cancel.`,
    discard: 'Discard changes and delete account',
    confirmDiscard: 'Discard and delete account',
  },
};

interface SignOutDialogProps {
  sites: UnsyncedSite[];
  /** Why a site is still listed after a sync attempt, by site id. */
  reasons: Record<string, string>;
  online: boolean;
  syncing: boolean;
  /** What the person is doing; the steps are the same either way. */
  action?: SignOutDialogAction;
  onSync(): void;
  onDiscard(): void;
  onCancel(): void;
}

export function SignOutDialog({
  sites,
  reasons,
  online,
  syncing,
  action = 'sign-out',
  onSync,
  onDiscard,
  onCancel,
}: SignOutDialogProps) {
  const [step, setStep] = useState<Step>('choose');
  const copy = COPY[action];
  const list = (
    <ul className="space-y-1 text-sm">
      {sites.map((site) => (
        <li key={site.siteId}>
          <span className="font-medium">{site.name}</span>
          {reasons[site.siteId] ? (
            <span className="text-muted-foreground"> · {reasons[site.siteId]}</span>
          ) : null}
        </li>
      ))}
    </ul>
  );

  return (
    <Dialog open onOpenChange={(open) => (!open && !syncing ? onCancel() : undefined)}>
      <DialogContent>
        {step === 'choose' ? (
          <>
            <DialogHeader>
              <DialogTitle>{copy.title}</DialogTitle>
              <DialogDescription>
                {online ? copy.online(sites.length) : copy.offline(sites.length)}
              </DialogDescription>
            </DialogHeader>
            {list}
            <DialogFooter>
              <Button type="button" variant="outline" disabled={syncing} onClick={onCancel}>
                Cancel
              </Button>
              <Button
                type="button"
                variant="destructive"
                disabled={syncing}
                onClick={() => setStep('confirm-discard')}
              >
                {copy.discard}
              </Button>
              {online ? (
                <Button type="button" disabled={syncing} onClick={onSync}>
                  {syncing ? 'Syncing' : 'Sync now'}
                </Button>
              ) : null}
            </DialogFooter>
          </>
        ) : (
          <>
            <DialogHeader>
              <DialogTitle>Discard changes?</DialogTitle>
              <DialogDescription>
                The changes below only exist on this device. If you discard them, they&apos;re lost
                for good.
              </DialogDescription>
            </DialogHeader>
            {list}
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setStep('choose')}>
                Go back
              </Button>
              <Button type="button" variant="destructive" onClick={onDiscard}>
                {copy.confirmDiscard}
              </Button>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
