/**
 * Open a cloud site that is not on this device yet: download it into this browser first, then
 * open it. The download only happens once per device; afterwards the site is a normal local copy
 * that stays in sync.
 *
 * Cancel closes the dialog and ignores the download's result. The engine cannot abort a pull, so
 * a completion that arrives after closing is discarded and never navigates or shows an error.
 */
import { useEffect, useRef, useState } from 'react';
import { Button } from '@/core/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/core/components/ui/dialog';
import { ServiceError } from '@/core/services/sync/serviceClient';
import { usePublicConfig } from '@/core/services/sync/usePublicConfig';
import { LocalSiteExistsError } from '@/core/services/sync/syncEngine';
import { getSyncEngine } from '@/features/sync/engineInstance';
import { CloudComingSoon } from '@/features/sync/CloudComingSoon';
import { SignInDialog } from '@/features/sync/SignInDialog';
import { rememberLastSignInEmail } from './useSignInResume';

export interface OpenCloudSiteRemoteSite {
  id: string;
  name: string;
}

interface OpenCloudSiteDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  remoteSite: OpenCloudSiteRemoteSite | null;
  onOpened(siteId: string): void;
}

type OpenState = 'downloading' | 'unauthorized' | 'error';

interface Progress {
  done: number;
  total: number;
}

export function OpenCloudSiteDialog({
  open,
  onOpenChange,
  remoteSite,
  onOpened,
}: OpenCloudSiteDialogProps) {
  const [state, setState] = useState<OpenState>('downloading');
  const [progress, setProgress] = useState<Progress>({ done: 0, total: 0 });
  const [isSignInOpen, setIsSignInOpen] = useState(false);
  const [retryKey, setRetryKey] = useState(0);
  const { signUp } = usePublicConfig();

  // Every download owns one attempt number. Closing or retrying bumps it, so a promise that
  // settles later can see it no longer owns the dialog and does nothing.
  const attemptRef = useRef(0);
  const onOpenedRef = useRef(onOpened);
  const onOpenChangeRef = useRef(onOpenChange);

  useEffect(() => {
    onOpenedRef.current = onOpened;
  }, [onOpened]);

  useEffect(() => {
    onOpenChangeRef.current = onOpenChange;
  }, [onOpenChange]);

  const remoteId = remoteSite?.id ?? null;

  useEffect(() => {
    if (!open || !remoteId) return;

    const attempt = ++attemptRef.current;
    const isCurrent = () => attempt === attemptRef.current;

    setState('downloading');
    setProgress({ done: 0, total: 0 });
    setIsSignInOpen(false);

    const run = async () => {
      try {
        const { siteId } = await getSyncEngine().openRemote(remoteId, {
          onProgress: (next) => {
            if (isCurrent()) setProgress(next);
          },
        });

        if (!isCurrent()) return;
        onOpenedRef.current(siteId);
        onOpenChangeRef.current(false);
      } catch (error) {
        if (!isCurrent()) return;

        if (error instanceof LocalSiteExistsError) {
          // The site is already here (for example because another tab opened it while this
          // dialog was open). Treat that as success and open the existing local site.
          onOpenedRef.current(error.siteId);
          onOpenChangeRef.current(false);
          return;
        }

        if (error instanceof ServiceError && error.code === 'unauthorized') {
          setState('unauthorized');
          return;
        }

        // Offline and every other failure read the same: the site did not download.
        setState('error');
      }
    };

    void run();

    return () => {
      attemptRef.current += 1;
    };
  }, [open, remoteId, retryKey]);

  if (!remoteSite) return null;

  const cancel = () => {
    // Invalidate the in-flight attempt before asking the parent to close: the engine cannot
    // abort a pull, so its late completion must be ignored.
    attemptRef.current += 1;
    onOpenChangeRef.current(false);
  };

  const inviteOnly = signUp === 'invite' && state === 'unauthorized';
  const title = inviteOnly
    ? 'Sparktype Cloud is coming soon'
    : state === 'unauthorized'
      ? 'Sign in to open this site'
      : state === 'error'
        ? `Couldn't download ${remoteSite.name}`
        : `Downloading ${remoteSite.name}`;
  const total = Math.max(progress.total, 0);
  const done = progress.total > 0 ? Math.min(progress.done, progress.total) : 0;
  const percentage = total > 0 ? Math.round((done / total) * 100) : 0;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          {state === 'unauthorized' && !inviteOnly ? (
            <DialogDescription>
              This site is in your Sparktype Cloud account. Sign in to download it to this device.
            </DialogDescription>
          ) : null}
        </DialogHeader>

        {state === 'downloading' && (
          <div className="space-y-3">
            <div
              role="progressbar"
              aria-label={`Downloading ${remoteSite.name}`}
              aria-valuemin={0}
              aria-valuemax={total || 1}
              aria-valuenow={done}
              aria-valuetext={`${done} of ${total} files`}
              className="h-2 w-full overflow-hidden rounded-full bg-muted"
            >
              <div
                className="h-full rounded-full bg-primary transition-[width]"
                style={{ width: `${percentage}%` }}
              />
            </div>
            <p className="text-sm text-muted-foreground">
              So you can edit it on this device. {done} of {total} files.
            </p>
            <p className="text-xs text-muted-foreground">
              This only happens the first time you open it here.
            </p>
          </div>
        )}

        {state === 'unauthorized' && inviteOnly && (
          <CloudComingSoon
            showHeading={false}
            onHaveInvite={() => setIsSignInOpen(true)}
          />
        )}

        {state === 'unauthorized' && !inviteOnly && (
          <div className="space-y-3">
            <Button type="button" onClick={() => setIsSignInOpen(true)}>
              Sign in
            </Button>
          </div>
        )}

        {state === 'error' && (
          <p role="alert" className="text-sm text-destructive">
            We couldn&apos;t download {remoteSite.name}. Check your connection and try again.
          </p>
        )}

        {state === 'downloading' ? (
          <DialogFooter>
            <Button type="button" variant="outline" onClick={cancel}>
              Cancel
            </Button>
          </DialogFooter>
        ) : state === 'unauthorized' ? (
          <DialogFooter>
            <Button type="button" variant="outline" onClick={cancel}>
              Cancel
            </Button>
          </DialogFooter>
        ) : (
          <DialogFooter>
            <Button type="button" variant="outline" onClick={cancel}>
              Cancel
            </Button>
            <Button type="button" onClick={() => setRetryKey((key) => key + 1)}>
              Try again
            </Button>
          </DialogFooter>
        )}

        <SignInDialog
          open={isSignInOpen}
          onOpenChange={setIsSignInOpen}
          reason="default"
          openToSignIn
          onSent={rememberLastSignInEmail}
        />
      </DialogContent>
    </Dialog>
  );
}
