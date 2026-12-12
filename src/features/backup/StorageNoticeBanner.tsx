// src/features/backup/StorageNoticeBanner.tsx

import { Archive, X } from 'lucide-react';
import { Button } from '@/core/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/core/components/ui/dropdown-menu';
import { snoozeReminders } from '@/core/services/backup/reminderSettings';
import { useBackupExport } from './useBackupExport';
import { useStorageNotice } from './useStorageNotice';

export interface StorageNoticeSite {
  siteId: string;
  title: string;
}

interface StorageNoticeBannerProps {
  /** The sites that only live on this device. Nothing shows when there are none. */
  sites: StorageNoticeSite[];
  now?: () => number;
}

/** A slim strip under the header for sites that only live in this browser. */
export default function StorageNoticeBanner({ sites, now = Date.now }: StorageNoticeBannerProps) {
  const show = useStorageNotice(now);
  const exportBackup = useBackupExport();
  if (!show || sites.length === 0) return null;

  return (
    <aside
      aria-label="Backup reminder"
      className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b bg-muted/40 px-4 py-2 text-sm text-muted-foreground"
    >
      <p>Your browser may clear data stored on this device. Back up your local sites.</p>

      <div className="flex items-center gap-1">
        {sites.length === 1 ? (
          <Button size="sm" variant="outline" onClick={() => void exportBackup(sites[0].siteId)}>
            <Archive className="mr-2 h-4 w-4" aria-hidden="true" />
            Back up site
          </Button>
        ) : (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button size="sm" variant="outline">
                <Archive className="mr-2 h-4 w-4" aria-hidden="true" />
                Back up a site
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              {sites.map((site) => (
                <DropdownMenuItem key={site.siteId} onSelect={() => void exportBackup(site.siteId)}>
                  {site.title}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        )}
        <Button
          size="icon"
          variant="ghost"
          className="h-8 w-8"
          aria-label="Remind me tomorrow"
          onClick={() => snoozeReminders(now())}
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </Button>
      </div>
    </aside>
  );
}
