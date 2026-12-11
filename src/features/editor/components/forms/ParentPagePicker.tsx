import { useCallback, useContext, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { EditorContext } from '@/features/editor/contexts/EditorContext';
import { useAppStore } from '@/core/state/useAppStore';
import type { AppStore } from '@/core/state/useAppStore';
import { Label } from '@/core/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/core/components/ui/select';
import ConfirmMoveDialog from '@/features/menus/ConfirmMoveDialog';
import { getMenuRows, getParentOptions } from '@/features/menus/menuTree';
import { planMove, type MovePlan } from '@/features/menus/planMove';
import { commitMove } from '@/features/menus/commitMove';

const NO_PATHS: string[] = [];

const TOP = '__top__';

interface ParentPagePickerProps {
  siteId: string;
  filePath: string;
  /** When set, a move is refused with this message (held edits would otherwise be published). */
  blockedReason?: string;
}

/** Moves a page under another page, or to the top level, asking first because its address changes. */
export default function ParentPagePicker({ siteId, filePath, blockedReason }: ParentPagePickerProps) {
  const site = useAppStore(useCallback((state: AppStore) => state.getSiteById(siteId), [siteId]));
  const repositionNode = useAppStore((state: AppStore) => state.repositionNode);
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const pathnameRef = useRef(pathname);
  pathnameRef.current = pathname;
  // Present in the editor; absent elsewhere, where there is nothing unsaved to flush.
  const editor = useContext(EditorContext);
  const [pending, setPending] = useState<{ plan: MovePlan; title: string } | null>(null);

  const rows = useMemo(() => (site ? getMenuRows(site) : []), [site]);
  const options = useMemo(() => (site ? getParentOptions(site, filePath) : []), [site, filePath]);
  const row = rows.find((r) => r.path === filePath);
  const filePaths = useMemo(() => site?.contentFiles?.map((f) => f.path) ?? NO_PATHS, [site]);
  // Parents that would give the page an address another page already has.
  const takenParents = useMemo(() => {
    const taken = new Set<string | null>();
    if (!site) return taken;
    for (const option of options) {
      const plan = planMove({ structure: site.manifest.structure, activePath: filePath, parentPath: option.path, existingPaths: filePaths, site });
      if (plan?.taken) taken.add(option.path);
    }
    return taken;
  }, [site, options, filePath, filePaths]);
  if (!site || !row || options.length === 0) return null;

  const current = row.parentPath ?? TOP;

  const doMove = (plan: MovePlan, keepOldAddress: boolean) => {
    const openedAt = pathname;
    void commitMove({
      // Unsaved edits would otherwise be written to the old path after the file moves.
      saveFirst: editor ? () => editor.triggerSave() : undefined,
      move: () => repositionNode(siteId, filePath, plan.parentPath, plan.index, { keepOldAddress }),
      // The open address no longer exists; follow the page to its new one, unless the person
      // has already gone somewhere else while the move finished.
      isStillHere: () => pathnameRef.current === openedAt,
      follow: () => navigate(`/sites/${siteId}/edit/content/${plan.newPath.replace(/^content\//, '').replace(/\.md$/, '')}`, { replace: true }),
    }).catch(() => toast.error("Couldn't move the page"));
  };

  const handleChange = (value: string) => {
    if (value === current) return;
    if (blockedReason) {
      toast.info(blockedReason);
      return;
    }
    const parentPath = value === TOP ? null : value;
    const plan = planMove({ structure: site.manifest.structure, activePath: filePath, parentPath, existingPaths: filePaths, site });
    if (!plan) return;
    // A page whose address does not change (a collection page) has nothing to confirm.
    if (plan.from === plan.to) return doMove(plan, false);
    const parentLabel = options.find((o) => o.path === parentPath)?.label;
    setPending({
      plan,
      title: parentPath ? `Move ${row.label} under ${parentLabel}?` : `Move ${row.label} to the top level?`,
    });
  };

  return (
    <div className="space-y-1.5">
      <Label htmlFor="parent-page-picker">Parent page</Label>
      <Select value={current} onValueChange={handleChange}>
        <SelectTrigger id="parent-page-picker" aria-label="Parent page" className="w-full">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {current !== TOP && !options.some((option) => option.path === current) && (
            <SelectItem value={current} disabled>{rows.find((r) => r.path === current)?.label ?? current}</SelectItem>
          )}
          {options.map((option) => (
            <SelectItem key={option.path ?? TOP} value={option.path ?? TOP} disabled={takenParents.has(option.path)}>
              {takenParents.has(option.path) ? `${option.label} (Another page has that address)` : option.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {pending && (
        <ConfirmMoveDialog
          open
          title={pending.title}
          description="Its address will change."
          from={pending.plan.from}
          to={pending.plan.to}
          confirmLabel={`Move ${row.label}`}
          affectedCount={pending.plan.affectedCount}
          onCancel={() => setPending(null)}
          onConfirm={({ keepOldAddress }) => {
            const { plan } = pending;
            setPending(null);
            doMove(plan, keepOldAddress);
          }}
        />
      )}
    </div>
  );
}
