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
import type { StructureNode } from '@/core/types';
import { Button } from '@/core/components/ui/button';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/core/components/ui/alert-dialog';
import { getAddablePages, getMenuRows, type MenuRow } from '@/features/menus/menuTree';
import { dropRefusalMessage, resolveMenuDrop } from '@/features/menus/menuDrop';
import MenuRowItem from '@/features/menus/MenuRowItem';
import ConfirmMoveDialog from '@/features/menus/ConfirmMoveDialog';
import AddToMenuDialog from '@/features/menus/AddToMenuDialog';

export interface PendingMove {
  activePath: string;
  parentPath: string | null;
  index: number;
  title: string;
  from: string;
  to: string;
  confirmLabel: string;
}

/**
 * Turns a finished drag into an action: refuses it, asks first when the address would change,
 * or repositions at once. Kept apart from the component so it can be tested without drag events.
 */
export function applyMenuDrop(args: {
  structure: StructureNode[];
  rows: MenuRow[];
  activePath: string;
  overPath: string;
  offsetX: number;
  reposition: (path: string, parentPath: string | null, index: number) => void;
  askToConfirm: (move: PendingMove) => void;
  refuse: (message: string) => void;
}) {
  const { structure, rows, activePath, overPath, offsetX, reposition, askToConfirm, refuse } = args;
  if (activePath === overPath && offsetX === 0) return;
  const drop = resolveMenuDrop({ structure, rows, activePath, overPath, offsetX });
  if (!drop.ok) return refuse(dropRefusalMessage(drop.reason));

  if (!drop.parentChanged) return reposition(activePath, drop.parentPath, drop.index);

  const label = rows.find((r) => r.path === activePath)?.label ?? 'page';
  const parentLabel = rows.find((r) => r.path === drop.parentPath)?.label;
  askToConfirm({
    activePath,
    parentPath: drop.parentPath,
    index: drop.index,
    title: parentLabel ? `Move ${label} under ${parentLabel}?` : `Move ${label} to the top level?`,
    from: drop.from,
    to: drop.to,
    confirmLabel: `Move ${label}`,
  });
}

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

  const handleRemove = useCallback((row: MenuRow) => {
    if (rows.some((r) => r.parentPath === row.path)) setPendingRemove(row);
    else void setNavVisibility(siteId, row.path, false);
  }, [rows, siteId, setNavVisibility]);

  return (
    <>
      <title>{`Menus | ${site?.manifest.title ?? 'Sparktype'}`}</title>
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
        onAdd={(path) => { void setNavVisibility(siteId, path, true); setAddOpen(false); }}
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
              onClick={() => { if (pendingRemove) void setNavVisibility(siteId, pendingRemove.path, false); }}
            >
              {`Remove ${pendingRemove?.label ?? ''}`}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
