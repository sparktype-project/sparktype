import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

const { editorState } = vi.hoisted(() => ({
  editorState: { saveState: 'saved', hasUnsavedChanges: false, triggerSave: vi.fn() } as Record<string, unknown>,
}));

vi.mock('@/features/editor/contexts/useEditor', () => ({ useEditor: () => editorState }));

import EditorStatus from '../EditorStatus';

function set(saveState: string, hasUnsavedChanges = false) {
  editorState.saveState = saveState;
  editorState.hasUnsavedChanges = hasUnsavedChanges;
  editorState.triggerSave = vi.fn();
}

describe('EditorStatus', () => {
  test('names the page state: Draft or Published', () => {
    set('saved');
    const { rerender } = render(<EditorStatus isDraft />);
    expect(screen.getByText('Draft')).toBeInTheDocument();
    rerender(<EditorStatus isDraft={false} />);
    expect(screen.getByText('Published')).toBeInTheDocument();
  });

  test('saved and saving are plain text, not buttons', () => {
    set('saved');
    const { rerender } = render(<EditorStatus isDraft />);
    expect(screen.getByText('Saved')).toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    set('saving');
    rerender(<EditorStatus isDraft />);
    expect(screen.getByText('Saving')).toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  test('unsaved changes offer Save, which saves', async () => {
    set('saved', true);
    render(<EditorStatus isDraft />);
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(editorState.triggerSave).toHaveBeenCalled();
  });

  test('a failed save offers Retry', async () => {
    set('error');
    render(<EditorStatus isDraft />);
    await userEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(editorState.triggerSave).toHaveBeenCalled();
  });
});
