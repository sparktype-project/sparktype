import { forwardRef, useImperativeHandle, type ReactNode } from 'react';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import EditContentPage from '../EditContentPage';
import { useAppStore } from '@/core/state/useAppStore';
import { useUIStore } from '@/core/state/uiStore';
import { usePageIdentifier } from '@/features/editor/hooks/usePageIdentifier';
import { useFileContent } from '@/features/editor/hooks/useFileContent';
import { useFilePersistence } from '@/features/editor/hooks/useFilePersistence';
import { useEditor } from '@/features/editor/contexts/useEditor';
import { useServicesSyncStore } from '@/core/services/sync/servicesSyncStore';
import { getContentFileRaw } from '@/core/services/localFileSystem.service';
import { generateContentHash } from '@/core/libraries/utils';
import type { Collection } from '@/core/types';

vi.mock('@/core/state/useAppStore', () => ({
  useAppStore: vi.fn(),
}));

vi.mock('@/core/state/uiStore', () => ({
  useUIStore: vi.fn(),
}));

vi.mock('@/features/editor/hooks/usePageIdentifier', () => ({
  usePageIdentifier: vi.fn(),
}));

vi.mock('@/features/editor/hooks/useFileContent', () => ({
  useFileContent: vi.fn(),
}));

vi.mock('@/features/editor/hooks/useFilePersistence', () => ({
  useFilePersistence: vi.fn(),
}));

vi.mock('@/features/editor/contexts/useEditor', () => ({
  useEditor: vi.fn(),
}));

vi.mock('@/core/services/localFileSystem.service', () => ({
  getContentFileRaw: vi.fn(),
}));

const { registerEditorBridgeMock, editorState } = vi.hoisted(() => ({
  registerEditorBridgeMock: vi.fn(),
  editorState: { content: 'Body copy', initializedWith: [] as string[] },
}));

vi.mock('@/features/sync/editorSyncBridge', () => ({
  registerEditorBridge: registerEditorBridgeMock,
}));

vi.mock('@/core/components/layout/EditorLayout', () => ({
  default: ({ children, headerStatus, drawer }: { children: ReactNode; headerStatus?: ReactNode; drawer?: ReactNode }) => (
    <div>
      <div data-testid="header-status">{headerStatus}</div>
      <div data-testid="drawer">{drawer}</div>
      {children}
    </div>
  ),
}));

vi.mock('@/features/editor/components/NewPageDialog', () => ({
  default: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}));

vi.mock('@/features/editor/components/FrontmatterSidebar', () => ({
  default: () => <div data-testid="frontmatter-sidebar" />,
}));

vi.mock('@/features/editor/components/BannerImageRow', () => ({
  default: ({ value, onChange }: { value?: { src: string }; onChange: (next: unknown) => void }) => (
    <button type="button" data-testid="banner-row" onClick={() => onChange({ serviceId: 'local', src: 'new.jpg' })}>
      {value ? value.src : 'no banner'}
    </button>
  ),
}));

vi.mock('@/features/editor/components/PrimaryContentFields', () => ({
  default: () => <div data-testid="primary-content-fields" />,
}));

vi.mock('@/features/editor/components/forms/CollectionConfigForm', () => ({
  default: ({ layoutConfig }: { layoutConfig?: { collectionId?: string } }) => (
    <div data-testid="collection-config-form">{layoutConfig?.collectionId ?? 'none'}</div>
  ),
}));

vi.mock('@/core/components/ui/Loader', () => ({
  default: () => <div data-testid="loader" />,
}));

vi.mock('@/components/editor/tiptap/TipTapEditor', () => ({
  TipTapEditor: forwardRef(function MockTipTapEditor(
    { onContentChange, placeholder }: { onContentChange: () => void; placeholder?: string },
    ref,
  ) {
    useImperativeHandle(ref, () => ({
      getMarkdown: () => editorState.content,
      initializeWithContent: (markdown: string) => {
        editorState.content = markdown;
        editorState.initializedWith.push(markdown);
      },
    }));

    return (
      <button data-testid="tiptap-editor" data-placeholder={placeholder} onClick={onContentChange} type="button">
        Editor
      </button>
    );
  }),
}));

const UPDATE_BANNER_COPY =
  'This page changed on another device. Saving merges your edits with it.';

const mockUseAppStore = vi.mocked(useAppStore);
const mockUseUIStore = vi.mocked(useUIStore);
const mockUsePageIdentifier = vi.mocked(usePageIdentifier);
const mockUseFileContent = vi.mocked(useFileContent);
const mockUseFilePersistence = vi.mocked(useFilePersistence);
const mockUseEditor = vi.mocked(useEditor);
const mockGetContentFileRaw = vi.mocked(getContentFileRaw);

const editor = {
  saveState: 'saved',
  triggerSave: vi.fn(),
  hasUnsavedChanges: false,
  setHasUnsavedChanges: vi.fn(),
  setHasUnsavedChangesSinceManualSave: vi.fn(),
  setSaveState: vi.fn(),
  setContentHash: vi.fn(),
  setLastSavedHash: vi.fn(),
};

const fileContent = {
  handleFrontmatterChange: vi.fn(),
  replaceFrontmatter: vi.fn(),
  onContentModified: vi.fn(),
};

let currentSite: {
  manifest: { title: string; structure: unknown[]; collections: Collection[]; theme: { name: string; config: Record<string, unknown> } };
  contentFiles: unknown[];
  layoutFiles: unknown[];
  themeFiles: unknown[];
} = {
  manifest: {
    title: 'Fixture Site',
    structure: [
      {
        type: 'page',
        title: 'Posts',
        path: 'content/posts.md',
        slug: 'posts',
      },
    ],
    collections: [],
    theme: {
      name: 'starter',
      config: {},
    },
  },
  contentFiles: [
    {
      path: 'content/posts.md',
      content: 'Intro copy',
      slug: 'posts',
      frontmatter: {
        title: 'Posts',
        layout: 'listing',
      },
    },
  ],
  layoutFiles: [],
  themeFiles: [],
};

function pageTree() {
  return (
    <MemoryRouter initialEntries={['/sites/site-1/edit/content/posts']}>
      <Routes>
        <Route path="/sites/:siteId/edit/content/:slug" element={<EditContentPage />} />
      </Routes>
    </MemoryRouter>
  );
}

function renderPage() {
  return render(pageTree());
}

interface TestEditorBridge {
  getOpenDirtyPath(siteId: string): string | null;
  reloadOpenPath(siteId: string, path: string): boolean | void;
}

function registeredBridge(): TestEditorBridge | null {
  const calls = registerEditorBridgeMock.mock.calls;

  for (let index = calls.length - 1; index >= 0; index -= 1) {
    if (calls[index][0]) return calls[index][0] as TestEditorBridge;
  }

  return null;
}

function useBodyPage(extraFrontmatter: Record<string, unknown> = {}) {
  mockUseFileContent.mockReturnValue({
    status: 'ready',
    frontmatter: {
      title: 'Posts',
      description: 'Standalone page',
      layout: 'listing',
      displayCollection: false,
      ...extraFrontmatter,
    },
    slug: 'posts',
    setSlug: vi.fn(),
    handleFrontmatterChange: fileContent.handleFrontmatterChange,
    replaceFrontmatter: fileContent.replaceFrontmatter,
    onContentModified: fileContent.onContentModified,
    applyPendingSlugChange: vi.fn(),
    hasPendingSlugChange: false,
  });
}

describe('EditContentPage', () => {
  beforeEach(() => {
    useServicesSyncStore.setState({ statuses: {} });
    editor.hasUnsavedChanges = false;
    editorState.content = 'Body copy';
    editorState.initializedWith = [];
    mockGetContentFileRaw.mockReset();
    mockGetContentFileRaw.mockResolvedValue(null);
    (mockUseAppStore as unknown as { setState: ReturnType<typeof vi.fn> }).setState = vi.fn();
    mockUseAppStore.mockImplementation((selector: unknown) => {
      const state = {
        getSiteById: () => currentSite,
      };

      if (typeof selector === 'function') {
        return selector(state);
      }

      return state;
    });

    mockUseUIStore.mockImplementation((selector: unknown) => {
      const state = {
        sidebar: {
          leftSidebarContent: null,
          rightSidebarContent: null,
          setLeftAvailable: vi.fn(),
          setRightAvailable: vi.fn(),
          setLeftSidebarContent: vi.fn(),
          setRightSidebarContent: vi.fn(),
        },
      };

      if (typeof selector === 'function') {
        return selector(state);
      }

      return state;
    });

    mockUsePageIdentifier.mockReturnValue({
      siteId: 'site-1',
      isNewFileMode: false,
      filePath: 'content/posts.md',
      collectionContext: {
        isCollectionItem: false,
        contextType: 'page',
        displayName: 'Page',
        isNewFile: false,
      },
    });

    mockUseFileContent.mockReturnValue({
      status: 'ready',
      frontmatter: {
        title: 'Posts',
        description: 'Collection landing page',
        layout: 'listing',
        displayCollection: true,
        layoutConfig: {
          collectionId: 'posts',
          layout: 'post',
        },
      },
      slug: 'posts',
      setSlug: vi.fn(),
      handleFrontmatterChange: fileContent.handleFrontmatterChange,
      replaceFrontmatter: fileContent.replaceFrontmatter,
      onContentModified: fileContent.onContentModified,
      applyPendingSlugChange: vi.fn(),
      hasPendingSlugChange: false,
    });

    mockUseFilePersistence.mockReturnValue({
      handleDelete: vi.fn(),
    });

    mockUseEditor.mockImplementation(() => ({
      activeProviderUploadCount: 0,
      hasUnsavedChanges: editor.hasUnsavedChanges,
      setHasUnsavedChanges: editor.setHasUnsavedChanges,
      setHasUnsavedChangesSinceManualSave: editor.setHasUnsavedChangesSinceManualSave,
      setSaveState: editor.setSaveState,
      setContentHash: editor.setContentHash,
      setLastSavedHash: editor.setLastSavedHash,
    }) as unknown as ReturnType<typeof useEditor>);

    currentSite = {
      manifest: {
        title: 'Fixture Site',
        structure: [
          {
            type: 'page',
            title: 'Posts',
            path: 'content/posts.md',
            slug: 'posts',
          },
        ],
        collections: [],
        theme: {
          name: 'starter',
          config: {},
        },
      },
      contentFiles: [
        {
          path: 'content/posts.md',
          content: 'Intro copy',
          slug: 'posts',
          frontmatter: {
            title: 'Posts',
            layout: 'listing',
          },
        },
      ],
      layoutFiles: [],
      themeFiles: [],
    };
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  test('the editor asks for writing, not for content', () => {
    useBodyPage();
    renderPage();
    expect(screen.getByTestId('tiptap-editor')).toHaveAttribute('data-placeholder', 'Start writing');
  });

  test('the page settings go in the drawer and there is no page tree', () => {
    useBodyPage();
    renderPage();
    expect(within(screen.getByTestId('drawer')).getByTestId('frontmatter-sidebar')).toBeInTheDocument();
    expect(screen.queryByTestId('left-sidebar')).not.toBeInTheDocument();
  });

  test('the word count follows the loaded page and what is typed', async () => {
    useBodyPage();
    renderPage();
    expect(await screen.findByText('2 words')).toBeInTheDocument();

    editorState.content = 'one two three';
    act(() => screen.getByTestId('tiptap-editor').click());
    expect(screen.getByText('3 words')).toBeInTheDocument();
  });

  test('the banner row shows the page banner_image and writes changes back to the frontmatter', async () => {
    useBodyPage({ banner_image: { serviceId: 'local', src: 'old.jpg' } });
    renderPage();
    const row = screen.getByTestId('banner-row');
    expect(row).toHaveTextContent('old.jpg');

    act(() => row.click());
    expect(fileContent.handleFrontmatterChange).toHaveBeenCalledWith({
      banner_image: { serviceId: 'local', src: 'new.jpg' },
    });
  });

  test('a page without a banner shows the empty row', () => {
    useBodyPage();
    renderPage();
    expect(screen.getByTestId('banner-row')).toHaveTextContent('no banner');
  });

  test('header status: a page held back as a draft reads Draft', () => {
    useBodyPage({ published: false });
    renderPage();
    expect(screen.getByTestId('header-status')).toHaveTextContent('Draft');
  });

  test('header status: a live page reads Published', () => {
    useBodyPage();
    renderPage();
    expect(screen.getByTestId('header-status')).toHaveTextContent('Published');
  });

  test('shows collection display configuration when the toggle is enabled', async () => {
    renderPage();

    expect(await screen.findByTestId('collection-config-form')).toHaveTextContent('posts');
    expect(screen.queryByTestId('tiptap-editor')).not.toBeInTheDocument();
    expect(screen.queryByTestId('loader')).not.toBeInTheDocument();
  });

  test('renders the editor for a collection item on a site with no navigation pages', async () => {
    currentSite.manifest.structure = [];
    currentSite.manifest.collections = [
      { id: 'posts', name: 'Posts', contentPath: 'content/posts', defaultItemLayout: 'post' },
    ];
    mockUsePageIdentifier.mockReturnValue({
      siteId: 'site-1',
      isNewFileMode: false,
      filePath: 'content/posts/first-post.md',
      collectionContext: {
        isCollectionItem: true,
        contextType: 'collection-item',
        displayName: 'Posts',
        isNewFile: false,
      },
    });
    mockUseFileContent.mockReturnValue({
      status: 'ready',
      frontmatter: {
        title: 'First Post',
        description: 'A collection item',
        layout: 'post',
        displayCollection: false,
      },
      slug: 'posts/first-post',
      setSlug: vi.fn(),
      handleFrontmatterChange: vi.fn(),
      replaceFrontmatter: vi.fn(),
      onContentModified: vi.fn(),
      applyPendingSlugChange: vi.fn(),
      hasPendingSlugChange: false,
    });

    renderPage();

    expect(await screen.findByTestId('tiptap-editor')).toBeInTheDocument();
    expect(screen.queryByText('Create your first page')).not.toBeInTheDocument();
  });

  test('keeps the body editor when the toggle is disabled', async () => {
    mockUseFileContent.mockReturnValue({
      status: 'ready',
      frontmatter: {
        title: 'About',
        description: 'Standalone page',
        layout: 'listing',
        displayCollection: false,
      },
      slug: 'about',
      setSlug: vi.fn(),
      handleFrontmatterChange: vi.fn(),
      replaceFrontmatter: vi.fn(),
      onContentModified: vi.fn(),
      applyPendingSlugChange: vi.fn(),
      hasPendingSlugChange: false,
    });

    renderPage();

    expect(await screen.findByTestId('tiptap-editor')).toBeInTheDocument();
    expect(screen.queryByTestId('collection-config-form')).not.toBeInTheDocument();
  });

  test('defaults legacy pages without the toggle to the body editor', async () => {
    mockUseFileContent.mockReturnValue({
      status: 'ready',
      frontmatter: {
        title: 'Legacy page',
        description: 'Standalone page',
        layout: 'page',
      },
      slug: 'legacy-page',
      setSlug: vi.fn(),
      handleFrontmatterChange: vi.fn(),
      replaceFrontmatter: vi.fn(),
      onContentModified: vi.fn(),
      applyPendingSlugChange: vi.fn(),
      hasPendingSlugChange: false,
    });

    renderPage();
    expect(await screen.findByTestId('tiptap-editor')).toBeInTheDocument();
    expect(screen.queryByTestId('collection-config-form')).not.toBeInTheDocument();
  });

  test('shows the update banner only for the open page and clears it when it is no longer waiting', async () => {
    mockUseFileContent.mockReturnValue({
      status: 'ready',
      frontmatter: {
        title: 'Posts',
        description: 'Standalone page',
        layout: 'page',
        displayCollection: false,
      },
      slug: 'posts',
      setSlug: vi.fn(),
      handleFrontmatterChange: vi.fn(),
      replaceFrontmatter: vi.fn(),
      onContentModified: vi.fn(),
      applyPendingSlugChange: vi.fn(),
      hasPendingSlugChange: false,
    });
    useServicesSyncStore.setState({
      statuses: {
        'site-1': { status: 'synced', updateAvailable: ['content/other.md'] },
      },
    });

    renderPage();

    expect(await screen.findByTestId('tiptap-editor')).toBeInTheDocument();
    expect(screen.queryByText(UPDATE_BANNER_COPY)).not.toBeInTheDocument();

    act(() => {
      useServicesSyncStore.setState({
        statuses: {
          'site-1': {
            status: 'synced',
            updateAvailable: ['content/other.md', 'content/posts.md'],
          },
        },
      });
    });

    expect(screen.getByText(UPDATE_BANNER_COPY)).toBeInTheDocument();

    act(() => {
      useServicesSyncStore.setState({
        statuses: { 'site-1': { status: 'synced', updateAvailable: ['content/other.md'] } },
      });
    });

    expect(screen.queryByText(UPDATE_BANNER_COPY)).not.toBeInTheDocument();
  });

  test('does not reload a dirty page and reports that the reload was refused', async () => {
    useBodyPage();
    editor.hasUnsavedChanges = true;

    renderPage();
    await screen.findByTestId('tiptap-editor');

    const reloaded = registeredBridge()?.reloadOpenPath('site-1', 'content/posts.md');

    expect(reloaded).toBe(false);
    expect(mockGetContentFileRaw).not.toHaveBeenCalled();
    expect(editorState.initializedWith).not.toContain('Remote copy');
  });

  test('replaces a clean page and keeps it saved instead of dirty', async () => {
    useBodyPage();
    mockGetContentFileRaw.mockResolvedValue(
      '---\ntitle: Posts\nlayout: listing\n---\n\nRemote copy',
    );

    renderPage();
    await screen.findByTestId('tiptap-editor');

    const reloaded = registeredBridge()?.reloadOpenPath('site-1', 'content/posts.md');

    expect(reloaded).toBe(true);
    await waitFor(() => expect(editorState.content).toBe('Remote copy'));

    const parsedFrontmatter = { title: 'Posts', layout: 'listing' };
    const savedHash = generateContentHash(parsedFrontmatter, 'Remote copy');

    expect(fileContent.replaceFrontmatter).toHaveBeenCalledWith(parsedFrontmatter);
    expect(fileContent.handleFrontmatterChange).not.toHaveBeenCalled();
    expect(editor.setContentHash).toHaveBeenLastCalledWith(savedHash);
    expect(editor.setLastSavedHash).toHaveBeenLastCalledWith(savedHash);
    expect(editor.setHasUnsavedChanges).toHaveBeenLastCalledWith(false);
    expect(editor.setSaveState).toHaveBeenLastCalledWith('saved');
    // No content-modified signal, so the pending-autosave path is never entered.
    expect(fileContent.onContentModified).not.toHaveBeenCalled();
  });

  test('abandons a reload when the page becomes dirty while storage is being read', async () => {
    useBodyPage();
    let finishRead: (raw: string) => void = () => {};
    mockGetContentFileRaw.mockImplementation(
      () =>
        new Promise<string | null>((resolve) => {
          finishRead = resolve;
        }),
    );

    const view = renderPage();
    await screen.findByTestId('tiptap-editor');
    const initialisedBeforeReload = editorState.initializedWith.length;

    const reloaded = registeredBridge()?.reloadOpenPath('site-1', 'content/posts.md');
    expect(reloaded).toBe(true);

    editor.hasUnsavedChanges = true;
    view.rerender(pageTree());

    await act(async () => {
      finishRead('---\ntitle: Posts\nlayout: listing\n---\n\nRemote copy');
      await Promise.resolve();
    });

    expect(editorState.initializedWith.length).toBe(initialisedBeforeReload);
    expect(fileContent.replaceFrontmatter).not.toHaveBeenCalled();
    expect(editor.setContentHash).not.toHaveBeenCalled();
  });

  test('registers the open page with the sync bridge on mount and clears it on unmount', () => {
    registerEditorBridgeMock.mockClear();
    mockUseEditor.mockReturnValue({
      activeProviderUploadCount: 0,
      hasUnsavedChanges: true,
    } as ReturnType<typeof useEditor>);

    const view = renderPage();

    expect(registerEditorBridgeMock).toHaveBeenCalledTimes(1);
    const bridge = registerEditorBridgeMock.mock.calls[0][0] as {
      getOpenDirtyPath: (siteId: string) => string | null;
    } | null;

    expect(bridge).not.toBeNull();
    expect(bridge?.getOpenDirtyPath('site-1')).toBe('content/posts.md');
    expect(bridge?.getOpenDirtyPath('site-2')).toBeNull();

    view.unmount();

    expect(registerEditorBridgeMock).toHaveBeenLastCalledWith(null);
  });
});
