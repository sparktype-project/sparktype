// src/pages/sites/edit/EditContentPage.tsx

import { useMemo, useEffect, useRef, useCallback, useState, type ReactNode } from 'react';
import { Navigate, useNavigate, useParams } from 'react-router-dom';

// Global State and UI Management
import { useAppStore } from '@/core/state/useAppStore';
import { type AppStore } from '@/core/state/useAppStore';
import { type ImageRef, type MarkdownFrontmatter, type StructureNode } from '@/core/types';

// UI Components
import { Button } from '@/core/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/core/components/ui/card';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/core/components/ui/alert-dialog';
import EditorLayout from '@/core/components/layout/EditorLayout';
import LeaveGuardDialog from '@/features/editor/components/LeaveGuardDialog';

import { TipTapEditor, type TipTapEditorRef } from '@/components/editor/tiptap/TipTapEditor';

import FrontmatterSidebar from '@/features/editor/components/FrontmatterSidebar';
import PrimaryContentFields from '@/features/editor/components/PrimaryContentFields';
import EditorStatus from '@/features/editor/components/EditorStatus';
import PageMetadataForm from '@/features/editor/components/forms/PageMetaDataForm';
import { countContentFieldWords } from '@/features/editor/components/forms/metadataSchema';
import BannerImageRow from '@/features/editor/components/BannerImageRow';
import CollectionConfigForm from '@/features/editor/components/forms/CollectionConfigForm';

// Modular Hooks
import { usePageIdentifier } from '@/features/editor/hooks/usePageIdentifier';
import { useLayoutManifest } from '@/features/editor/hooks/useLayoutManifest';
import { useFileContent } from '@/features/editor/hooks/useFileContent';
import { useFilePersistence } from '@/features/editor/hooks/useFilePersistence';
import Loader from '@/core/components/ui/Loader';
import {
  getEditorSessionKey,
  hasUserEditedEditorSession,
  normalizeEditorContentForLoad,
  shouldReinitializeEditorSession,
} from '@/features/editor/utils/editorContent';
import { shouldUseCollectionDisplayEditor } from '@/features/editor/utils/editorRoute';
import { getPageListing } from '@/core/services/collectionPage.service';
import { useEditor } from '@/features/editor/contexts/useEditor';
import { getContentFileRaw } from '@/core/services/localFileSystem.service';
import { parseMarkdownString } from '@/core/libraries/markdownParser';
import { generateContentHash } from '@/core/libraries/utils';
import { countWords } from '@/features/editor/utils/wordCount';
import WordCount from '@/features/editor/components/WordCount';
import { registerEditorBridge, type EditorBridge } from '@/features/sync/editorSyncBridge';
import { useServicesSyncStore } from '@/core/services/sync/servicesSyncStore';
import { useIsCloudSite } from '@/features/editor/hooks/useIsCloudSite';
import { useSiteOnlineState } from '@/features/sites/useSiteOnlineState';
import { useLeaveGuard } from '@/features/editor/hooks/useLeaveGuard';
import { pagePublishPath } from '@/features/publishing/routes';
import { toast } from 'sonner';

/**
 * A loading skeleton specifically for the main editor content area.
 */
function EditorLoadingSkeleton() {
  return (
    <div className='mt-[-50px]'>
      <Loader fullScreen />
    </div>
  );

}


/** The slug of the structure node at a path, used to resolve the old object-form collection field. */
function findPageSlug(nodes: StructureNode[], path: string): string | undefined {
  for (const node of nodes) {
    if (node.path === path) return node.slug;
    if (node.children) {
      const nested = findPageSlug(node.children, path);
      if (nested !== undefined) return nested;
    }
  }
  return undefined;
}

/**
 * The internal component that contains the core editor logic and UI.
 * It's wrapped by EditorProvider so it can use the useEditor() hook.
 */
function EditContentPageInternal() {

  // --- 1. Get Data and Identifiers ---
  const { siteId = '' } = useParams<{ siteId: string }>();
  const site = useAppStore(useCallback((state: AppStore) => state.getSiteById(siteId), [siteId]));

  const siteStructure = useMemo(() => site?.manifest.structure || [], [site?.manifest.structure]);
  const allContentFiles = useMemo(() => site?.contentFiles || [], [site?.contentFiles]);
  const siteCollections = useMemo(() => site?.manifest.collections || [], [site?.manifest.collections]);
  const updateAvailablePaths = useServicesSyncStore(
    useCallback((state) => state.statuses[siteId]?.updateAvailable, [siteId]),
  );

  const { isNewFileMode, filePath, collectionContext } = usePageIdentifier({ siteStructure, allContentFiles, siteData: site || null });
  const { status, frontmatter, slug, setSlug, handleFrontmatterChange, replaceFrontmatter, onContentModified, applyPendingSlugChange, resetSlugChange } = useFileContent(siteId, filePath, isNewFileMode, collectionContext);
  const editorRef = useRef<TipTapEditorRef>(null);
  const navigate = useNavigate();
  const layoutManifest = useLayoutManifest(
    siteId,
    site?.manifest,
    collectionContext.isCollectionItem ? collectionContext.collection?.defaultItemLayout : frontmatter?.layout,
  );
  const [bodyWordCount, setWordCount] = useState(0);
  const wordCount = useMemo(
    () => bodyWordCount + countContentFieldWords(layoutManifest, frontmatter),
    [bodyWordCount, layoutManifest, frontmatter],
  );
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [isUnpublishDialogOpen, setIsUnpublishDialogOpen] = useState(false);
  const initializedEditorSignatureRef = useRef<string | null>(null);
  // Session key of the most recent user edit; initialisation must not overwrite it.
  const editedEditorSessionKeyRef = useRef<string | null>(null);
  const currentEditorSessionKeyRef = useRef<string>('');
  currentEditorSessionKeyRef.current = getEditorSessionKey(filePath, isNewFileMode);
  const frozenRightSidebarComponentRef = useRef<ReactNode | null>(null);
  const {
    activeProviderUploadCount,
    hasUnsavedChanges,
    setHasUnsavedChanges,
    setHasUnsavedChangesSinceManualSave,
    setSaveState,
    setContentHash,
    setLastSavedHash,
    saveState,
    editMode,
    registerPageInfo,
    commitHeldEdits,
    discardHeldEdits,
    registerDiscardAction,
    triggerSave,
  } = useEditor();

  // --- Cloud site, for held edits and the unpublish warning. ---
  const isCloudSite = useIsCloudSite(siteId);
  const onlineState = useSiteOnlineState(siteId);
  // While the account is still loading the row kind is `unknown`. A site already known to sync
  // is a cloud site, so a published page must hold. With no sync state at all we cannot know it
  // is cloud, so its published pages keep autosaving (the local rule).
  const hasServicesSyncState = useServicesSyncStore(
    useCallback((state) => Boolean(siteId && state.statuses[siteId]), [siteId]),
  );
  const treatAsCloud = isCloudSite || (onlineState.kind === 'unknown' && hasServicesSyncState);
  const isDraft = frontmatter?.published === false;
  const holdEdits = editMode === 'held';
  const isHomepage =
    frontmatter?.homepage === true || site?.manifest.structure?.[0]?.path === filePath;
  const siteAddress = onlineState.siteUrl
    ? onlineState.siteUrl.replace(/^https?:\/\//, '').replace(/\/+$/, '')
    : 'your site';
  const savedSlugPath = isNewFileMode
    ? [filePath.replace(/^content\/?/, ''), slug.trim()].filter(Boolean).join('/')
    : filePath.replace(/^content\//, '').replace(/\.md$/, '');

  // The provider needs to know whether the open file is published to choose the edit mode.
  // The cleanup that clears it is separate so an edit does not briefly switch back to
  // autosave between updates.
  useEffect(() => {
    if (status !== 'ready' || !frontmatter) {
      registerPageInfo(null);
      return;
    }
    registerPageInfo({
      siteId,
      title: frontmatter.title || 'Page',
      published: frontmatter.published !== false,
    });
  }, [status, siteId, frontmatter, registerPageInfo]);
  useEffect(() => () => registerPageInfo(null), [registerPageInfo]);

  // Closing the window asks first; in-app navigation is handled by the leave guard below.
  const leaveGuard = useLeaveGuard(holdEdits && hasUnsavedChanges);

  // --- Sync bridge: let the engine ask about the open page and reload it after a pull. ---
  // "Dirty" is the pending-autosave window: text typed in the open editor that has not been
  // written to storage yet (autosave fires 2.5 s after the last change). A new page is never
  // autosaved and has no storage path yet, so it is not reported.
  const dirtyPathRef = useRef<string | null>(null);
  dirtyPathRef.current = !isNewFileMode && filePath && hasUnsavedChanges ? filePath : null;
  const openFilePathRef = useRef(filePath);
  openFilePathRef.current = filePath;
  // A live read of the dirty flag: the storage read below is asynchronous, and the person may
  // start typing (or a queued autosave may land) between the engine's check and the replacement.
  const hasUnsavedChangesRef = useRef(hasUnsavedChanges);
  hasUnsavedChangesRef.current = hasUnsavedChanges;

  /**
   * The open page is dirty when it has unsaved edits. New pages have no storage path yet, so
   * they are never reloaded.
   */
  const openPageIsDirty = useCallback(
    (path: string) =>
      openFilePathRef.current === path &&
      (dirtyPathRef.current === path || hasUnsavedChangesRef.current),
    [],
  );

  /**
   * Re-reads a page from storage into the open editor. Returns `false` when the page is dirty
   * (before or during the read) or the read fails, so the caller knows its text was kept.
   */
  const reloadOpenPageFromStorage = useCallback(async (path: string): Promise<boolean> => {
    if (isNewFileMode || openFilePathRef.current !== path) return false;
    if (openPageIsDirty(path)) return false;

    try {
      const raw = await getContentFileRaw(siteId, path);
      if (raw === null) return false;

      // Text arrives while the storage read is in flight; the person's own words win.
      if (openPageIsDirty(path)) return false;

      const parsed = parseMarkdownString(raw);

      // Refresh the in-memory copy so the next save writes what the pull brought in.
      useAppStore.setState((state) => ({
        sites: state.sites.map((site) =>
          site.siteId !== siteId || !site.contentFiles
            ? site
            : {
                ...site,
                contentFiles: site.contentFiles.map((file) =>
                  file.path === path
                    ? { ...file, frontmatter: parsed.frontmatter, content: parsed.content }
                    : file,
                ),
              },
        ),
      }));

      // Replace the frontmatter wholesale: merging would keep keys the remote deleted and would
      // make the saved hash describe a different object than the editor now holds.
      replaceFrontmatter(parsed.frontmatter);
      editorRef.current?.initializeWithContent(normalizeEditorContentForLoad(parsed.content));
      setWordCount(countWords(parsed.content));

      // Treat the pulled page as saved rather than as a fresh edit. The hash uses the editor's
      // own markdown so the change-detection effect does not immediately mark it dirty again.
      const editorMarkdown = editorRef.current?.getMarkdown() ?? parsed.content;
      const hash = generateContentHash(parsed.frontmatter, editorMarkdown);
      setContentHash(hash);
      setLastSavedHash(hash);
      setSaveState('saved');
      setHasUnsavedChanges(false);
      setHasUnsavedChangesSinceManualSave(false);
      return true;
    } catch {
      // Keep the current text; a later sync cycle can try the reload again.
      return false;
    }
  }, [
    siteId,
    isNewFileMode,
    openPageIsDirty,
    replaceFrontmatter,
    setContentHash,
    setLastSavedHash,
    setSaveState,
    setHasUnsavedChanges,
    setHasUnsavedChangesSinceManualSave,
  ]);

  useEffect(() => {
    const bridge: EditorBridge = {
      getOpenDirtyPath: (id) => (id === siteId ? dirtyPathRef.current : null),
      reloadOpenPath: (id, path) => {
        if (id !== siteId || path !== openFilePathRef.current) return;
        if (isNewFileMode || openPageIsDirty(path)) return false;

        void reloadOpenPageFromStorage(path);
        return true;
      },
    };

    registerEditorBridge(bridge);
    return () => registerEditorBridge(null);
  }, [siteId, isNewFileMode, openPageIsDirty, reloadOpenPageFromStorage]);

  const initialSavedContent = useMemo(() => {
    if (isNewFileMode) {
      return undefined;
    }

    const fileData = site?.contentFiles?.find(f => f.path === filePath);
    if (!fileData) {
      return undefined;
    }

    return normalizeEditorContentForLoad(fileData.content || '');
  }, [filePath, isNewFileMode, site?.contentFiles]);

  /**
   * The page's body as it should be saved. The editor is empty until its text loads, and a page
   * that lists a collection has no body editor; both keep the stored body.
   */
  const getBodyMarkdown = useCallback(() => {
    const isLoaded =
      !shouldReinitializeEditorSession(initializedEditorSignatureRef.current, filePath, isNewFileMode) ||
      hasUserEditedEditorSession(editedEditorSessionKeyRef.current, filePath, isNewFileMode);
    return editorRef.current && isLoaded ? editorRef.current.getMarkdown() : (initialSavedContent ?? '');
  }, [filePath, isNewFileMode, initialSavedContent]);

  const { handleDelete } = useFilePersistence({
    siteId,
    filePath,
    isNewFileMode,
    frontmatter,
    slug,
    initialSavedContent,
    holdEdits,
    // A new function each render, on purpose: it is how the hook notices typing and puts off autosave.
    getEditorContent: () => getBodyMarkdown(),
    applyPendingSlugChange
  });

  /**
   * Put the editor and its frontmatter back to what is in storage. Held edits were never
   * written, so the stored copy is the live version.
   */
  const restoreSavedVersion = useCallback(() => {
    const file = site?.contentFiles?.find((f) => f.path === filePath);
    if (!file) return;

    replaceFrontmatter({ ...file.frontmatter });
    resetSlugChange();
    editorRef.current?.initializeWithContent(normalizeEditorContentForLoad(file.content || ''));
    setWordCount(countWords(file.content || ''));

    const markdown = editorRef.current?.getMarkdown() ?? file.content ?? '';
    const hash = generateContentHash(file.frontmatter, markdown);
    setContentHash(hash);
    setLastSavedHash(hash);
    setSaveState('saved');
    setHasUnsavedChanges(false);
    setHasUnsavedChangesSinceManualSave(false);
  }, [
    site?.contentFiles,
    filePath,
    replaceFrontmatter,
    resetSlugChange,
    setContentHash,
    setLastSavedHash,
    setSaveState,
    setHasUnsavedChanges,
    setHasUnsavedChangesSinceManualSave,
  ]);

  useEffect(() => {
    registerDiscardAction(restoreSavedVersion);
    return () => registerDiscardAction(null);
  }, [registerDiscardAction, restoreSavedVersion]);

  /**
   * Unpublish writes the current working copy as a draft. On a held page that includes the
   * person's pending body and frontmatter, so nothing they wrote is lost by the switch.
   */
  const unpublishCurrentPage = useCallback(async () => {
    if (!frontmatter || isNewFileMode) return;

    const nextFrontmatter = { ...frontmatter, published: false };
    const content = getBodyMarkdown();
    const storedSlug = site?.contentFiles?.find((f) => f.path === filePath)?.slug ?? '';

    try {
      // A held address change belongs to the same working copy: apply it as part of the draft.
      const slugResult = await applyPendingSlugChange?.(() => content, () => nextFrontmatter);
      if (slugResult && !slugResult.success) {
        toast.error(slugResult.error || "Couldn't change the address, so the page wasn't unpublished");
        return;
      }
      if (slugResult?.newFilePath) {
        replaceFrontmatter(nextFrontmatter);
        const movedHash = generateContentHash(nextFrontmatter, content);
        setContentHash(movedHash);
        setLastSavedHash(movedHash);
        setSaveState('saved');
        setHasUnsavedChanges(false);
        setHasUnsavedChangesSinceManualSave(false);
        return;
      }

      await useAppStore.getState().updateContentFileOnly(
        siteId,
        { path: filePath, frontmatter: nextFrontmatter, content, slug: storedSlug },
        true,
      );
      replaceFrontmatter(nextFrontmatter);

      const hash = generateContentHash(nextFrontmatter, content);
      setContentHash(hash);
      setLastSavedHash(hash);
      setSaveState('saved');
      setHasUnsavedChanges(false);
      setHasUnsavedChangesSinceManualSave(false);
    } catch (error) {
      toast.error((error as Error).message || "Couldn't unpublish this page");
    }
  }, [
    frontmatter,
    isNewFileMode,
    site?.contentFiles,
    siteId,
    filePath,
    getBodyMarkdown,
    applyPendingSlugChange,
    replaceFrontmatter,
    setContentHash,
    setLastSavedHash,
    setSaveState,
    setHasUnsavedChanges,
    setHasUnsavedChangesSinceManualSave,
  ]);

  /** Unpublish, asking first when the page is a live cloud site's homepage. */
  const requestUnpublish = useCallback(() => {
    if (isHomepage && treatAsCloud && onlineState.online) {
      setIsUnpublishDialogOpen(true);
      return;
    }
    void unpublishCurrentPage();
  }, [isHomepage, treatAsCloud, onlineState.online, unpublishCurrentPage]);

  /** Publish opens the flow; a new file is created through the normal save first. */
  const handlePublish = useCallback(async () => {
    if (!frontmatter?.title.trim()) return;

    if (isNewFileMode) {
      await triggerSave();
      const expectedPath = `${filePath}/${slug.trim()}.md`.replace('//', '/');
      const saved = useAppStore
        .getState()
        .getSiteById(siteId)
        ?.contentFiles?.some((f) => f.path === expectedPath);
      if (!saved) return; // The save's own error toast explains why.
    }

    // The guard must not treat the flow's route change as leaving the page.
    leaveGuard.allowNextNavigation();
    navigate(pagePublishPath(siteId, savedSlugPath));
  }, [frontmatter?.title, isNewFileMode, triggerSave, filePath, slug, siteId, leaveGuard, navigate, savedSlugPath]);

  // Extract stable references to prevent re-renders on content file changes
  const siteManifest = useMemo(() => site?.manifest, [site?.manifest]);
  const layoutFiles = useMemo(() => site?.layoutFiles, [site?.layoutFiles]);
  const themeFiles = useMemo(() => site?.themeFiles, [site?.themeFiles]);
  const isCollectionDisplayPage = shouldUseCollectionDisplayEditor(frontmatter, collectionContext);
  const pageListing = frontmatter ? getPageListing(frontmatter) : null;
  const legacyObjectCollection =
    typeof frontmatter?.collection === 'object' && frontmatter.collection !== null;
  const listedIds = pageListing?.collectionIds ?? [];
  const collectionIdsToCheck =
    listedIds.length > 0
      ? listedIds
      : legacyObjectCollection
        ? [findPageSlug(siteStructure, filePath) ?? slug]
        : [];
  const missingCollection =
    isCollectionDisplayPage &&
    collectionIdsToCheck.length > 0 &&
    !collectionIdsToCheck.some((id) => siteCollections.some((collection) => collection.id === id));

  // Initialize editor with content when data is ready
  useEffect(() => {
    console.log('EditContentPage initialization effect:', {
      status,
      hasContentFiles: !!site?.contentFiles,
      hasEditorRef: !!editorRef.current,
      filePath,
      isCollectionLayout: isCollectionDisplayPage,
    });

    // Collection display pages do not have a body editor.
    if (isCollectionDisplayPage) {
      console.log('Skipping editor initialization - collection layout page');
      // If the page stops listing a collection, its new editor must load the body again.
      initializedEditorSignatureRef.current = null;
      editedEditorSessionKeyRef.current = null;
      return;
    }

    if (status === 'ready' && site?.contentFiles) {
      // Small delay to ensure the editor component is mounted and ref is set
      const timer = setTimeout(() => {
        if (editorRef.current) {
          if (hasUserEditedEditorSession(editedEditorSessionKeyRef.current, filePath, isNewFileMode)) {
            // The user typed before this delayed initialisation ran; loading now
            // would replace their text (and the first save would store nothing).
            initializedEditorSignatureRef.current = getEditorSessionKey(filePath, isNewFileMode);
            return;
          }
          if (isNewFileMode) {
            if (!shouldReinitializeEditorSession(initializedEditorSignatureRef.current, filePath, true)) {
              return;
            }

            // Initialize with empty content for new files
            console.log('Initializing new file mode with empty content');
            editorRef.current.initializeWithContent('');
            setWordCount(0);
            editedEditorSessionKeyRef.current = null;
            initializedEditorSignatureRef.current = getEditorSessionKey(filePath, true);
          } else {
            if (initialSavedContent !== undefined) {
              // Process content and initialize editor
              if (!shouldReinitializeEditorSession(initializedEditorSignatureRef.current, filePath, false)) {
                return;
              }

              const contentToLoad = initialSavedContent;
              console.log('Initializing editor with content:', contentToLoad.substring(0, 200));
              console.log('Initial persisted content length:', contentToLoad.length);

              editorRef.current.initializeWithContent(contentToLoad || '');
              setWordCount(countWords(contentToLoad || ''));
              editedEditorSessionKeyRef.current = null;
              initializedEditorSignatureRef.current = getEditorSessionKey(filePath, false);
            } else {
              console.log('No file data found for path:', filePath);
            }
          }
        } else {
          console.log('Editor ref not ready yet, skipping initialization');
        }
      }, 100); // Small delay to ensure component mounting

      return () => clearTimeout(timer);
    }
  }, [status, filePath, isNewFileMode, initialSavedContent, isCollectionDisplayPage, site?.contentFiles]);

  // --- 2. The Page settings drawer ---
  const rightSidebarComponent = useMemo(() => {
    if (status !== 'ready' || !frontmatter || !siteId || !siteManifest) {
      return null;
    }

    return (
      <FrontmatterSidebar
        siteId={siteId}
        filePath={filePath}
        manifest={siteManifest}
        layoutFiles={layoutFiles}
        themeFiles={themeFiles}
        frontmatter={frontmatter}
        onFrontmatterChange={handleFrontmatterChange}
        isNewFileMode={isNewFileMode}
        slug={slug}
        onSlugChange={setSlug}
        onDelete={handleDelete}
        collectionContext={collectionContext}
        isPublished={frontmatter.published !== false}
        onPublish={() => void handlePublish()}
        onUnpublish={requestUnpublish}
        holdEdits={holdEdits}
      />
    );
  }, [status, frontmatter, siteManifest, layoutFiles, themeFiles, siteId, filePath, handleFrontmatterChange, isNewFileMode, slug, setSlug, handleDelete, collectionContext, handlePublish, requestUnpublish, holdEdits]);

  useEffect(() => {
    if (activeProviderUploadCount === 0) {
      frozenRightSidebarComponentRef.current = rightSidebarComponent;
    }
  }, [activeProviderUploadCount, rightSidebarComponent]);

  const displayedRightSidebarComponent = activeProviderUploadCount > 0
    ? frozenRightSidebarComponentRef.current
    : rightSidebarComponent;

  // --- 3. Determine Page State for Rendering ---
  const isSiteEmpty = siteId && siteStructure.length === 0 && (site?.manifest.collections ?? []).length === 0 && !isNewFileMode;
  const hasUpdateForOpenPage =
    !isNewFileMode && Boolean(filePath) && (updateAvailablePaths?.includes(filePath) ?? false);

  const pageTitle = status === 'ready' && frontmatter?.title
    ? `Editing: ${frontmatter.title} | ${site?.manifest.title || 'Sparktype'}`
    : `Editor - ${site?.manifest.title || 'Sparktype'}`;

  const headerStatus = isSiteEmpty || status !== 'ready' || !frontmatter
    ? null
    : <EditorStatus isDraft={isDraft} />;

  // The header's page actions: Publish while a draft, Unpublish once published, and Update when
  // a published cloud page is holding edits. The old site-level Publish button is gone.
  const headerActions = useMemo(() => {
    if (isSiteEmpty || status !== 'ready' || !frontmatter) return null;

    if (isDraft) {
      return (
        <Button
          type="button"
          size="sm"
          className="bg-green-600 text-white hover:bg-green-700"
          disabled={!frontmatter.title.trim()}
          onClick={() => void handlePublish()}
        >
          Publish
        </Button>
      );
    }

    return (
      <>
        <Button type="button" size="sm" variant="outline" onClick={requestUnpublish}>
          Unpublish
        </Button>
        {holdEdits && hasUnsavedChanges && (
          <Button
            type="button"
            size="sm"
            className="bg-green-600 text-white hover:bg-green-700"
            disabled={saveState === 'saving'}
            onClick={() => void commitHeldEdits()}
          >
            Update
          </Button>
        )}
      </>
    );
  }, [
    isSiteEmpty,
    status,
    frontmatter,
    isDraft,
    holdEdits,
    hasUnsavedChanges,
    saveState,
    handlePublish,
    requestUnpublish,
    commitHeldEdits,
  ]);

  // A site with no pages is managed from the Pages list, which has the one button to start.
  if (isSiteEmpty && siteId) {
    return <Navigate to={`/sites/${siteId}/pages`} replace />;
  }

  // --- 4. Render the UI ---
  return (
    <>
      <title>{pageTitle}</title>
      <EditorLayout
        drawer={isSiteEmpty ? null : displayedRightSidebarComponent}
        headerStatus={headerStatus}
        headerActions={headerActions}
        drawerOpen={drawerOpen}
        onDrawerOpenChange={setDrawerOpen}
      >
        {isSiteEmpty ? null : (
          (() => {
            if (status === 'converting') {
              return <EditorLoadingSkeleton />;
            }
            if (status !== 'ready' || !frontmatter) {
              return <EditorLoadingSkeleton />;
            }
            return (
              <div className='mx-auto flex max-w-[720px] flex-col px-6 pb-16 pt-10 md:pt-14'>
                {hasUpdateForOpenPage && (
                  <div
                    role="status"
                    className="mb-4 rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950"
                  >
                    This page changed on another device. Saving merges your edits with it.
                  </div>
                )}
                <div className="">
                  {/* Context indicator: only a collection item needs to say where it lives. */}
                  {collectionContext.isCollectionItem && (
                  <div className="mb-4">
                    <div className="flex items-center space-x-2">
                      <span className="text-xs uppercase text-muted-foreground font-semibold tracking-wider">
                        {collectionContext.displayName}
                        {collectionContext.isCollectionItem && collectionContext.collection && (
                          <span className='ml-1'>
                            / {collectionContext.collectionItemLayout}
                          </span>
                        )}

                      </span>
                    </div>

                  </div>
                  )}

                  <BannerImageRow
                    siteId={siteId}
                    value={frontmatter.banner_image as ImageRef | undefined}
                    onChange={(banner_image) => handleFrontmatterChange({ banner_image })}
                  />

                  <PrimaryContentFields
                    frontmatter={{ title: frontmatter.title }}
                    onFrontmatterChange={handleFrontmatterChange as (newData: Partial<MarkdownFrontmatter>) => void}
                  />

                  <PageMetadataForm
                    siteId={siteId}
                    frontmatter={frontmatter}
                    onFrontmatterChange={handleFrontmatterChange}
                    layoutManifest={layoutManifest}
                    placement="content"
                  />
                </div>
                <div className="mt-6 flex-1 min-h-0">
                  {isCollectionDisplayPage ? (
                    <Card>
                      <CardHeader>
                        <CardTitle>Display settings</CardTitle>
                        <CardDescription>
                          Choose which collection this page renders and how its items are sorted, paginated, and displayed.
                        </CardDescription>
                      </CardHeader>
                      <CardContent className="space-y-4">
                        {missingCollection && (
                          <p
                            role="status"
                            className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950"
                          >
                            This collection no longer exists
                          </p>
                        )}
                        <CollectionConfigForm
                          siteId={siteId}
                          layoutConfig={frontmatter.layoutConfig}
                          onLayoutConfigChange={(layoutConfig) => {
                            handleFrontmatterChange({ layoutConfig });
                          }}
                        />
                      </CardContent>
                    </Card>
                  ) : (
                    <TipTapEditor
                      ref={editorRef}
                      onContentChange={() => {
                        editedEditorSessionKeyRef.current = currentEditorSessionKeyRef.current;
                        onContentModified();
                        setWordCount(countWords(editorRef.current?.getMarkdown() ?? ''));
                      }}
                      placeholder="Start writing"
                      siteId={siteId}
                      collections={siteCollections}
                    />
                  )}
                </div>
                {!isCollectionDisplayPage && <WordCount count={wordCount} />}
              </div>
            );
          })()
        )}
      </EditorLayout>

      <LeaveGuardDialog
        guard={leaveGuard}
        title={frontmatter?.title || 'this page'}
        onDiscard={discardHeldEdits}
      />

      <AlertDialog open={isUnpublishDialogOpen} onOpenChange={setIsUnpublishDialogOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Unpublish your homepage?</AlertDialogTitle>
            <AlertDialogDescription>
              Visitors to {siteAddress} would see an error. Choose another homepage first, or take
              the site offline.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <div>
            <Button
              type="button"
              variant="link"
              className="h-auto p-0 text-green-600 dark:text-green-400"
              onClick={() => {
                setIsUnpublishDialogOpen(false);
                setDrawerOpen(true);
              }}
            >
              Choose another homepage
            </Button>
          </div>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              className="bg-foreground text-background hover:bg-foreground/90"
              onClick={() => {
                setIsUnpublishDialogOpen(false);
                void unpublishCurrentPage();
              }}
            >
              Unpublish homepage
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

/**
 * The main exported component - EditorProvider is now available at app level.
 */
export default function EditContentPage() {
  return <EditContentPageInternal />;
}
