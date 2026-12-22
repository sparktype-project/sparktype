/**
 * The site status badge in the site shell header: Online, Offline or Suspended.
 *
 * A local site has no badge. A cloud site's badge opens a popover with its address and the one
 * action that changes the whole site's visibility. Online and offline are the owner's choice;
 * suspended comes from billing and wins.
 */
import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button } from '@/core/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/core/components/ui/popover';
import { useFixBilling } from '@/features/sites/BillingBanner';
import { useSiteOnlineState } from '@/features/sites/useSiteOnlineState';
import { useTakeSiteOffline } from '@/features/sites/TakeSiteOfflineDialog';
import { sitePublishPath } from '@/features/publishing/routes';
import { cn } from '@/core/libraries/utils';

type SiteStatus = 'online' | 'offline' | 'suspended';

const STATUS_LABEL: Record<SiteStatus, string> = {
  online: 'Live',
  offline: 'Unpublished',
  suspended: 'Suspended',
};

const STATUS_DOT: Record<SiteStatus, string> = {
  online: 'bg-emerald-500',
  offline: 'bg-muted-foreground',
  suspended: 'bg-destructive',
};

/** The address as a person reads it: no protocol and no trailing slash. */
function addressLabel(url: string | null): string | null {
  if (!url) return null;
  try {
    const parsed = new URL(url);
    const label = `${parsed.host}${parsed.pathname}`.replace(/\/+$/, '');
    return label || null;
  } catch {
    return null;
  }
}

export interface SiteStatusBadgeProps {
  siteId: string;
}

export function SiteStatusBadge({ siteId }: SiteStatusBadgeProps) {
  const state = useSiteOnlineState(siteId);
  const navigate = useNavigate();
  const fixBilling = useFixBilling();
  const { requestTakeOffline, takeOfflineDialog } = useTakeSiteOffline();
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 2_000);
    return () => clearTimeout(timer);
  }, [copied]);

  const handleCopy = useCallback(async () => {
    if (!state.siteUrl || !navigator.clipboard) return;
    try {
      await navigator.clipboard.writeText(state.siteUrl);
      setCopied(true);
    } catch {
      // A blocked clipboard changes nothing on screen; the address is still there to select.
    }
  }, [state.siteUrl]);

  if (state.kind !== 'cloud') return null;

  // An editor cannot switch the site's online state, and the owner's address, billing and
  // suspension are the owner's business: show the live state as plain text only.
  if (state.role === 'editor') {
    if (state.suspended) return null;
    const online = state.online;
    return (
      <span className="flex items-center gap-1.5 px-2 text-sm font-medium text-muted-foreground">
        <span
          className={cn('h-2 w-2 shrink-0 rounded-full', online ? 'bg-emerald-500' : 'bg-muted-foreground')}
          aria-hidden="true"
        />
        {online ? 'Live' : 'Unpublished'}
      </span>
    );
  }

  const status: SiteStatus = state.suspended ? 'suspended' : state.online ? 'online' : 'offline';
  const label = STATUS_LABEL[status];
  const address = addressLabel(state.siteUrl);

  const heading = (
    <p
      className={cn(
        'flex items-center gap-2 text-sm font-semibold',
        status === 'suspended' ? 'text-destructive' : 'text-foreground',
      )}
    >
      <span
        className={cn('h-2 w-2 shrink-0 rounded-full', STATUS_DOT[status])}
        aria-hidden="true"
      />
      {status === 'suspended'
        ? 'Your site is suspended'
        : status === 'online'
          ? 'Your site is live'
          : 'Your site is unpublished'}
    </p>
  );

  return (
    <>
      <Popover>
        <PopoverTrigger asChild>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="gap-1.5 px-2"
            aria-label={`Site status: ${label}`}
          >
            <span
              className={cn('h-2 w-2 shrink-0 rounded-full', STATUS_DOT[status])}
              aria-hidden="true"
            />
            <span className={status === 'suspended' ? 'text-destructive' : undefined}>
              {label}
            </span>
          </Button>
        </PopoverTrigger>

        <PopoverContent align="end" className="w-72 space-y-3">
          {heading}

          {status === 'offline' ? (
            <>
              <p className="text-sm text-muted-foreground">
                Visitors see an unpublished notice. Pages you publish go live once the site is live.
              </p>
              {address ? <p className="text-sm text-foreground">{address}</p> : null}
              <Button
                type="button"
                className="w-full rounded-full"
                onClick={() => navigate(sitePublishPath(siteId))}
              >
                Go live
              </Button>
            </>
          ) : null}

          {status === 'online' ? (
            <>
              <p className="text-sm text-muted-foreground">
                {state.goingOnline
                  ? 'It can take a minute to show up everywhere.'
                  : 'Visitors can see your published pages. Your changes go live within seconds.'}
              </p>
              {address ? <p className="text-sm text-foreground">{address}</p> : null}
              {address ? (
                <Button
                  type="button"
                  variant="outline"
                  className="w-full rounded-full"
                  onClick={() => void handleCopy()}
                >
                  {copied ? 'Copied' : 'Copy address'}
                </Button>
              ) : null}
              <div className="border-t" />
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="w-full justify-start px-0 text-muted-foreground"
                onClick={() => requestTakeOffline(siteId)}
              >
                Unpublish site
              </Button>
            </>
          ) : null}

          {status === 'suspended' ? (
            <>
              <p className="text-sm text-muted-foreground">
                Your last payment didn&apos;t go through, so your site is offline. Your pages are
                safe and keep syncing.
              </p>
              <Button
                type="button"
                className="w-full rounded-full"
                onClick={() => void fixBilling()}
              >
                Fix billing
              </Button>
            </>
          ) : null}
        </PopoverContent>
      </Popover>

      {takeOfflineDialog}
    </>
  );
}
