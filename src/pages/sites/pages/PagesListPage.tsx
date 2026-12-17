import { useCallback, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Home, LayoutGrid, Search } from 'lucide-react';
import { useAppStore } from '@/core/state/useAppStore';
import { useNow } from '@/core/hooks/useNow';
import type { AppStore } from '@/core/state/useAppStore';
import { Button } from '@/core/components/ui/button';
import { Input } from '@/core/components/ui/input';
import { Badge } from '@/core/components/ui/badge';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/core/components/ui/table';
import NewPageDialog from '@/features/editor/components/NewPageDialog';
import { filterPageRows, getPageListRows } from '@/features/pages/pageList';
import type { ItemStatusFilter } from '@/features/collections/collectionData';

const FILTERS: Array<{ value: ItemStatusFilter; label: string }> = [
  { value: 'all', label: 'All' },
  { value: 'draft', label: 'Drafts' },
  { value: 'scheduled', label: 'Scheduled' },
  { value: 'published', label: 'Published' },
];

/** Every page of the site in one flat table: where it lives, whether it is in the menu, and its status. */
export default function PagesListPage() {
  const { siteId = '' } = useParams<{ siteId: string }>();
  const site = useAppStore(useCallback((state: AppStore) => state.getSiteById(siteId), [siteId]));
  const [filter, setFilter] = useState<ItemStatusFilter>('all');
  const [query, setQuery] = useState('');

  const now = useNow();
  const rows = useMemo(() => (site ? getPageListRows(site, now) : []), [site, now]);
  const visibleRows = useMemo(() => filterPageRows(rows, filter, query), [rows, filter, query]);

  if (!site) {
    return <div className="mx-auto max-w-[1000px] p-6 md:p-10"><p className="text-muted-foreground">Loading pages</p></div>;
  }

  if (rows.length === 0) {
    return (
      <>
        <title>{`Pages | ${site.manifest.title}`}</title>
        <div className="flex h-full flex-col items-center justify-center p-8 text-center">
          <NewPageDialog siteId={siteId}>
            <Button size="lg" className="rounded-full">Create your first page</Button>
          </NewPageDialog>
        </div>
      </>
    );
  }

  return (
    <>
      <title>{`Pages | ${site.manifest.title}`}</title>
      <div className="mx-auto h-full max-w-[1000px] overflow-y-auto p-6 md:p-10">
        <div className="mb-6 flex items-center justify-between">
          <h1 className="text-3xl font-bold">Pages</h1>
          <NewPageDialog siteId={siteId}>
            <Button className="rounded-full">New page</Button>
          </NewPageDialog>
        </div>

        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap gap-2" role="group" aria-label="Filter by status">
            {FILTERS.map(({ value, label }) => (
              <Button
                key={value}
                type="button"
                size="sm"
                variant={filter === value ? 'default' : 'outline'}
                className="rounded-full"
                aria-pressed={filter === value}
                onClick={() => setFilter(value)}
              >
                {label}
              </Button>
            ))}
          </div>
          <div className="relative w-full max-w-64">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
            <Input
              type="search"
              aria-label="Search pages"
              placeholder="Search pages"
              className="rounded-full pl-9"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
          </div>
        </div>

        {visibleRows.length === 0 ? (
          <div className="py-16 text-center">
            <p className="mb-4 text-muted-foreground">No pages match</p>
            <Button variant="outline" onClick={() => { setFilter('all'); setQuery(''); }}>Show all pages</Button>
          </div>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead scope="col">Title</TableHead>
                <TableHead scope="col">Address</TableHead>
                <TableHead scope="col">Menus</TableHead>
                <TableHead scope="col">Status</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {visibleRows.map((row) => (
                <TableRow key={row.path}>
                  <TableCell className="font-medium">
                    <div>
                      <span className="flex items-center gap-2">
                        <Link to={`/sites/${siteId}/edit/content/${row.slug}`} className="hover:underline">{row.title}</Link>
                        {row.isHomepage && <Home className="h-3.5 w-3.5 text-muted-foreground" aria-label="Homepage" />}
                      </span>
                      {row.lists && (
                        <span className="mt-1 flex items-center gap-1 text-xs font-normal text-muted-foreground">
                          <LayoutGrid role="img" className="h-3 w-3 shrink-0" aria-label="Collection page" />
                          {row.lists.names.length === 0 ? (
                            <span>
                              {row.lists.hasCollectionId ? 'Collection missing' : 'No collection chosen'}
                            </span>
                          ) : (
                            <span>
                              {`Lists ${row.lists.names[0]}${
                                row.lists.names.length > 1 ? ` +${row.lists.names.length - 1}` : ''
                              } · ${row.lists.itemCount} ${row.lists.itemCount === 1 ? 'item' : 'items'}`}
                            </span>
                          )}
                        </span>
                      )}
                    </div>
                  </TableCell>
                  <TableCell className="text-muted-foreground">{row.address}</TableCell>
                  <TableCell>{row.inMenu ? 'Header' : 'None'}</TableCell>
                  <TableCell>
                    {row.status === 'draft' ? <Badge variant="secondary">Draft</Badge>
                      : row.status === 'scheduled' ? row.scheduledLabel
                      : 'Published'}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </div>
    </>
  );
}
