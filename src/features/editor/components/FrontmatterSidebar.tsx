// src/features/editor/components/FrontmatterSidebar.tsx

import { useState, useEffect, useMemo, useCallback } from 'react';
import type { Manifest, RawFile, MarkdownFrontmatter } from '@/core/types';
import { type CollectionContext } from '@/core/services/collectionContext.service';
import { useAppStore } from '@/core/state/useAppStore';
import { getAvailableLayouts } from '@/core/services/config/configHelpers.service';
import { type LayoutManifest } from '@/core/types';

// UI Component Imports
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/core/components/ui/accordion";
import { Button } from '@/core/components/ui/button';
import { Switch } from '@/core/components/ui/switch';
import { Label } from '@/core/components/ui/label';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from "@/core/components/ui/alert-dialog";
import { Trash2 } from 'lucide-react';

// Form & Sub-component Imports
import LayoutSelector from '@/features/editor/components/forms/LayoutSelector';
// CORRECTED: The import casing now exactly matches the actual filename 'PageMetaDataForm.tsx'.
import PageMetadataForm from '@/features/editor/components/forms/PageMetaDataForm';
import AdvancedSettingsForm from '@/features/editor/components/forms/AdvancedSettingsForm';
import SeoSettingsForm from '@/features/editor/components/forms/SeoSettingsForm';
import { MultiTagSelector } from '@/features/editor/components/TagSelector';
import AddressField from '@/features/editor/components/forms/AddressField';
import ParentPagePicker from '@/features/editor/components/forms/ParentPagePicker';
import MenuSettings from '@/features/editor/components/forms/MenuSettings';

/** Edited by the controls above the schema form, so left out of it. */
const HIDDEN_METADATA_FIELDS = ['menuTitle', 'published'];

interface FrontmatterSidebarProps {
  siteId: string;
  filePath: string;
  manifest: Manifest;
  layoutFiles: RawFile[] | undefined;
  themeFiles: RawFile[] | undefined;
  frontmatter: MarkdownFrontmatter;
  onFrontmatterChange: (newFrontmatter: Partial<MarkdownFrontmatter>) => void;
  isNewFileMode: boolean;
  slug: string;
  onSlugChange: (newSlug: string) => void;
  onDelete: () => Promise<void>;
  collectionContext: CollectionContext;
  /** The switch state: absent `published` means published, as it always has. */
  isPublished: boolean;
  /** Turning the switch on opens the publish flow rather than flipping the flag silently. */
  onPublish: () => void;
  /** Turning the switch off unpublishes (asking first for a live homepage). */
  onUnpublish: () => void;
  /** A published cloud page holds its settings edits until Update. */
  holdEdits?: boolean;
}

/**
 * The main sidebar component for editing a page's metadata (frontmatter).
 * It orchestrates various sub-forms based on the selected Layout and the
 * page's role within the site structure (e.g., standard page vs. collection item).
 */
export default function FrontmatterSidebar({
  siteId, filePath, manifest, layoutFiles, themeFiles,
  frontmatter, onFrontmatterChange, isNewFileMode, slug, onSlugChange, onDelete, collectionContext,
  isPublished, onPublish, onUnpublish, holdEdits = false,
}: FrontmatterSidebarProps) {

  const setAsHomepage = useAppStore(state => state.setAsHomepage);
  const [allLayouts, setAllLayouts] = useState<LayoutManifest[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  // Homepage state - read directly from store for reactivity
  const currentFile = useAppStore(useCallback((state) => {
    const site = state.getSiteById(siteId);
    return site?.contentFiles?.find(f => f.path === filePath);
  }, [siteId, filePath]));

  const isHomepage = currentFile?.frontmatter?.homepage === true;

  // Handle homepage toggle
  const handleHomepageToggle = useCallback(async (checked: boolean) => {
    if (checked && !isHomepage) {
      try {
        await setAsHomepage(siteId, filePath);
        // The store has just written the homepage flag and the redirect for this page's old address.
        // Bring the open page's own copy up to date, or its next save would erase them.
        const fresh = useAppStore.getState().getSiteById(siteId)?.contentFiles?.find((f) => f.path === filePath);
        if (fresh) onFrontmatterChange({ homepage: true, redirect_from: fresh.frontmatter.redirect_from });
      } catch (error) {
        console.error('Failed to set as homepage:', error);
      }
    }
    // Note: We don't handle unchecking because there must always be a homepage
  }, [setAsHomepage, siteId, filePath, isHomepage, onFrontmatterChange]);

  useEffect(() => {
    // `isLoading` starts true and is only cleared here, never set again: a refresh after the
    // inputs change keeps the current form on screen instead of swapping it for a placeholder.
    let cancelled = false;
    async function fetchAllLayouts() {
      const siteDataForAssets = { siteId, manifest, layoutFiles, themeFiles };
      const layouts = await getAvailableLayouts(siteDataForAssets);
      if (cancelled) return;
      setAllLayouts(layouts);
      setIsLoading(false);
    }
    fetchAllLayouts();
    return () => {
      cancelled = true;
    };
  }, [siteId, manifest, layoutFiles, themeFiles]);

  // Use the collection context passed from the parent component
  const isCollectionItem = collectionContext.isCollectionItem;
  const parentCollection = collectionContext.collection || null;

  const currentLayoutManifest = useMemo(() => {
    if (!frontmatter.layout) return null;
    return allLayouts.find(l => l.id === frontmatter.layout) ?? null;
  }, [allLayouts, frontmatter.layout]);

  // Display collection toggle state - determines if this page shows collection content
  const isDisplayingCollection = useMemo(() => {
    return frontmatter.displayCollection === true;
  }, [frontmatter.displayCollection]);

  // If this is a collection item, get its layout manifest
  const itemLayoutManifest = useMemo(() => {
    if (!isCollectionItem || !parentCollection) return null;
    return allLayouts.find(l => l.id === parentCollection.defaultItemLayout) ?? null;
  }, [allLayouts, isCollectionItem, parentCollection]);

  const handleDisplayCollectionToggle = useCallback((checked: boolean) => {
    if (checked) {
      // Switching to list mode - select first available list layout
      const listLayout = allLayouts.find(l => l.layoutType === 'list');
      if (listLayout) {
        onFrontmatterChange({
          displayCollection: true,
          layout: listLayout.id,
          layoutConfig: undefined,
        });
      }
    } else {
      // Switching to page mode - select first available page layout
      const pageLayout = allLayouts.find(l => l.layoutType === 'page');
      if (pageLayout) {
        onFrontmatterChange({
          displayCollection: false,
          layout: pageLayout.id,
          layoutConfig: undefined,
        });
      }
    }
  }, [allLayouts, onFrontmatterChange]);

  const handleLayoutChange = useCallback((newLayoutId: string) => {
    const selectedLayout = allLayouts.find(l => l.id === newLayoutId);
    if (!selectedLayout) return;

    // When layout changes, reset layoutConfig if the new layout is not a list type.
    const newFrontmatter: Partial<MarkdownFrontmatter> = {
      layout: newLayoutId,
      displayCollection: isDisplayingCollection,
    };
    if (selectedLayout.layoutType !== 'list') {
      newFrontmatter.layoutConfig = undefined;
    }
    onFrontmatterChange(newFrontmatter);
  }, [onFrontmatterChange, allLayouts, isDisplayingCollection]);

  const handleTagsChange = useCallback((groupId: string, tagIds: string[]) => {
    const currentTags = frontmatter.tags || {};
    const newTags = { ...currentTags };

    if (tagIds.length === 0) {
      // Remove the group if no tags selected
      delete newTags[groupId];
    } else {
      newTags[groupId] = tagIds;
    }

    // If no tag groups left, remove the entire tags property
    const hasAnyTags = Object.keys(newTags).length > 0;
    onFrontmatterChange({
      tags: hasAnyTags ? newTags : undefined
    });
  }, [frontmatter.tags, onFrontmatterChange]);

  if (isLoading || !frontmatter) {
    return <div className="p-4 text-sm text-center text-muted-foreground">Loading settings...</div>;
  }

  const isStandalonePage = !isCollectionItem;

  return (
    <div className="flex h-full flex-col">
      <div className="flex-grow space-y-6 overflow-y-auto p-4">

        {/* Published is the page's only stateful switch; the details form leaves it out. */}
        <section aria-label="Publishing status">
          <div className="flex items-center justify-between gap-3">
            <div className="space-y-0.5">
              <Label htmlFor="published-toggle" className="text-sm font-medium">Published</Label>
              <p className="text-xs text-muted-foreground">Turn off to make this page a draft.</p>
            </div>
            <Switch
              id="published-toggle"
              checked={isPublished}
              onCheckedChange={(checked) => {
                if (checked) onPublish();
                else onUnpublish();
              }}
            />
          </div>
        </section>

        {/* Layout - hidden for collection items as their layout is fixed. */}
        {!isCollectionItem && (
          <section className="space-y-4" aria-label="Layout">
            <div className="flex items-center justify-between">
              <div className="space-y-0.5">
                <Label htmlFor="display-collection-toggle" className="text-sm font-medium">Display collection</Label>
                <p className="text-xs text-muted-foreground">
                  {isDisplayingCollection ? "This page displays a collection of items" : "This page displays standalone content"}
                </p>
              </div>
              <Switch
                id="display-collection-toggle"
                checked={isDisplayingCollection}
                onCheckedChange={handleDisplayCollectionToggle}
              />
            </div>
            <LayoutSelector
              siteId={siteId}
              selectedLayoutId={frontmatter.layout || ''}
              onChange={handleLayoutChange}
              filterByType={isDisplayingCollection ? 'list' : 'page'}
            />
          </section>
        )}

        {/* Address and place in the site - pages only */}
        {isStandalonePage && (
          <section className="space-y-4" aria-label="Address">
            {isNewFileMode ? (
              <AdvancedSettingsForm slug={slug} onSlugChange={onSlugChange} isNewFileMode={isNewFileMode} />
            ) : (
              <AddressField
                siteId={siteId}
                filePath={filePath}
                slug={slug}
                holdChanges={holdEdits}
                onSlugChange={onSlugChange}
              />
            )}
            {!isNewFileMode && (
              <ParentPagePicker
                siteId={siteId}
                filePath={filePath}
                blockedReason={holdEdits ? 'Update or discard your changes before moving this page' : undefined}
              />
            )}
            {!isNewFileMode && (
              <MenuSettings
                key={filePath}
                siteId={siteId}
                filePath={filePath}
                menuTitle={typeof frontmatter.menuTitle === 'string' ? frontmatter.menuTitle : ''}
                onMenuTitleChange={(menuTitle) => onFrontmatterChange({ menuTitle })}
              />
            )}
          </section>
        )}

        {/* A new collection item still picks its slug before the first save. */}
        {isCollectionItem && isNewFileMode && (
          <section aria-label="Address">
            <AdvancedSettingsForm slug={slug} onSlugChange={onSlugChange} isNewFileMode={isNewFileMode} />
          </section>
        )}

        {/* Everything else the layout and the site define: images, publish date and status, author. */}
        <section aria-label="Details">
          <PageMetadataForm
            siteId={siteId}
            frontmatter={frontmatter}
            onFrontmatterChange={onFrontmatterChange}
            layoutManifest={isCollectionItem ? itemLayoutManifest : currentLayoutManifest}
            hiddenFields={HIDDEN_METADATA_FIELDS}
          />
        </section>

        {isCollectionItem && parentCollection && (
          <section aria-label="Tags" className="space-y-2">
            <Label>Tags</Label>
            <MultiTagSelector
              siteId={siteId}
              collectionId={parentCollection.id}
              contentTags={frontmatter.tags || {}}
              onTagsChange={handleTagsChange}
            />
          </section>
        )}

        <Accordion type="single" collapsible className="w-full">
          <AccordionItem value="seo">
            <AccordionTrigger>Search and sharing</AccordionTrigger>
            <AccordionContent className="p-2">
              <SeoSettingsForm frontmatter={frontmatter} onFrontmatterChange={onFrontmatterChange} />
            </AccordionContent>
          </AccordionItem>
        </Accordion>

        {!isNewFileMode && isStandalonePage && (
          <div className="flex items-center justify-between">
            <Label htmlFor="homepage-toggle" className="text-sm font-medium">Use as homepage</Label>
            <Switch
              id="homepage-toggle"
              checked={isHomepage}
              onCheckedChange={handleHomepageToggle}
              disabled={isHomepage} // There must always be a homepage, so it can't be switched off here.
            />
          </div>
        )}
      </div>

      {!isNewFileMode && (
        <div className="border-t p-4">
          <AlertDialog>
            <AlertDialogTrigger asChild>
              <Button variant="ghost" className="w-full justify-start text-destructive hover:bg-destructive/10 hover:text-destructive">
                <Trash2 className="mr-2 h-4 w-4" aria-hidden="true" /> Delete page
              </Button>
            </AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>Delete this page?</AlertDialogTitle>
                <AlertDialogDescription>This permanently deletes the page and can't be undone.</AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Cancel</AlertDialogCancel>
                <AlertDialogAction onClick={onDelete} className="bg-destructive hover:bg-destructive/90">Delete page</AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </div>
      )}
    </div>
  );
}
