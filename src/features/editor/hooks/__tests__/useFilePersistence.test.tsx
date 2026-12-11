import { act, fireEvent, render, screen } from '@testing-library/react';
import { useMemo, useState, type ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { generateContentHash } from '@/core/libraries/utils';
import { AUTOSAVE_DELAY } from '@/config/editorConfig';
import { EditorContext, type EditorContextType, type SaveState } from '@/features/editor/contexts/EditorContext';
import { useFilePersistence } from '../useFilePersistence';
import { useUnloadPrompt } from '../useUnloadPrompt';

const navigate = vi.fn();
const addOrUpdateContentFile = vi.fn();
const updateContentFileOnly = vi.fn();
const deleteContentFileAndState = vi.fn();
const getSiteById = vi.fn();

vi.mock('react-router-dom', () => ({
  useNavigate: () => navigate,
}));

vi.mock('@/core/state/useAppStore', () => {
  const useAppStore = vi.fn();
  Object.assign(useAppStore, {
    getState: () => ({
      addOrUpdateContentFile,
      updateContentFileOnly,
      deleteContentFileAndState,
      getSiteById,
    }),
  });

  return { useAppStore };
});

vi.mock('../useUnloadPrompt', () => ({
  useUnloadPrompt: vi.fn(),
}));

function EditorHarness({
  children,
  initialSaveState = 'pending',
}: {
  children: ReactNode;
  initialSaveState?: SaveState;
}) {
  const [saveState, setSaveState] = useState<SaveState>(initialSaveState);
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(true);
  const [hasUnsavedChangesSinceManualSave, setHasUnsavedChangesSinceManualSave] = useState(true);
  const [lastSaveTime, setLastSaveTime] = useState<Date | null>(null);
  const [contentHash, setContentHash] = useState('');
  const [lastSavedHash, setLastSavedHash] = useState('');

  const value = useMemo<EditorContextType>(() => ({
    saveState,
    setSaveState,
    hasUnsavedChanges,
    setHasUnsavedChanges,
    hasUnsavedChangesSinceManualSave,
    setHasUnsavedChangesSinceManualSave,
    triggerSave: vi.fn(async () => {}),
    registerSaveAction: vi.fn(),
    lastSaveTime,
    setLastSaveTime,
    contentHash,
    setContentHash,
    lastSavedHash,
    setLastSavedHash,
    activeProviderUploadCount: 0,
    beginProviderUpload: vi.fn(),
    endProviderUpload: vi.fn(),
    editMode: 'autosave',
    pageInfo: null,
    registerPageInfo: vi.fn(),
    commitHeldEdits: vi.fn(async () => {}),
    discardHeldEdits: vi.fn(),
    registerDiscardAction: vi.fn(),
  }), [
    contentHash,
    hasUnsavedChanges,
    hasUnsavedChangesSinceManualSave,
    lastSaveTime,
    lastSavedHash,
    saveState,
  ]);

  return (
    <EditorContext.Provider value={value}>
      {children}
      <output data-testid="save-state">{saveState}</output>
      <output data-testid="content-hash">{contentHash}</output>
      <output data-testid="saved-hash">{lastSavedHash}</output>
    </EditorContext.Provider>
  );
}

function PersistenceHarness({
  frontmatter,
  filePath,
  initialSavedContent,
  getEditorContent,
  holdEdits = false,
}: {
  frontmatter: {
    title: string;
    layout: string;
    date: string;
  };
  filePath: string;
  initialSavedContent: string;
  getEditorContent: () => string;
  holdEdits?: boolean;
}) {
  useFilePersistence({
    siteId: 'site-1',
    filePath,
    isNewFileMode: false,
    frontmatter,
    slug: 'home',
    initialSavedContent,
    holdEdits,
    getEditorContent,
  });

  return null;
}

function DirtyStateHarness({
  frontmatter,
  filePath,
  initialSavedContent,
  holdEdits = false,
}: {
  frontmatter: {
    title: string;
    layout: string;
    date: string;
  };
  filePath: string;
  initialSavedContent: string;
  holdEdits?: boolean;
}) {
  const [editorContent, setEditorContent] = useState(initialSavedContent);
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);
  const [hasUnsavedChangesSinceManualSave, setHasUnsavedChangesSinceManualSave] = useState(false);
  const [saveState, setSaveState] = useState<SaveState>('saved');
  const [lastSaveTime, setLastSaveTime] = useState<Date | null>(null);
  const [contentHash, setContentHash] = useState('');
  const [lastSavedHash, setLastSavedHash] = useState('');

  const value = useMemo<EditorContextType>(() => ({
    saveState,
    setSaveState,
    hasUnsavedChanges,
    setHasUnsavedChanges,
    hasUnsavedChangesSinceManualSave,
    setHasUnsavedChangesSinceManualSave,
    triggerSave: vi.fn(async () => {}),
    registerSaveAction: vi.fn(),
    lastSaveTime,
    setLastSaveTime,
    contentHash,
    setContentHash,
    lastSavedHash,
    setLastSavedHash,
    activeProviderUploadCount: 0,
    beginProviderUpload: vi.fn(),
    endProviderUpload: vi.fn(),
    editMode: 'autosave',
    pageInfo: null,
    registerPageInfo: vi.fn(),
    commitHeldEdits: vi.fn(async () => {}),
    discardHeldEdits: vi.fn(),
    registerDiscardAction: vi.fn(),
  }), [
    contentHash,
    hasUnsavedChanges,
    hasUnsavedChangesSinceManualSave,
    lastSaveTime,
    lastSavedHash,
    saveState,
  ]);

  return (
    <EditorContext.Provider value={value}>
      <PersistenceHarness
        frontmatter={frontmatter}
        filePath={filePath}
        initialSavedContent={initialSavedContent}
        holdEdits={holdEdits}
        getEditorContent={() => editorContent}
      />
      <button
        type="button"
        onClick={() => {
          setEditorContent('Updated body\n');
          setHasUnsavedChanges(true);
          setHasUnsavedChangesSinceManualSave(true);
        }}
      >
        Change body
      </button>
      <output data-testid="dirty-save-state">{saveState}</output>
      <output data-testid="dirty-content-hash">{contentHash}</output>
      <output data-testid="dirty-saved-hash">{lastSavedHash}</output>
    </EditorContext.Provider>
  );
}

describe('useFilePersistence', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    navigate.mockReset();
    addOrUpdateContentFile.mockReset();
    updateContentFileOnly.mockReset();
    deleteContentFileAndState.mockReset();
    getSiteById.mockReset();
    vi.mocked(useUnloadPrompt).mockClear();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  test('seeds an existing file as saved and cancels any inherited autosave cycle', async () => {
    const initialSavedContent = 'Welcome home\n';
    const frontmatter = {
      title: 'Home',
      layout: 'page',
      date: '2026-05-07',
    };
    const expectedHash = generateContentHash(frontmatter, initialSavedContent);

    render(
      <EditorHarness initialSaveState="pending">
        <PersistenceHarness
          frontmatter={frontmatter}
          filePath="content/home.md"
          initialSavedContent={initialSavedContent}
          getEditorContent={() => initialSavedContent}
        />
      </EditorHarness>
    );

    await act(async () => {
      await Promise.resolve();
    });

    expect(screen.getByTestId('save-state')).toHaveTextContent('saved');
    expect(screen.getByTestId('content-hash')).toHaveTextContent(expectedHash);
    expect(screen.getByTestId('saved-hash')).toHaveTextContent(expectedHash);

    await act(async () => {
      vi.advanceTimersByTime(AUTOSAVE_DELAY + 50);
    });

    expect(updateContentFileOnly).not.toHaveBeenCalled();
  });

  test('marks body content as pending when editor text changes', async () => {
    const initialSavedContent = 'Welcome home\n';
    const frontmatter = {
      title: 'Home',
      layout: 'page',
      date: '2026-05-07',
    };
    const expectedHash = generateContentHash(frontmatter, 'Updated body\n');

    render(
      <DirtyStateHarness
        frontmatter={frontmatter}
        filePath="content/home.md"
        initialSavedContent={initialSavedContent}
      />
    );

    await act(async () => {
      await Promise.resolve();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Change body' }));

    await act(async () => {
      await Promise.resolve();
    });

    expect(screen.getByTestId('dirty-save-state')).toHaveTextContent('pending');
    expect(screen.getByTestId('dirty-content-hash')).toHaveTextContent(expectedHash);
    expect(screen.getByTestId('dirty-saved-hash')).not.toHaveTextContent(expectedHash);
  });

  test('held edits are never autosaved and stay unsaved until committed', async () => {
    const initialSavedContent = 'Welcome home\n';
    const frontmatter = { title: 'Home', layout: 'page', date: '2026-05-07' };

    render(
      <DirtyStateHarness
        frontmatter={frontmatter}
        filePath="content/home.md"
        initialSavedContent={initialSavedContent}
        holdEdits
      />
    );

    await act(async () => {
      await Promise.resolve();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Change body' }));

    await act(async () => {
      await Promise.resolve();
    });

    await act(async () => {
      vi.advanceTimersByTime(AUTOSAVE_DELAY * 4);
    });

    expect(updateContentFileOnly).not.toHaveBeenCalled();
    expect(screen.getByTestId('dirty-save-state')).toHaveTextContent('pending');
  });

  test('asks before unloading only when held edits are dirty', async () => {
    const frontmatter = { title: 'Home', layout: 'page', date: '2026-05-07' };

    const autosave = render(
      <DirtyStateHarness
        frontmatter={frontmatter}
        filePath="content/home.md"
        initialSavedContent="Welcome home\n"
      />
    );
    fireEvent.click(screen.getByRole('button', { name: 'Change body' }));
    expect(vi.mocked(useUnloadPrompt).mock.lastCall?.[0]).toBe(false);
    autosave.unmount();

    render(
      <DirtyStateHarness
        frontmatter={frontmatter}
        filePath="content/home.md"
        initialSavedContent="Welcome home\n"
        holdEdits
      />
    );
    fireEvent.click(screen.getByRole('button', { name: 'Change body' }));
    expect(vi.mocked(useUnloadPrompt).mock.lastCall?.[0]).toBe(true);
  });
});
