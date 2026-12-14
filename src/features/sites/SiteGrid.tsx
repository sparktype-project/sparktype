/**
 * The sites as a grid of cards: three across on wide screens, two on tablets, one on a phone.
 * While cloud sites load, two skeleton cards follow the sites already known.
 */
import { SiteCard, type SiteCardActions } from './SiteCard';
import type { SiteRow } from './siteRows';

function SiteCardSkeleton() {
  return (
    <li data-testid="site-card-skeleton" aria-hidden="true" className="overflow-hidden rounded-lg border">
      <div className="aspect-[4/3] animate-pulse bg-muted" />
      <div className="space-y-2 border-t p-3.5">
        <span className="block h-4 w-36 animate-pulse rounded bg-muted" />
        <span className="block h-3 w-24 animate-pulse rounded bg-muted" />
        <span className="block h-3 w-28 animate-pulse rounded bg-muted" />
      </div>
    </li>
  );
}

export interface SiteGridProps extends SiteCardActions {
  rows: SiteRow[];
  loading: boolean;
  showOrigin: boolean;
}

export function SiteGrid({ rows, loading, showOrigin, ...actions }: SiteGridProps) {
  return (
    <ul className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
      {rows.map((row) => (
        <li key={row.key}>
          <SiteCard row={row} showOrigin={showOrigin} {...actions} />
        </li>
      ))}
      {loading ? (
        <>
          <SiteCardSkeleton />
          <SiteCardSkeleton />
        </>
      ) : null}
    </ul>
  );
}
