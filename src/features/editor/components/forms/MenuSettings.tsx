import { useCallback, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { useAppStore } from '@/core/state/useAppStore';
import type { AppStore } from '@/core/state/useAppStore';
import { findNodeByPath } from '@/core/services/fileTree.service';
import { getHiddenWith, getMenuRows } from '@/features/menus/menuTree';
import { Input } from '@/core/components/ui/input';
import { Label } from '@/core/components/ui/label';
import { Switch } from '@/core/components/ui/switch';

interface MenuSettingsProps {
  siteId: string;
  filePath: string;
  /** The page's stored menu label (empty when it uses its title). */
  menuTitle: string;
  onMenuTitleChange: (menuTitle: string | undefined) => void;
}

/** Whether the page shows in the header menu, and the label it shows under. */
export default function MenuSettings({ siteId, filePath, menuTitle, onMenuTitleChange }: MenuSettingsProps) {
  const site = useAppStore(useCallback((state: AppStore) => state.getSiteById(siteId), [siteId]));
  const node = site ? findNodeByPath(site.manifest.structure, filePath) : undefined;
  const hiddenWith = useMemo(() => (site ? getHiddenWith(getMenuRows(site)).get(filePath) : undefined), [site, filePath]);
  const setNavVisibility = useAppStore((state: AppStore) => state.setNavVisibility);
  const [label, setLabel] = useState(menuTitle);

  if (!node) return null;
  const visible = node.navOrder !== undefined;

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div className="space-y-0.5">
          <Label htmlFor="header-menu-switch">Show in header menu</Label>
          {hiddenWith && <p className="text-xs text-muted-foreground">{`Hidden with ${hiddenWith}`}</p>}
        </div>
        <Switch
          id="header-menu-switch"
          checked={visible}
          disabled={!!hiddenWith}
          onCheckedChange={(checked) => {
            Promise.resolve(setNavVisibility(siteId, filePath, checked)).catch(() => toast.error("Couldn't update the menu"));
          }}
        />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="menu-label-input">Menu label</Label>
        <Input
          id="menu-label-input"
          value={label}
          placeholder={node.title}
          onChange={(event) => {
            setLabel(event.target.value);
            onMenuTitleChange(event.target.value.trim() || undefined);
          }}
        />
      </div>
    </div>
  );
}
