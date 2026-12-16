import { useCallback, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Plus } from 'lucide-react';
import { useAppStore } from '@/core/state/useAppStore';
import type { AppStore } from '@/core/state/useAppStore';
import { Button } from '@/core/components/ui/button';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/core/components/ui/table';
import CreateTagGroupDialog from '@/features/editor/components/CreateTagGroupDialog';
import { summariseTagGroups } from '@/features/tags/tagGroupData';

/** Every tag group of the site: open one to add tags, or make a new one. */
export default function TagGroupsListPage() {
  const { siteId = '' } = useParams<{ siteId: string }>();
  const site = useAppStore(useCallback((state: AppStore) => state.getSiteById(siteId), [siteId]));
  const [isCreateOpen, setIsCreateOpen] = useState(false);

  const tagGroups = useMemo(() => (site ? summariseTagGroups(site) : []), [site]);

  return (
    <>
      <title>{`Tags | ${site?.manifest.title ?? 'Sparktype'}`}</title>
      <div className="mx-auto h-full max-w-[1000px] overflow-y-auto p-6 md:p-10">
        <div className="mb-6 flex items-center justify-between">
          <h1 className="text-3xl font-bold">Tags</h1>
          <Button className="rounded-full" onClick={() => setIsCreateOpen(true)}>
            <Plus className="h-4 w-4" aria-hidden="true" />
            New tag group
          </Button>
        </div>

        {tagGroups.length === 0 ? (
          <div className="py-16 text-center">
            <p className="mb-2 text-muted-foreground">No tag groups yet</p>
            <p className="mb-4 text-sm text-muted-foreground">
              Make a tag group to tag the items in a collection.
            </p>
            <Button variant="outline" onClick={() => setIsCreateOpen(true)}>
              Make a tag group
            </Button>
          </div>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Name</TableHead>
                <TableHead>Tags</TableHead>
                <TableHead>Used by</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {tagGroups.map((group) => (
                <TableRow key={group.id} className="hover:bg-muted/50">
                  <TableCell>
                    <Link
                      to={`/sites/${siteId}/taggroups/${group.id}`}
                      className="font-medium text-foreground hover:underline"
                    >
                      {group.name}
                    </Link>
                  </TableCell>
                  <TableCell className="text-muted-foreground">{group.tagCount}</TableCell>
                  <TableCell className="text-muted-foreground">
                    {group.usedBy.length === 0 ? 'No collections' : group.usedBy.join(', ')}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </div>

      <CreateTagGroupDialog siteId={siteId} open={isCreateOpen} onOpenChange={setIsCreateOpen} />
    </>
  );
}
