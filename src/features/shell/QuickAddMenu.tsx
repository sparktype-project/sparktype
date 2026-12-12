import { useCallback, useState } from 'react';
import { Link } from 'react-router-dom';
import { FilePlus, Layers, Plus, SquarePen } from 'lucide-react';
import { useAppStore } from '@/core/state/useAppStore';
import type { AppStore } from '@/core/state/useAppStore';
import { NEW_FILE_SLUG_MARKER } from '@/config/editorConfig';
import { Button } from '@/core/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/core/components/ui/dropdown-menu';
import NewPageDialog from '@/features/editor/components/NewPageDialog';
import CreateCollectionDialog from '@/features/editor/components/CreateCollectionDialog';

interface QuickAddMenuProps {
  siteId: string;
}

/** One shared empty list: a selector must return the same value each call, or React loops. */
const NO_COLLECTIONS: never[] = [];

/** The header "New" menu: start a page, an item in any collection, or a collection. */
export function QuickAddMenu({ siteId }: QuickAddMenuProps) {
  const collections = useAppStore(
    useCallback((state: AppStore) => state.getSiteById(siteId)?.manifest.collections ?? NO_COLLECTIONS, [siteId]),
  );
  const [isPageOpen, setIsPageOpen] = useState(false);
  const [isCollectionOpen, setIsCollectionOpen] = useState(false);

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button type="button" variant="outline" className="h-9 rounded-full px-3" aria-label="New">
            <Plus className="h-4 w-4" aria-hidden="true" />
            <span className="hidden md:inline">New</span>
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="min-w-48">
          <DropdownMenuItem onSelect={() => setIsPageOpen(true)}>
            <FilePlus className="h-4 w-4" aria-hidden="true" />
            Page
          </DropdownMenuItem>

          {collections.length > 0 && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuLabel>Collection item</DropdownMenuLabel>
              {collections.map((collection) => {
                const contentSlug = collection.contentPath.replace('content/', '').replace(/\/$/, '');
                return (
                  <DropdownMenuItem key={collection.id} asChild>
                    <Link to={`/sites/${siteId}/edit/content/${contentSlug}/${NEW_FILE_SLUG_MARKER}`}>
                      <SquarePen className="h-4 w-4" aria-hidden="true" />
                      {collection.name}
                    </Link>
                  </DropdownMenuItem>
                );
              })}
            </>
          )}

          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={() => setIsCollectionOpen(true)}>
            <Layers className="h-4 w-4" aria-hidden="true" />
            Collection
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      <NewPageDialog siteId={siteId} open={isPageOpen} onOpenChange={setIsPageOpen} />
      <CreateCollectionDialog siteId={siteId} open={isCollectionOpen} onOpenChange={setIsCollectionOpen} />
    </>
  );
}
