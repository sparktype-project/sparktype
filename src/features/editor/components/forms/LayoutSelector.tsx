// src/features/editor/components/forms/LayoutSelector.tsx

import { useState, useEffect, useMemo } from 'react';
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from "@/core/components/ui/select";
import { Label } from "@/core/components/ui/label";
import { useAppStore } from '@/core/state/useAppStore';
import { getAvailableLayouts } from '@/core/services/config/configHelpers.service';
import type { LayoutManifest } from '@/core/types';

type GroupedLayout = LayoutManifest & { group?: string };

interface LayoutSelectorProps {
  siteId: string;
  selectedLayoutId: string;
  onChange: (newLayoutId: string) => void;
  filterByType?: 'page' | 'list' | 'item';
}

/**
 * A UI component for selecting a Layout for the current page.
 * It fetches all available layouts (both 'single' and 'collection' types)
 * and groups them in the dropdown for a better user experience.
 */
export default function LayoutSelector({ siteId, selectedLayoutId, onChange, filterByType }: LayoutSelectorProps) {
  const [availableLayouts, setAvailableLayouts] = useState<LayoutManifest[]>([]);
  const [loading, setLoading] = useState(true);

  // Read only the parts of the site that decide which layouts exist. Depending on the whole
  // `site` object re-ran this on every autosave, because saving replaces it.
  const manifest = useAppStore(state => state.getSiteById(siteId)?.manifest);
  const layoutFiles = useAppStore(state => state.getSiteById(siteId)?.layoutFiles);
  const themeFiles = useAppStore(state => state.getSiteById(siteId)?.themeFiles);

  // Load the available layouts. `loading` is only true until the first result: a later refresh
  // (for example the theme changing) keeps showing the current layouts instead of swapping the
  // select for a placeholder, which read as a flicker.
  useEffect(() => {
    if (!manifest) return;

    let cancelled = false;

    const loadLayouts = async () => {
      try {
        // Fetches all layouts, regardless of type.
        const layouts = await getAvailableLayouts({ siteId, manifest, layoutFiles, themeFiles });
        if (!cancelled) setAvailableLayouts(layouts);
      } catch (error) {
        console.error('Failed to load layouts:', error);
        if (!cancelled) setAvailableLayouts([]);
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    loadLayouts();

    return () => {
      cancelled = true;
    };
  }, [siteId, manifest, layoutFiles, themeFiles]);

  // Filter layouts by layoutType if specified
  const filteredLayouts = useMemo(() => {
    if (!filterByType) return availableLayouts;

    return availableLayouts.filter(layout => {
      return layout.layoutType === filterByType;
    });
  }, [availableLayouts, filterByType]);

  // Group layouts for display in the Select component.
  const groupedLayouts = useMemo(() => {
    const groups: Record<string, LayoutManifest[]> = {};
    filteredLayouts.forEach(layout => {
      const groupName = (layout as GroupedLayout).group ||
        (layout.layoutType === 'list' ? 'List Layouts' :
         layout.layoutType === 'item' ? 'Item Layouts' :
         'Page Layouts');
      if (!groups[groupName]) {
        groups[groupName] = [];
      }
      groups[groupName].push(layout);
    });
    return groups;
  }, [filteredLayouts]);

  const selectedLayout = availableLayouts.find(layout => layout.id === selectedLayoutId);

  if (loading) {
    return <div className="text-xs text-muted-foreground">Loading layouts...</div>;
  }

  return (
    <div className="space-y-2">
      <Label htmlFor="layout-select">Layout</Label>
      <Select
        value={selectedLayoutId || ''}
        onValueChange={onChange}
      >
        <SelectTrigger id="layout-select" className="w-full">
          <SelectValue placeholder="Select a layout..." />
        </SelectTrigger>
        <SelectContent>
          {Object.entries(groupedLayouts).map(([groupName, layouts]) => (
            <SelectGroup key={groupName}>
              <SelectLabel>{groupName}</SelectLabel>
              {layouts.map((layout) => (
                <SelectItem key={layout.id} value={layout.id}>
                  {layout.name}
                </SelectItem>
              ))}
            </SelectGroup>
          ))}
        </SelectContent>
      </Select>
      {selectedLayout?.description && (
        <p className="text-xs text-muted-foreground pt-1">
          {selectedLayout.description}
        </p>
      )}
    </div>
  );
}
