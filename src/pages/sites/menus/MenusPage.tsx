import { useCallback, useMemo, useState } from 'react';
import { useParams } from 'react-router-dom';
import { toast } from 'sonner';
import {
  DndContext, PointerSensor, closestCenter, useSensor, useSensors,
  type DragEndEvent, type DragMoveEvent,
} from '@dnd-kit/core';
import { SortableContext, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { useAppStore } from '@/core/state/useAppStore';
import type { AppStore } from '@/core/state/useAppStore';
import { getMenuRows, type MenuRow } from '@/features/menus/menuTree';
import { applyMenuDrop, type PendingMove } from '@/features/menus/applyMenuDrop';
import MenuRowItem from '@/features/menus/MenuRowItem';
import ConfirmMoveDialog from '@/features/menus/ConfirmMoveDialog';

/** The header menu: which pages are in it, in what order, and which are dropdown children. */
export default function MenusPage() {
  const { siteId = '' } = useParams<{ siteId: string }>();
  const site = useAppStore(useCallback((state: AppStore) => state.getSiteById(siteId), [siteId]));
  const repositionNode = useAppStore((state: AppStore) => state.repositionNode);
  const setNavVisibility = useAppStore((state: AppStore) => state.setNavVisibility);
  const updateContentFileOnly = useAppStore((state: AppStore) => state.updateContentFileOnly);

  const [offsetX, setOffsetX] = useState(0);
  const [pendingMove, setPendingMove] = useState<PendingMove | null>(null);

  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 5 } }));
  const rows = useMemo(() => (site ? getMenuRows(site) : []), [site]);
  // For a page kept out of the menu by a hidden ancestor, the label of the nearest hidden one.
  const hiddenWith = useMemo(() => {
    const byPath = new Map(rows.map((r) => [r.path, r]));
    const result = new Map<string, string>();
    for (const row of rows) {
      if (!row.hiddenByParent) continue;
      // The nearest ancestor that is really hiding it: hidden itself, and built (a draft passes state on).
      let ancestor = row.parentPath ? byPath.get(row.parentPath) : undefined;
      while (ancestor && !(ancestor.isPublic && !ancestor.visible)) {
        ancestor = ancestor.parentPath ? byPath.get(ancestor.parentPath) : undefined;
      }
      if (ancestor) result.set(row.path, ancestor.label);
    }
    return result;
  }, [rows]);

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

  const handleToggleVisible = useCallback((row: MenuRow) => {
    updateMenu(row.path, !row.visible);
  }, [updateMenu]);

  if (!site) {
    return <div className="mx-auto max-w-[1000px] p-6 md:p-10"><p className="text-muted-foreground">Loading menus</p></div>;
  }

  return (
    <>
      <title>{`Menus | ${site.manifest.title}`}</title>
      <div className="mx-auto h-full max-w-[1000px] overflow-y-auto p-6 md:p-10">
        <div className="mb-6">
          <h1 className="text-3xl font-bold">Menus</h1>
        </div>
        <h2 className="mb-2 border-b pb-2 text-sm font-medium">Header</h2>

        {rows.length === 0 ? (
          <div className="py-16 text-center">
            <p className="text-muted-foreground">No pages yet</p>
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
                  <MenuRowItem key={row.path} row={row} onRename={handleRename} onToggleVisible={handleToggleVisible} hiddenWith={hiddenWith.get(row.path)} />
                ))}
              </ul>
            </SortableContext>
          </DndContext>
        )}
      </div>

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

    </>
  );
}
