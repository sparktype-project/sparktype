import { renderHook, act } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { useAppStore } from '@/core/state/useAppStore';
import { useEditor } from '@/features/editor/contexts/useEditor';
import { useFileContent } from '../useFileContent';
import type { CollectionContext } from '@/core/services/collectionContext.service';

vi.mock('@/core/state/useAppStore', () => ({
  useAppStore: vi.fn(),
}));

vi.mock('@/features/editor/contexts/useEditor', () => ({
  useEditor: vi.fn(),
}));

const mockUseAppStore = vi.mocked(useAppStore);
const mockUseEditor = vi.mocked(useEditor);

const COLLECTION_CONTEXT: CollectionContext = {
  isCollectionItem: false,
  contextType: 'page',
  displayName: 'Page',
  isNewFile: false,
};

const site = {
  siteId: 'site-1',
  manifest: { title: 'Site' },
  contentFiles: [
    {
      path: 'content/posts.md',
      slug: 'posts',
      content: 'Body',
      frontmatter: { title: 'Posts', layout: 'page', description: 'Old description' },
    },
  ],
};

function wrapper({ children }: { children: ReactNode }) {
  return <MemoryRouter>{children}</MemoryRouter>;
}

describe('useFileContent new files', () => {
  beforeEach(() => {
    mockUseAppStore.mockImplementation((selector: unknown) => {
      const state = {
        getSiteById: () => ({ ...site, contentFiles: site.contentFiles, manifest: { ...site.manifest, collections: [] } }),
        isSlugChangeInProgress: () => false,
      };

      return typeof selector === 'function'
        ? (selector as (value: typeof state) => unknown)(state)
        : state;
    });

    mockUseEditor.mockReturnValue({
      setHasUnsavedChanges: vi.fn(),
      setHasUnsavedChangesSinceManualSave: vi.fn(),
    } as unknown as ReturnType<typeof useEditor>);
  });

  test('a new page starts as a draft', () => {
    const { result } = renderHook(
      () => useFileContent('site-1', 'content', true, COLLECTION_CONTEXT),
      { wrapper },
    );

    expect(result.current.frontmatter).toMatchObject({ published: false });
    expect(result.current.frontmatter).not.toHaveProperty('displayCollection');
  });

  test('a new collection item starts as a draft', () => {
    const collectionContext: CollectionContext = {
      isCollectionItem: true,
      contextType: 'collection-item',
      displayName: 'Posts',
      isNewFile: true,
      collection: { id: 'posts', defaultItemLayout: 'post' },
      collectionItemLayout: 'post',
    } as unknown as CollectionContext;

    const { result } = renderHook(
      () => useFileContent('site-1', 'content/posts', true, collectionContext),
      { wrapper },
    );

    expect(result.current.frontmatter).toMatchObject({ published: false, layout: 'post' });
    expect(result.current.frontmatter).not.toHaveProperty('displayCollection');
  });
});

describe('useFileContent existing files', () => {
  beforeEach(() => {
    mockUseAppStore.mockImplementation((selector: unknown) => {
      const state = {
        getSiteById: () => site,
        isSlugChangeInProgress: () => false,
      };

      return typeof selector === 'function'
        ? (selector as (value: typeof state) => unknown)(state)
        : state;
    });

    mockUseEditor.mockReturnValue({
      setHasUnsavedChanges: vi.fn(),
      setHasUnsavedChangesSinceManualSave: vi.fn(),
    } as unknown as ReturnType<typeof useEditor>);
  });

  test('opening a page does not add displayCollection to its frontmatter', () => {
    const { result } = renderHook(
      () => useFileContent('site-1', 'content/posts.md', false, COLLECTION_CONTEXT),
      { wrapper },
    );

    expect(result.current.frontmatter).toEqual({
      title: 'Posts',
      layout: 'page',
      description: 'Old description',
    });
    expect(result.current.frontmatter).not.toHaveProperty('displayCollection');
  });
});

describe('useFileContent.replaceFrontmatter', () => {
  beforeEach(() => {
    mockUseAppStore.mockImplementation((selector: unknown) => {
      const state = {
        getSiteById: () => site,
        isSlugChangeInProgress: () => false,
      };

      return typeof selector === 'function'
        ? (selector as (value: typeof state) => unknown)(state)
        : state;
    });

    mockUseEditor.mockReturnValue({
      setHasUnsavedChanges: vi.fn(),
      setHasUnsavedChangesSinceManualSave: vi.fn(),
    } as unknown as ReturnType<typeof useEditor>);
  });

  test('replaces the whole frontmatter and does not mark the page dirty', () => {
    const { result } = renderHook(
      () => useFileContent('site-1', 'content/posts.md', false, COLLECTION_CONTEXT),
      { wrapper },
    );

    expect(result.current.status).toBe('ready');
    expect(result.current.frontmatter).toMatchObject({ description: 'Old description' });

    const editor = mockUseEditor.mock.results[0].value as unknown as {
      setHasUnsavedChanges: ReturnType<typeof vi.fn>;
    };
    editor.setHasUnsavedChanges.mockClear();

    act(() => {
      result.current.replaceFrontmatter({ title: 'Posts', layout: 'page' });
    });

    // A key removed remotely (description) is gone, not merged back in.
    expect(result.current.frontmatter).toEqual({ title: 'Posts', layout: 'page' });
    expect(editor.setHasUnsavedChanges).not.toHaveBeenCalled();
  });
});
