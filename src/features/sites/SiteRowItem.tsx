/**
 * One row in the sites table: name, address, status, sync chip, updated text and actions.
 *
 * The row is presentational. Every action is computed on the row model already; this component
 * only decides how each one looks and calls back. The status is always a word plus a dot, never a
 * colour on its own.
 */
import {
  Cloud,
  CloudUpload,
  Download,
  ExternalLink,
  Globe,
  MoreHorizontal,
  Power,
  Settings,
  Trash2,
  Archive,
} from 'lucide-react';
import { Button } from '@/core/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/core/components/ui/dropdown-menu';
import { cn } from '@/core/libraries/utils';
import type { SiteRow, SiteRowStatusTone } from './siteRows';

const TONE_DOT: Record<SiteRowStatusTone, string> = {
  live: 'bg-emerald-500',
  progress: 'bg-amber-500',
  neutral: 'border border-muted-foreground bg-transparent',
  error: 'bg-destructive',
  offline: 'bg-muted-foreground',
};

export interface SiteRowItemProps {
  row: SiteRow;
  /** The Status column is only in the table when at least one row is a cloud row. */
  showStatus: boolean;
  onOpen(row: SiteRow): void;
  onOpenRemote(row: SiteRow): void;
  onVisit(row: SiteRow): void;
  onSettings(row: SiteRow): void;
  onDownloadLocalCopy(row: SiteRow): void;
  onMoveToCloud(row: SiteRow): void;
  onExport(row: SiteRow): void;
  onDelete(row: SiteRow): void;
  onTakeOnline(row: SiteRow): void;
  onTakeOffline(row: SiteRow): void;
  onFixBilling(): void;
}

export function SiteRowItem({
  row,
  showStatus,
  onOpen,
  onOpenRemote,
  onVisit,
  onSettings,
  onDownloadLocalCopy,
  onMoveToCloud,
  onExport,
  onDelete,
  onTakeOnline,
  onTakeOffline,
  onFixBilling,
}: SiteRowItemProps) {
  const handleOpen = () => {
    if (row.kind === 'cloud-remote-only') onOpenRemote(row);
    else onOpen(row);
  };

  return (
    <tr className="border-b last:border-b-0 hover:bg-muted/40">
      <td className="p-2 align-middle whitespace-normal">
        <div className="flex min-w-0 flex-col">
          <div className="flex min-w-0 items-center gap-1.5">
            <span className="min-w-0 truncate font-medium" title={row.name}>
              {row.name}
            </span>
            {row.kind !== 'local' ? (
              <Cloud
                className="h-3.5 w-3.5 shrink-0 text-muted-foreground"
                aria-label="Cloud site"
                role="img"
              />
            ) : null}
          </div>

          {row.address ? (
            <a
              href={row.address.href}
              target="_blank"
              rel="noopener noreferrer"
              title={row.address.label}
              className="inline-flex min-w-0 items-center gap-1 truncate text-xs text-muted-foreground hover:text-foreground hover:underline"
            >
              <span className="truncate">{row.address.label}</span>
              <ExternalLink className="h-3 w-3 shrink-0" aria-hidden="true" />
            </a>
          ) : row.subline ? (
            <span className="truncate text-xs text-muted-foreground" title={row.subline}>
              {row.subline}
            </span>
          ) : null}
        </div>
      </td>

      {showStatus ? (
        <td className="p-2 align-middle whitespace-normal">
          {row.status ? (
            <div className="flex flex-col gap-0.5">
              <span className="flex items-center gap-2 text-sm">
                <span
                  className={cn('h-2 w-2 shrink-0 rounded-full', TONE_DOT[row.status.tone])}
                  aria-hidden="true"
                />
                <span>{row.status.label}</span>
              </span>
              {row.status.note ? (
                <span className="pl-4 text-xs text-muted-foreground">{row.status.note}</span>
              ) : null}
              {row.status.label === 'Offline' ? (
                <button
                  type="button"
                  className="w-fit pl-4 text-left text-xs font-medium text-emerald-700 hover:underline dark:text-emerald-400"
                  onClick={() => onTakeOnline(row)}
                >
                  Take site online
                </button>
              ) : null}
              {row.status.label === 'Suspended' ? (
                <button
                  type="button"
                  className="w-fit pl-4 text-left text-xs font-medium text-destructive hover:underline"
                  onClick={onFixBilling}
                >
                  Fix billing
                </button>
              ) : null}
              {row.sync ? (
                <span
                  className={cn(
                    'pl-4 text-xs',
                    row.sync.tone === 'error'
                      ? 'text-destructive'
                      : 'text-amber-600 dark:text-amber-400',
                  )}
                >
                  {row.sync.label}
                </span>
              ) : null}
            </div>
          ) : row.sync ? (
            <span
              className={cn(
                'text-xs',
                row.sync.tone === 'error'
                  ? 'text-destructive'
                  : 'text-amber-600 dark:text-amber-400',
              )}
            >
              {row.sync.label}
            </span>
          ) : null}
        </td>
      ) : null}

      <td className="p-2 align-middle text-xs text-muted-foreground whitespace-normal">
        {row.updatedText}
      </td>

      <td className="p-2 align-middle">
        <div className="flex items-center justify-end gap-1">
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="min-h-6 rounded-full"
            onClick={handleOpen}
          >
            Open
          </Button>

          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="h-8 w-8"
                aria-label={`More actions for ${row.name}`}
              >
                <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="min-w-56">
              {row.actions.settings ? (
                <DropdownMenuItem onSelect={() => onSettings(row)}>
                  <Settings className="h-4 w-4" aria-hidden="true" />
                  Settings
                </DropdownMenuItem>
              ) : null}

              {row.actions.takeOnline ? (
                <DropdownMenuItem onSelect={() => onTakeOnline(row)}>
                  <Globe className="h-4 w-4" aria-hidden="true" />
                  Take site online
                </DropdownMenuItem>
              ) : null}

              {row.actions.takeOffline ? (
                <DropdownMenuItem onSelect={() => onTakeOffline(row)}>
                  <Power className="h-4 w-4" aria-hidden="true" />
                  Take site offline
                </DropdownMenuItem>
              ) : null}

              {row.actions.visit && row.address ? (
                <DropdownMenuItem onSelect={() => onVisit(row)}>
                  <ExternalLink className="h-4 w-4" aria-hidden="true" />
                  Visit {row.address.label}
                </DropdownMenuItem>
              ) : null}

              {row.actions.downloadLocalCopy ? (
                <DropdownMenuItem onSelect={() => onDownloadLocalCopy(row)}>
                  <Download className="h-4 w-4" aria-hidden="true" />
                  Download a local copy
                </DropdownMenuItem>
              ) : null}

              {row.actions.moveToCloud ? (
                <DropdownMenuItem onSelect={() => onMoveToCloud(row)}>
                  <CloudUpload className="h-4 w-4" aria-hidden="true" />
                  Move to Sparktype Cloud
                </DropdownMenuItem>
              ) : null}

              {row.actions.export ? (
                <DropdownMenuItem onSelect={() => onExport(row)}>
                  <Archive className="h-4 w-4" aria-hidden="true" />
                  Export
                </DropdownMenuItem>
              ) : null}

              {row.actions.delete ? (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem variant="destructive" onSelect={() => onDelete(row)}>
                    <Trash2 className="h-4 w-4" aria-hidden="true" />
                    Delete
                  </DropdownMenuItem>
                </>
              ) : null}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </td>
    </tr>
  );
}
