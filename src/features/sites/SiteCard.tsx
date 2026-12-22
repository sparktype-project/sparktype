/**
 * One site on the sites page: thumbnail, name, address or page count, status and a menu.
 *
 * Presentational. Every action is already on the row model; this only decides how each looks and
 * calls back. The name is the card's main control (it stretches over the whole card); the menu,
 * address and Fix billing sit above it. Status is always a word beside a dot, never colour alone.
 */
import {
  Archive,
  Cloud,
  CloudUpload,
  Download,
  ExternalLink,
  Globe,
  Image as ImageIcon,
  Laptop,
  MoreHorizontal,
  Power,
  Settings,
  SquarePen,
  Trash2,
  TriangleAlert,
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
import { useSiteThumbnail } from './useSiteThumbnail';

const TONE_DOT: Record<SiteRowStatusTone, string> = {
  live: 'bg-emerald-500',
  progress: 'bg-amber-500',
  neutral: 'border border-muted-foreground bg-transparent',
  error: 'bg-destructive',
  offline: 'bg-muted-foreground',
};

export interface SiteCardActions {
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

export interface SiteCardProps extends SiteCardActions {
  row: SiteRow;
  /** Show the cloud or laptop badge; the All sites view mixes both kinds. */
  showOrigin: boolean;
}

export function SiteCard({
  row,
  showOrigin,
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
}: SiteCardProps) {
  const thumbnailUrl = useSiteThumbnail(row.localSiteId);
  const isCloud = row.kind !== 'local';
  const isEditor = row.role === 'editor';
  const suspended = !isEditor && row.status?.label === 'Suspended';
  const showStatus = row.status !== undefined && !(isEditor && row.status.label === 'Suspended');
  const showAddress = !isEditor && row.address !== undefined;
  const sharedLabel = isEditor
    ? row.ownerName
      ? `Shared by ${row.ownerName}`
      : 'Shared with you'
    : null;
  const handleOpen = () => (row.kind === 'cloud-remote-only' ? onOpenRemote(row) : onOpen(row));

  return (
    <div className="relative flex flex-col overflow-hidden rounded-lg border bg-background transition-shadow has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring hover:shadow-sm">
      <div className={cn('relative aspect-[4/3] bg-muted', suspended && 'opacity-60')}>
        {thumbnailUrl ? (
          <img src={thumbnailUrl} alt="" className="h-full w-full object-cover object-top" />
        ) : (
          <div data-testid="thumbnail-placeholder" className="flex h-full w-full items-center justify-center">
            <ImageIcon className="h-8 w-8 text-muted-foreground/50" aria-hidden="true" />
          </div>
        )}
      </div>

      {showStatus && row.status ? (
        <span className="absolute left-2 top-2 flex items-center gap-1.5 rounded-full bg-background px-2.5 py-0.5 text-xs font-medium shadow-sm">
          <span className={cn('h-2 w-2 shrink-0 rounded-full', TONE_DOT[row.status.tone])} aria-hidden="true" />
          <span className={cn(suspended && 'text-destructive')}>{row.status.label}</span>
        </span>
      ) : null}

      {showOrigin ? (
        <span
          role="img"
          aria-label={isCloud ? 'Sparktype Cloud' : 'On this device'}
          className="absolute right-2 top-2 flex h-7 w-7 items-center justify-center rounded-full bg-background shadow-sm"
        >
          {isCloud ? (
            <Cloud className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
          ) : (
            <Laptop className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
          )}
        </span>
      ) : null}

      <div className="flex items-start gap-2 border-t py-3 pl-3.5 pr-2">
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <h3 className="min-w-0">
            <button
              type="button"
              onClick={handleOpen}
              title={row.name}
              className="line-clamp-2 text-left text-[15px] font-semibold outline-none after:absolute after:inset-0 after:content-['']"
            >
              {row.name}
            </button>
          </h3>

          {sharedLabel ? (
            <span className="truncate text-[13px] text-muted-foreground">{sharedLabel}</span>
          ) : null}

          {showAddress && row.address ? (
            <a
              href={row.address.href}
              target="_blank"
              rel="noopener noreferrer"
              title={row.address.label}
              className="relative z-10 inline-flex min-h-6 w-fit max-w-full min-w-0 items-center gap-1 truncate text-[13px] text-muted-foreground hover:text-foreground hover:underline"
            >
              <span className="truncate">{row.address.label}</span>
              <ExternalLink className="h-3 w-3 shrink-0" aria-hidden="true" />
            </a>
          ) : row.subline ? (
            <span className="truncate text-[13px] text-muted-foreground">{row.subline}</span>
          ) : null}

          {showStatus && row.status?.note ? (
            <span className={cn('text-[13px]', row.status.tone === 'error' ? 'text-destructive' : 'text-muted-foreground')}>
              {row.status.note}
            </span>
          ) : null}
          {row.updatedText ? <span className="text-[13px] text-muted-foreground">{row.updatedText}</span> : null}

          {row.sync ? (
            <span
              className={cn(
                'flex items-center gap-1.5 text-[13px] font-medium',
                row.sync.tone === 'error' ? 'text-destructive' : 'text-amber-700 dark:text-amber-400',
              )}
            >
              <TriangleAlert className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              {row.sync.label}
            </span>
          ) : null}

          {suspended ? (
            <button
              type="button"
              onClick={onFixBilling}
              className="relative z-10 mt-1 min-h-6 w-fit text-left text-[13px] font-medium text-destructive hover:underline"
            >
              Fix billing
            </button>
          ) : null}
        </div>

        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="relative z-10 h-8 w-8 shrink-0 max-md:size-11 pointer-coarse:size-11"
              aria-label={`Actions for ${row.name}`}
            >
              <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="min-w-56">
            {row.actions.open ? (
              <DropdownMenuItem onSelect={handleOpen}>
                <SquarePen className="h-4 w-4" aria-hidden="true" />
                Edit site
              </DropdownMenuItem>
            ) : null}
            {!isEditor && row.actions.visit && row.address ? (
              <DropdownMenuItem onSelect={() => onVisit(row)}>
                <ExternalLink className="h-4 w-4" aria-hidden="true" />
                Visit site
              </DropdownMenuItem>
            ) : null}
            {row.actions.settings ? (
              <DropdownMenuItem onSelect={() => onSettings(row)}>
                <Settings className="h-4 w-4" aria-hidden="true" />
                Site settings
              </DropdownMenuItem>
            ) : null}
            {!isEditor && row.actions.takeOnline ? (
              <DropdownMenuItem onSelect={() => onTakeOnline(row)}>
                <Globe className="h-4 w-4" aria-hidden="true" />
                Go live
              </DropdownMenuItem>
            ) : null}
            {!isEditor && row.actions.takeOffline ? (
              <DropdownMenuItem onSelect={() => onTakeOffline(row)}>
                <Power className="h-4 w-4" aria-hidden="true" />
                Unpublish site
              </DropdownMenuItem>
            ) : null}
            {!isEditor && row.actions.downloadLocalCopy ? (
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
                Back up site
              </DropdownMenuItem>
            ) : null}
            {!isEditor && row.actions.delete ? (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuItem variant="destructive" onSelect={() => onDelete(row)}>
                  <Trash2 className="h-4 w-4" aria-hidden="true" />
                  Delete site
                </DropdownMenuItem>
              </>
            ) : null}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </div>
  );
}
