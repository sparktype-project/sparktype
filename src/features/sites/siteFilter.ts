import type { SiteFilter } from './siteRows';

/** The filter named by the `show` query parameter; anything else is All sites. */
export function filterFromParam(value: string | null): SiteFilter {
  return value === 'cloud' || value === 'local' ? value : 'all';
}
