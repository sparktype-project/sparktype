// src/pages/sites/edit/EditContentPage.tsx

import { useMemo, useEffect, useRef, useCallback, useState, type ReactNode } from 'react';
import { useParams } from 'react-router-dom';

// Global State and UI Management
import { useUIStore } from '@/core/state/uiStore';
import { useAppStore } from '@/core/state/useAppStore';
import { type AppStore } from '@/core/state/useAppStore';
import { type ImageRef, type MarkdownFrontmatter } from '@/core/types';

// UI Components
import { Button } from '@/core/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/core/components/ui/card';
import { FilePlus } from 'lucide-react';
import ThreeColumnLayout from '@/core/components/layout/ThreeColumnLayout';
import LeftSidebar from '@/features/editor/components/LeftSidebar';
import NewPageDialog from '@/features/editor/components/NewPageDialog';

import { TipTapEditor, type TipTapEditorRef } from '@/components/editor/tiptap/TipTapEditor';

import FrontmatterSidebar from '@/features/editor/components/FrontmatterSidebar';
import PrimaryContentFields from '@/features/editor/components/PrimaryContentFields';
import EditorStatus from '@/features/editor/components/EditorStatus';
import BannerImageRow from '@/features/editor/components/BannerImageRow';
import CollectionConfigForm from '@/features/editor/components/forms/CollectionConfigForm';

// Modular Hooks
import { usePageIdentifier } from '@/features/editor/hooks/usePageIdentifier';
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
import { useEditor } from '@/features/editor/contexts/useEditor';
import { getContentFileRaw } from '@/core/services/localFileSystem.service';
import { parseMarkdownString } from '@/core/libraries/markdownParser';
import { generateContentHash } from '@/core/libraries/utils';
import { countWords } from '@/features/editor/utils/wordCount';
import WordCount from '@/features/editor/components/WordCount';
import { registerEditorBridge, type EditorBridge } from '@/features/sync/editorSyncBridge';
import { useServicesSyncStore } from '@/core/services/sync/servicesSyncStore';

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
  const { status, frontmatter, slug, setSlug, handleFrontmatterChange, replaceFrontmatter, onContentModified, applyPendingSlugChange } = useFileContent(siteId, filePath, isNewFileMode, collectionContext);
  const editorRef = useRef<TipTapEditorRef>(null);
  const [wordCount, setWordCount] = useState(0);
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
  } = useEditor();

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

  const { handleDelete } = useFilePersistence({
    siteId,
    filePath,
    isNewFileMode,
    frontmatter,
    slug,
    initialSavedContent,
    getEditorContent: () => {
      // Get content from editor ref if available
      if (editorRef.current) {
        return editorRef.current.getMarkdown();
      }
      return '';
    },
    applyPendingSlugChange
  });

  // Extract stable references to prevent re-renders on content file changes
  const siteManifest = useMemo(() => site?.manifest, [site?.manifest]);
  const layoutFiles = useMemo(() => site?.layoutFiles, [site?.layoutFiles]);
  const themeFiles = useMemo(() => site?.themeFiles, [site?.themeFiles]);
  const isCollectionDisplayPage = shouldUseCollectionDisplayEditor(frontmatter, collectionContext);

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

  // --- 2. Manage Sidebars via UI Store ---
  const { leftSidebarContent, rightSidebarContent, setLeftAvailable, setRightAvailable, setLeftSidebarContent, setRightSidebarContent } = useUIStore(state => state.sidebar);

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
      />
    );
  }, [status, frontmatter, siteManifest, layoutFiles, themeFiles, siteId, filePath, handleFrontmatterChange, isNewFileMode, slug, setSlug, handleDelete, collectionContext]);

  useEffect(() => {
    if (activeProviderUploadCount === 0) {
      frozenRightSidebarComponentRef.current = rightSidebarComponent;
    }
  }, [activeProviderUploadCount, rightSidebarComponent]);

  const displayedRightSidebarComponent = activeProviderUploadCount > 0
    ? frozenRightSidebarComponentRef.current
    : rightSidebarComponent;

  useEffect(() => {
    setLeftAvailable(true);
    setLeftSidebarContent(<LeftSidebar />);
    return () => { setLeftAvailable(false); setLeftSidebarContent(null); };
  }, [setLeftAvailable, setLeftSidebarContent]);

  useEffect(() => {
    if (displayedRightSidebarComponent) {
      setRightAvailable(true);
      setRightSidebarContent(displayedRightSidebarComponent);
    } else {
      setRightAvailable(false);
      setRightSidebarContent(null);
    }
  }, [displayedRightSidebarComponent, setRightAvailable, setRightSidebarContent]);

  useEffect(() => {
    return () => {
      setRightAvailable(false);
      setRightSidebarContent(null);
    };
  }, [setRightAvailable, setRightSidebarContent]);

  // --- 3. Determine Page State for Rendering ---
  const isSiteEmpty = siteId && siteStructure.length === 0 && (site?.manifest.collections ?? []).length === 0 && !isNewFileMode;
  const hasUpdateForOpenPage =
    !isNewFileMode && Boolean(filePath) && (updateAvailablePaths?.includes(filePath) ?? false);

  const pageTitle = status === 'ready' && frontmatter?.title
    ? `Editing: ${frontmatter.title} | ${site?.manifest.title || 'Sparktype'}`
    : `Editor - ${site?.manifest.title || 'Sparktype'}`;

  const headerStatus = isSiteEmpty || status !== 'ready' || !frontmatter
    ? null
    : <EditorStatus isDraft={frontmatter.published === false} />;

  // --- 4. Render the UI ---
  return (
    <>
      <title>{pageTitle}</title>
      <ThreeColumnLayout
        leftSidebar={leftSidebarContent}
        rightSidebar={isSiteEmpty ? null : rightSidebarContent}
        headerStatus={headerStatus}
      >
        {isSiteEmpty ? (
          <div className="flex flex-col items-center justify-center h-full text-center p-8 bg-background">
            <h2 className="text-2xl font-bold mb-2">Create your first page</h2>
            <p className="mb-2 max-w-md">“It’s a new dawn, it’s a new day, it’s a new life for me, and I’m feeling good.”</p>
            <p className='text-xs text-muted-foreground mb-6'>– Nina Simone</p>
            <div className="flex gap-4">
              <NewPageDialog siteId={siteId}><Button size="lg"><FilePlus className="mr-2 h-5 w-5" /> Create a page</Button></NewPageDialog>
            </div>
          </div>
        ) : (
          (() => {
            if (status === 'converting') {
              return <EditorLoadingSkeleton />;
            }
            if (status !== 'ready' || !frontmatter) {
              return <EditorLoadingSkeleton />;
            }
            return (
              <div className='container mx-auto flex flex-col max-w-[900px] p-4 md:p-6'>
                {hasUpdateForOpenPage && (
                  <div
                    role="status"
                    className="mb-4 rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950"
                  >
                    This page changed on another device. Saving merges your edits with it.
                  </div>
                )}
                <div className="">
                  {/* Context Indicator */}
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

                  <BannerImageRow
                    siteId={siteId}
                    value={frontmatter.banner_image as ImageRef | undefined}
                    onChange={(banner_image) => handleFrontmatterChange({ banner_image })}
                  />

                  <PrimaryContentFields
                    frontmatter={{ title: frontmatter.title }}
                    onFrontmatterChange={handleFrontmatterChange as (newData: Partial<MarkdownFrontmatter>) => void}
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
                      <CardContent>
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
      </ThreeColumnLayout>
    </>
  );
}

/**
 * The main exported component - EditorProvider is now available at app level.
 */
export default function EditContentPage() {
  return <EditContentPageInternal />;
}
