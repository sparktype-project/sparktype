// src/features/editor/contexts/EditorProvider.tsx

import { useState, useMemo, useRef, useCallback, type ReactNode, startTransition } from 'react';
import { toast } from 'sonner';

// Import the context object and types from its dedicated file
import { EditorContext, type EditMode, type EditorPageInfo, type SaveState } from './EditorContext';
import { useIsCloudSite } from '@/features/editor/hooks/useIsCloudSite';
import { useSiteOnlineState } from '@/features/sites/useSiteOnlineState';
import { useServicesSyncStore } from '@/core/services/sync/servicesSyncStore';

interface EditorProviderProps {
  children: ReactNode;
}

/**
 * The EditorProvider component. It manages the editor's state and
 * provides it to its children via the EditorContext.
 */
export function EditorProvider({ children }: EditorProviderProps) {
  const [saveState, setSaveState] = useState<SaveState>('saved');
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);
  const [hasUnsavedChangesSinceManualSave, setHasUnsavedChangesSinceManualSave] = useState(false);
  const [lastSaveTime, setLastSaveTime] = useState<Date | null>(null);
  const [contentHash, setContentHash] = useState<string>('');
  const [lastSavedHash, setLastSavedHash] = useState<string>('');
  const [activeProviderUploadCount, setActiveProviderUploadCount] = useState(0);
  const [pageInfo, setPageInfo] = useState<EditorPageInfo | null>(null);
  const pageTitleRef = useRef<string>('Page');

  // A ref to hold the current save function, registered by the active page.
  const saveActionRef = useRef<(() => Promise<void>) | null>(null);
  const discardActionRef = useRef<(() => void) | null>(null);
  // triggerSave swallows failure so `void triggerSave()` callers do not reject. Commit needs to
  // know whether the held working copy actually landed before it announces the update.
  const saveSucceededRef = useRef(false);

  /**
   * Allows the active editor page to register its specific save logic with the provider.
   */
  const registerSaveAction = useCallback((saveFn: () => Promise<void>) => {
    saveActionRef.current = saveFn;
  }, []);

  /** Lets the open page restore its own editor text and frontmatter when edits are discarded. */
  const registerDiscardAction = useCallback((action: (() => void) | null) => {
    discardActionRef.current = action;
  }, []);

  /** The open page says what it is; the provider works out whether its edits are held. */
  const registerPageInfo = useCallback((info: EditorPageInfo | null) => {
    pageTitleRef.current = info?.title || 'Page';
    setPageInfo(info);
  }, []);

  const openSiteId = pageInfo?.siteId ?? '';
  const onlineState = useSiteOnlineState(openSiteId);
  const isCloudSite = useIsCloudSite(openSiteId);
  // The site list can still be loading (`unknown`). If this site is already known to sync, it is
  // a cloud site and a published page's edits must be held rather than saved. With no sync state
  // at all we cannot know it is cloud, so its published pages keep autosaving (the local rule).
  const hasServicesSyncState = useServicesSyncStore((state) =>
    Boolean(openSiteId && state.statuses[openSiteId]),
  );
  const treatAsCloud = isCloudSite || (onlineState.kind === 'unknown' && hasServicesSyncState);
  const editMode: EditMode = pageInfo?.published && treatAsCloud ? 'held' : 'autosave';

  const beginProviderUpload = useCallback(() => {
    setActiveProviderUploadCount((count) => count + 1);
  }, []);

  const endProviderUpload = useCallback(() => {
    setActiveProviderUploadCount((count) => Math.max(0, count - 1));
  }, []);

  /**
   * Triggers the currently registered save action, managing the global save state.
   */
  const triggerSave = useCallback(async () => {
    if (saveActionRef.current) {
      saveSucceededRef.current = false;
      setSaveState('saving');
      try {
        await saveActionRef.current();
        saveSucceededRef.current = true;

        // Batch all the success state updates together to reduce re-renders
        startTransition(() => {
          setSaveState('saved');
          setHasUnsavedChanges(false);
          setHasUnsavedChangesSinceManualSave(false);
          setLastSaveTime(new Date());
        });
      } catch (error) {
        console.error("Save failed:", error);
        toast.error((error as Error).message || "Failed to save.");
        setSaveState('error'); // Set error state on failure
      }
    } else {
      console.warn("Save triggered, but no save action is registered.");
    }
  }, []);

  /** The Update action: persist the held working copy and let sync publish it. */
  const commitHeldEdits = useCallback(async () => {
    await triggerSave();
    if (!saveSucceededRef.current) return;
    toast.success(`${pageTitleRef.current} is updated`);
  }, [triggerSave]);

  /** Restore the open editor and frontmatter to the last saved version. */
  const discardHeldEdits = useCallback(() => {
    discardActionRef.current?.();
    setSaveState('saved');
    setHasUnsavedChanges(false);
    setHasUnsavedChangesSinceManualSave(false);
  }, []);

  /**
   * Memoizes the context value to prevent unnecessary re-renders in consumer components.
   */
  const contextValue = useMemo(() => ({
    saveState,
    setSaveState,
    hasUnsavedChanges, 
    setHasUnsavedChanges,
    hasUnsavedChangesSinceManualSave,
    setHasUnsavedChangesSinceManualSave,
    triggerSave,
    registerSaveAction,
    lastSaveTime,
    setLastSaveTime,
    contentHash,
    setContentHash,
    lastSavedHash,
    setLastSavedHash,
    activeProviderUploadCount,
    beginProviderUpload,
    endProviderUpload,
    editMode,
    pageInfo,
    registerPageInfo,
    commitHeldEdits,
    discardHeldEdits,
    registerDiscardAction,
  }), [
    saveState, hasUnsavedChanges, hasUnsavedChangesSinceManualSave,
    triggerSave, registerSaveAction, lastSaveTime, contentHash, lastSavedHash,
    activeProviderUploadCount, beginProviderUpload, endProviderUpload,
    editMode, pageInfo, registerPageInfo, commitHeldEdits, discardHeldEdits, registerDiscardAction,
  ]);

  return (
    <EditorContext.Provider value={contextValue}>
      {children}
    </EditorContext.Provider>
  );
}
