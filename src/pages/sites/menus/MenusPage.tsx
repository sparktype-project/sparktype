import { useCallback, useMemo, useState } from 'react';
import { useParams } from 'react-router-dom';
import { Plus } from 'lucide-react';
import { toast } from 'sonner';
import {
  DndContext, PointerSensor, closestCenter, useSensor, useSensors,
  type DragEndEvent, type DragMoveEvent,
} from '@dnd-kit/core';
import { SortableContext, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { useAppStore } from '@/core/state/useAppStore';
import type { AppStore } from '@/core/state/useAppStore';
import { Button } from '@/core/components/ui/button';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/core/components/ui/alert-dialog';
import { getAddablePages, getMenuRows, type MenuRow } from '@/features/menus/menuTree';
import { applyMenuDrop, type PendingMove } from '@/features/menus/applyMenuDrop';
import MenuRowItem from '@/features/menus/MenuRowItem';
import ConfirmMoveDialog from '@/features/menus/ConfirmMoveDialog';
import AddToMenuDialog from '@/features/menus/AddToMenuDialog';

/** The header menu: which pages are in it, in what order, and which are dropdown children. */
export default function MenusPage() {
  const { siteId = '' } = useParams<{ siteId: string }>();
  const site = useAppStore(useCallback((state: AppStore) => state.getSiteById(siteId), [siteId]));
  const repositionNode = useAppStore((state: AppStore) => state.repositionNode);
  const setNavVisibility = useAppStore((state: AppStore) => state.setNavVisibility);
  const updateContentFileOnly = useAppStore((state: AppStore) => state.updateContentFileOnly);

  const [offsetX, setOffsetX] = useState(0);
  const [pendingMove, setPendingMove] = useState<PendingMove | null>(null);
  const [pendingRemove, setPendingRemove] = useState<MenuRow | null>(null);
  const [addOpen, setAddOpen] = useState(false);

  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 5 } }));
  const rows = useMemo(() => (site ? getMenuRows(site) : []), [site]);
  const addable = useMemo(() => (site ? getAddablePages(site) : []), [site]);

  const handleDragEnd = useCallback((event: DragEndEvent) => {
    const overPath = event.over?.id as string | undefined;
    if (!site || !overPath) return setOffsetX(0);
    applyMenuDrop({
      structure: site.manifest.structure,
      rows,
      activePath: event.active.id as string,
      overPath,
      offsetX,
      reposition: (path, parentPath, index) => { void repositionNode(siteId, path, parentPath, index); },
      askToConfirm: setPendingMove,
      refuse: (message) => toast.error(message),
    });
    setOffsetX(0);
  }, [site, rows, offsetX, repositionNode, siteId]);

  const handleRename = useCallback((path: string, label: string) => {
    const file = site?.contentFiles?.find((f) => f.path === path);
    if (!file) return;
    const frontmatter = { ...file.frontmatter };
    if (label && label !== file.frontmatter.title) frontmatter.menuTitle = label;
    else delete frontmatter.menuTitle;
    if (frontmatter.menuTitle === file.frontmatter.menuTitle) return;
    void updateContentFileOnly(siteId, { ...file, frontmatter });
  }, [site, siteId, updateContentFileOnly]);

  const updateMenu = useCallback((path: string, visible: boolean) => {
    Promise.resolve(setNavVisibility(siteId, path, visible)).catch(() => toast.error("Couldn't update the menu"));
  }, [siteId, setNavVisibility]);

  const handleRemove = useCallback((row: MenuRow) => {
    if (rows.some((r) => r.parentPath === row.path)) setPendingRemove(row);
    else updateMenu(row.path, false);
  }, [rows, updateMenu]);

  if (!site) {
    return <div className="mx-auto max-w-[1000px] p-6 md:p-10"><p className="text-muted-foreground">Loading menus</p></div>;
  }

  return (
    <>
      <title>{`Menus | ${site.manifest.title}`}</title>
      <div className="mx-auto h-full max-w-[1000px] overflow-y-auto p-6 md:p-10">
        <div className="mb-6 flex items-center justify-between">
          <h1 className="text-3xl font-bold">Menus</h1>
          <Button className="rounded-full" onClick={() => setAddOpen(true)}>
            <Plus className="h-4 w-4" aria-hidden="true" />
            Add to menu
          </Button>
        </div>
        <h2 className="mb-2 border-b pb-2 text-sm font-medium">Header</h2>

        {rows.length === 0 ? (
          <div className="py-16 text-center">
            <p className="mb-4 text-muted-foreground">No pages in the header yet</p>
            <Button variant="outline" onClick={() => setAddOpen(true)}>Add to menu</Button>
          </div>
        ) : (
          <DndContext
            sensors={sensors}
            collisionDetection={closestCenter}
            onDragMove={(event: DragMoveEvent) => setOffsetX(event.delta.x)}
            onDragEnd={handleDragEnd}
            onDragCancel={() => setOffsetX(0)}
          >
            <SortableContext items={rows.filter((r) => !r.isHomepage).map((r) => r.path)} strategy={verticalListSortingStrategy}>
              <ul>
                {rows.map((row) => (
                  <MenuRowItem key={row.path} row={row} onRename={handleRename} onRemove={handleRemove} />
                ))}
              </ul>
            </SortableContext>
          </DndContext>
        )}
      </div>

      <AddToMenuDialog
        open={addOpen}
        pages={addable}
        onOpenChange={setAddOpen}
        onAdd={(path) => { updateMenu(path, true); setAddOpen(false); }}
      />

      {pendingMove && (
        <ConfirmMoveDialog
          open
          title={pendingMove.title}
          description="Its address will change."
          from={pendingMove.from}
          to={pendingMove.to}
          confirmLabel={pendingMove.confirmLabel}
          onCancel={() => setPendingMove(null)}
          onConfirm={() => {
            void repositionNode(siteId, pendingMove.activePath, pendingMove.parentPath, pendingMove.index);
            setPendingMove(null);
          }}
        />
      )}

      <AlertDialog open={!!pendingRemove} onOpenChange={(open) => { if (!open) setPendingRemove(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{`Remove ${pendingRemove?.label ?? ''} from the header?`}</AlertDialogTitle>
            <AlertDialogDescription>
              {`${pendingRemove?.label ?? ''} stays published. Its child pages leave the menu too.`}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => { if (pendingRemove) updateMenu(pendingRemove.path, false); }}
            >
              {`Remove ${pendingRemove?.label ?? ''}`}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
