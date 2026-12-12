import { useEditor } from '@/features/editor/contexts/useEditor';

interface EditorStatusProps {
  isDraft: boolean;
}

/**
 * The header status for the open page: whether it is a draft, then where it stands on saving.
 * Saving is automatic, so the save state is plain text; it is a button only when the author
 * has something to do (save now, or retry after a failure). A published cloud page holds its
 * edits, so its pending state reads "Unsaved changes" rather than offering a save.
 */
export default function EditorStatus({ isDraft }: EditorStatusProps) {
  const { saveState, hasUnsavedChanges, triggerSave, editMode } = useEditor();
  const heldDirty = editMode === 'held' && hasUnsavedChanges;
  const state = hasUnsavedChanges && saveState === 'saved' ? 'pending' : saveState;

  return (
    <div className="flex items-center gap-3 text-sm">
      <span className="font-semibold text-foreground">{isDraft ? 'Draft' : 'Published'}</span>
      {heldDirty && saveState !== 'error' && saveState !== 'saving' && (
        <span className="text-muted-foreground">Unsaved changes</span>
      )}
      {!heldDirty && state === 'saved' && <span className="text-muted-foreground">Saved</span>}
      {state === 'saving' && <span className="text-muted-foreground">Saving</span>}
      {!heldDirty && state === 'pending' && (
        <button type="button" className="rounded-sm text-muted-foreground underline-offset-2 hover:text-foreground hover:underline" onClick={() => void triggerSave()}>
          Save
        </button>
      )}
      {state === 'error' && (
        <button type="button" className="rounded-sm text-destructive underline-offset-2 hover:underline" onClick={() => void triggerSave()}>
          Retry
        </button>
      )}
    </div>
  );
}
