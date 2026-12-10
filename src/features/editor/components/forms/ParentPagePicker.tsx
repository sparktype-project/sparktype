import { useCallback, useMemo, useState } from 'react';
import { useAppStore } from '@/core/state/useAppStore';
import type { AppStore } from '@/core/state/useAppStore';
import { Label } from '@/core/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/core/components/ui/select';
import ConfirmMoveDialog from '@/features/menus/ConfirmMoveDialog';
import { getMenuRows, getParentOptions } from '@/features/menus/menuTree';
import { planMove, type MovePlan } from '@/features/menus/planMove';

const TOP = '__top__';

interface ParentPagePickerProps {
  siteId: string;
  filePath: string;
}

/** Moves a page under another page, or to the top level, asking first because its address changes. */
export default function ParentPagePicker({ siteId, filePath }: ParentPagePickerProps) {
  const site = useAppStore(useCallback((state: AppStore) => state.getSiteById(siteId), [siteId]));
  const repositionNode = useAppStore((state: AppStore) => state.repositionNode);
  const [pending, setPending] = useState<{ plan: MovePlan; title: string } | null>(null);

  const rows = useMemo(() => (site ? getMenuRows(site) : []), [site]);
  const options = useMemo(() => (site ? getParentOptions(site, filePath) : []), [site, filePath]);
  const row = rows.find((r) => r.path === filePath);
  if (!site || !row || options.length === 0) return null;

  const current = row.parentPath ?? TOP;

  const handleChange = (value: string) => {
    if (value === current) return;
    const parentPath = value === TOP ? null : value;
    const plan = planMove({ structure: site.manifest.structure, activePath: filePath, parentPath });
    if (!plan) return;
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
          {options.map((option) => (
            <SelectItem key={option.path ?? TOP} value={option.path ?? TOP}>{option.label}</SelectItem>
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
          onCancel={() => setPending(null)}
          onConfirm={() => {
            void repositionNode(siteId, filePath, pending.plan.parentPath, pending.plan.index);
            setPending(null);
          }}
        />
      )}
    </div>
  );
}
