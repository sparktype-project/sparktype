import { useCallback, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Plus } from 'lucide-react';
import { useAppStore } from '@/core/state/useAppStore';
import type { AppStore } from '@/core/state/useAppStore';
import { Button } from '@/core/components/ui/button';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/core/components/ui/table';
import CreateCollectionDialog from '@/features/editor/components/CreateCollectionDialog';
import { summariseCollections } from '@/features/collections/collectionData';

/** Every collection of the site: open one to write its items, or make a new one. */
export default function CollectionsListPage() {
  const { siteId = '' } = useParams<{ siteId: string }>();
  const site = useAppStore(useCallback((state: AppStore) => state.getSiteById(siteId), [siteId]));
  const [isCreateOpen, setIsCreateOpen] = useState(false);

  const collections = useMemo(() => (site ? summariseCollections(site) : []), [site]);

  return (
    <>
      <title>{`Collections | ${site?.manifest.title ?? 'Sparktype'}`}</title>
      <div className="mx-auto h-full max-w-[1000px] overflow-y-auto p-6 md:p-10">
        <div className="mb-6 flex items-center justify-between">
          <h1 className="text-3xl font-bold">Collections</h1>
          <Button className="rounded-full" onClick={() => setIsCreateOpen(true)}>
            <Plus className="h-4 w-4" aria-hidden="true" />
            New collection
          </Button>
        </div>

        {collections.length === 0 ? (
          <div className="py-16 text-center">
            <p className="mb-4 text-muted-foreground">No collections yet</p>
            <Button variant="outline" onClick={() => setIsCreateOpen(true)}>
              Make your first collection
            </Button>
          </div>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Name</TableHead>
                <TableHead>Pages</TableHead>
                <TableHead>Address</TableHead>
                <TableHead>Items</TableHead>
                <TableHead>Latest item</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {collections.map((collection) => (
                <TableRow key={collection.id} className="hover:bg-muted/50">
                  <TableCell>
                    <Link
                      to={`/sites/${siteId}/collections/${collection.id}`}
                      className="font-medium text-foreground hover:underline"
                    >
                      {collection.name}
                    </Link>
                  </TableCell>
                  <TableCell>
                    {collection.pages.length === 0 ? (
                      <span className="text-muted-foreground">None</span>
                    ) : (
                      <span className="flex items-center gap-1">
                        <Link
                          to={`/sites/${siteId}/collections/${collection.id}`}
                          className="text-foreground hover:underline"
                        >
                          {collection.pages[0].title}
                        </Link>
                        {collection.pages.length > 1 && (
                          <span className="text-muted-foreground">+{collection.pages.length - 1}</span>
                        )}
                      </span>
                    )}
                  </TableCell>
                  <TableCell className="text-muted-foreground">{collection.address}</TableCell>
                  <TableCell className="text-muted-foreground">{collection.itemCount}</TableCell>
                  <TableCell className="text-muted-foreground">
                    {collection.latestDate ? new Date(collection.latestDate).toLocaleDateString() : ''}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </div>

      <CreateCollectionDialog siteId={siteId} open={isCreateOpen} onOpenChange={setIsCreateOpen} />
    </>
  );
}
