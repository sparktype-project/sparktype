/**
 * The filter pills and search field above the sites list.
 *
 * Pills appear only once there is a cloud site to separate from local ones. Search appears once
 * the list is long enough to need it. Both are plain native controls so they stay keyboard
 * operable and announce their pressed state.
 */
import { Search } from 'lucide-react';
import { Input } from '@/core/components/ui/input';
import { cn } from '@/core/libraries/utils';
import type { SiteFilter } from './siteRows';

const FILTERS: Array<{ value: SiteFilter; label: string }> = [
  { value: 'all', label: 'All' },
  { value: 'cloud', label: 'Cloud' },
  { value: 'local', label: 'On this device' },
];

export interface SitesToolbarProps {
  filter: SiteFilter;
  onFilterChange: (filter: SiteFilter) => void;
  query: string;
  onQueryChange: (query: string) => void;
  /** Whether any row is a cloud row; without one the pills have nothing to do. */
  hasCloudRows: boolean;
  /** Total rows before filtering, which decides whether search is useful. */
  totalRows: number;
}

export function SitesToolbar({
  filter,
  onFilterChange,
  query,
  onQueryChange,
  hasCloudRows,
  totalRows,
}: SitesToolbarProps) {
  const showFilters = hasCloudRows;
  const showSearch = totalRows >= 5;

  if (!showFilters && !showSearch) return null;

  return (
    <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
      {showFilters ? (
        <div role="group" aria-label="Filter sites" className="flex items-center gap-2">
          {FILTERS.map((option) => {
            const pressed = filter === option.value;

            return (
              <button
                key={option.value}
                type="button"
                aria-pressed={pressed}
                onClick={() => onFilterChange(option.value)}
                className={cn(
                  'inline-flex min-h-6 items-center rounded-full border px-3 py-1 text-sm transition-colors',
                  pressed
                    ? 'border-foreground bg-foreground text-background'
                    : 'border-border bg-background text-foreground hover:bg-muted',
                )}
              >
                {option.label}
              </button>
            );
          })}
        </div>
      ) : (
        <span />
      )}

      {showSearch ? (
        <div className="relative w-full sm:w-72">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
            aria-hidden="true"
          />
          <Input
            type="search"
            value={query}
            placeholder="Search sites"
            aria-label="Search sites"
            className="pl-9"
            onChange={(event) => onQueryChange(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Escape' && query) {
                event.preventDefault();
                onQueryChange('');
              }
            }}
          />
        </div>
      ) : null}
    </div>
  );
}
