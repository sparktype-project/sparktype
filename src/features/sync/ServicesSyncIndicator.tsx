/**
 * The Sparktype Services status in the editor header: a small icon and short label for the
 * site on screen. It renders nothing for a site that has no sync status (not connected).
 *
 * Conflict and signed-out are actions rather than links: they open the dialog that fixes the
 * problem. The other statuses link to the site's sync settings. Status is always carried by
 * the text, never by colour alone.
 */
import { useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  CloudOff,
  LogOut,
  RefreshCw,
  Unplug,
} from 'lucide-react';
import { Button } from '@/core/components/ui/button';
import { useAccountStore } from '@/core/services/sync/accountStore';
import { useServicesSyncStore } from '@/core/services/sync/servicesSyncStore';
import type { SyncStatus } from '@/core/services/sync/syncState';
import { ConflictDialog } from './ConflictDialog';
import { SignInDialog } from './SignInDialog';

const LABELS: Record<SyncStatus, string> = {
  synced: 'Synced',
  syncing: 'Syncing',
  offline: 'Offline',
  conflict: 'Conflict',
  'signed-out': 'Signed out',
  disconnected: 'Disconnected',
  blocked: 'Accept the terms',
  error: 'Sync failed',
};

const ICONS: Record<
  SyncStatus,
  { Icon: typeof CheckCircle2; className: string }
> = {
  synced: { Icon: CheckCircle2, className: 'text-green-600 dark:text-green-400' },
  syncing: { Icon: RefreshCw, className: 'animate-spin text-muted-foreground' },
  offline: { Icon: CloudOff, className: 'text-yellow-600 dark:text-yellow-400' },
  conflict: { Icon: AlertTriangle, className: 'text-orange-600 dark:text-orange-400' },
  'signed-out': { Icon: LogOut, className: 'text-muted-foreground' },
  disconnected: { Icon: Unplug, className: 'text-muted-foreground' },
  blocked: { Icon: AlertTriangle, className: 'text-amber-600 dark:text-amber-400' },
  error: { Icon: AlertCircle, className: 'text-destructive' },
};

interface ServicesSyncIndicatorProps {
  siteId: string;
}

export function ServicesSyncIndicator({ siteId }: ServicesSyncIndicatorProps) {
  const entry = useServicesSyncStore((state) => state.statuses[siteId]);
  const [isConflictOpen, setIsConflictOpen] = useState(false);
  const [isSignInOpen, setIsSignInOpen] = useState(false);

  if (!entry) return null;

  const label = LABELS[entry.status];
  const { Icon, className } = ICONS[entry.status];
  const content = (
    <>
      <Icon className={`h-3.5 w-3.5 ${className}`} aria-hidden="true" />
      <span>{label}</span>
    </>
  );

  let indicator: ReactNode;

  if (entry.status === 'conflict') {
    indicator = (
      <Button
        type="button"
        variant="ghost"
        size="sm"
        className="h-7 gap-1 px-2 text-xs"
        onClick={() => setIsConflictOpen(true)}
      >
        {content}
      </Button>
    );
  } else if (entry.status === 'blocked') {
    // The sync is waiting for the person: opening the dialog is their own action, so it may
    // interrupt here, where they asked for it.
    indicator = (
      <Button
        type="button"
        variant="ghost"
        size="sm"
        className="h-7 gap-1 px-2 text-xs"
        onClick={() => useAccountStore.getState().openTermsDialog()}
      >
        {content}
      </Button>
    );
  } else if (entry.status === 'signed-out') {
    indicator = (
      <Button
        type="button"
        variant="ghost"
        size="sm"
        className="h-7 gap-1 px-2 text-xs"
        onClick={() => setIsSignInOpen(true)}
      >
        {content}
      </Button>
    );
  } else {
    indicator = (
      <Link
        to={`/sites/${siteId}/settings/publishing`}
        className="flex items-center gap-1 rounded px-1 text-xs text-muted-foreground hover:text-foreground"
        title={`Sparktype Services sync: ${label}`}
      >
        {content}
      </Link>
    );
  }

  return (
    <>
      {indicator}
      {/* The dialog stays mounted once opened: a sync cycle publishes `syncing` while it is
          open, which would otherwise unmount it and throw away the person's choices. */}
      <ConflictDialog siteId={siteId} open={isConflictOpen} onOpenChange={setIsConflictOpen} />
      <SignInDialog open={isSignInOpen} onOpenChange={setIsSignInOpen} />
    </>
  );
}
