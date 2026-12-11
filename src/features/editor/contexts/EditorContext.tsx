// src/features/editor/contexts/EditorContext.ts

import { createContext } from 'react';

// Define the shape of the save state
export type SaveState = 'saved' | 'pending' | 'saving' | 'error';

/**
 * How edits to the open file are stored. A draft (or any page on a local site) autosaves.
 * A published page on a cloud site holds its edits until the author presses Update.
 */
export type EditMode = 'autosave' | 'held';

/** What the provider needs to know about the open file to choose the edit mode. */
export interface EditorPageInfo {
  siteId: string;
  title: string;
  published: boolean;
}

// Define the type for the context's value
export interface EditorContextType {
  saveState: SaveState;
  setSaveState: (state: SaveState) => void;
  hasUnsavedChanges: boolean;
  setHasUnsavedChanges: (hasChanges: boolean) => void;
  hasUnsavedChangesSinceManualSave: boolean;
  setHasUnsavedChangesSinceManualSave: (hasChanges: boolean) => void;
  triggerSave: () => Promise<void>;
  registerSaveAction: (saveFn: () => Promise<void>) => void;
  lastSaveTime: Date | null;
  setLastSaveTime: (time: Date | null) => void;
  contentHash: string;
  setContentHash: (hash: string) => void;
  lastSavedHash: string;
  setLastSavedHash: (hash: string) => void;
  activeProviderUploadCount: number;
  beginProviderUpload: () => void;
  endProviderUpload: () => void;
  /** The open file's edit mode, derived from the site kind and whether the file is published. */
  editMode: EditMode;
  pageInfo: EditorPageInfo | null;
  /** Registers the open file; the provider derives the edit mode from it. */
  registerPageInfo: (info: EditorPageInfo | null) => void;
  /** Saves the held working copy (the manual save path) so sync can push it. */
  commitHeldEdits: () => Promise<void>;
  /** Puts the editor and its frontmatter back to the last saved version. */
  discardHeldEdits: () => void;
  /** The open page registers how to restore itself when held edits are discarded. */
  registerDiscardAction: (action: (() => void) | null) => void;
}

// Create and export the context object itself
export const EditorContext = createContext<EditorContextType | undefined>(undefined);
