/**
 * The sites page sidebar: the three filters as links (so Back and a copied address work), and
 * the cloud sites meter. Below the medium breakpoint it is a bottom bar, as the editor's is.
 */
import { Link, useSearchParams } from 'react-router-dom';
import { Cloud, LayoutGrid, Laptop, Zap, type LucideIcon } from 'lucide-react';
import { cn } from '@/core/libraries/utils';
import { filterFromParam } from './siteFilter';
import type { SiteFilter } from './siteRows';

export interface SitesSidebarProps {
  counts: { all: number; cloud: number; local: number };
  signedIn: boolean;
  /** `null` hides the meter: signed out, or the plan limit is not known yet. */
  cloudUsage: { used: number; max: number } | null;
}

interface Entry {
  filter: SiteFilter;
  to: string;
  label: string;
  icon: LucideIcon;
  count: number | null;
}

export function SitesSidebar({ counts, signedIn, cloudUsage }: SitesSidebarProps) {
  const [params] = useSearchParams();
  const current = filterFromParam(params.get('show'));

  const entries: Entry[] = [
    { filter: 'all', to: '/', label: 'All sites', icon: LayoutGrid, count: counts.all },
    { filter: 'cloud', to: '/?show=cloud', label: 'Sparktype Cloud', icon: Cloud, count: signedIn ? counts.cloud : null },
    { filter: 'local', to: '/?show=local', label: 'On this device', icon: Laptop, count: counts.local },
  ];

  return (
    <aside className="fixed inset-x-0 bottom-0 z-30 flex h-16 shrink-0 border-t bg-muted/30 md:inset-y-0 md:left-0 md:top-0 md:h-auto md:w-[220px] md:flex-col md:border-r md:border-t-0 md:px-3">
      <Link
        to="/"
        className="hidden h-14 shrink-0 items-center gap-2.5 border-b px-2.5 text-[15px] font-bold md:flex"
      >
        <Zap className="size-[18px]" aria-hidden="true" />
        Sparktype
      </Link>

      <nav
        aria-label="Sites"
        className="flex w-full items-center justify-around gap-1 px-2 md:flex-1 md:flex-col md:items-stretch md:justify-start md:px-0 md:py-4"
      >
        {entries.map(({ filter, to, label, icon: Icon, count }) => {
          const active = filter === current;
          return (
            <Link
              key={filter}
              to={to}
              aria-current={active ? 'page' : undefined}
              className={cn(
                'flex items-center gap-2.5 whitespace-nowrap rounded-md px-2.5 py-1.5 text-sm font-medium transition-colors',
                'max-md:flex-col max-md:gap-1 max-md:px-3 max-md:py-1 max-md:text-xs',
                active ? 'bg-accent text-accent-foreground' : 'text-muted-foreground hover:bg-muted/50 hover:text-foreground',
              )}
            >
              <Icon className="size-4 shrink-0" aria-hidden="true" />
              <span className="flex-1">{label}</span>
              {count !== null ? <span className="text-xs max-md:hidden">{count}</span> : null}
            </Link>
          );
        })}
      </nav>

      {cloudUsage ? (
        <div className="hidden flex-col gap-2 border-t px-2.5 py-3.5 md:flex">
          <div className="flex items-center justify-between text-[13px]">
            <span className="font-medium">Cloud sites</span>
            <span className="text-muted-foreground">
              {cloudUsage.used} of {cloudUsage.max}
            </span>
          </div>
          <div
            role="meter"
            aria-label="Cloud sites"
            aria-valuemin={0}
            aria-valuemax={cloudUsage.max}
            aria-valuenow={cloudUsage.used}
            className="h-1.5 overflow-hidden rounded-full bg-border"
          >
            <div
              className="h-full rounded-full bg-foreground"
              style={{ width: `${Math.min(100, (cloudUsage.used / Math.max(1, cloudUsage.max)) * 100)}%` }}
            />
          </div>
        </div>
      ) : null}
    </aside>
  );
}
