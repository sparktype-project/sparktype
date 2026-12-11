import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, test, vi } from 'vitest';
import { DeleteSiteDialog } from '../DeleteSiteDialog';

function renderDialog({
  onConfirm = vi.fn(),
  onExport,
  onOpenChange = vi.fn(),
}: {
  onConfirm?: () => void | Promise<void>;
  onExport?: () => void;
  onOpenChange?: (open: boolean) => void;
} = {}) {
  render(
    <DeleteSiteDialog
      open
      onOpenChange={onOpenChange}
      siteName="Harbour Cafe"
      onConfirm={onConfirm}
      onExport={onExport}
    />,
  );

  return { onConfirm, onOpenChange };
}

describe('DeleteSiteDialog', () => {
  test('says what is removed and from where', () => {
    renderDialog();

    expect(screen.getByText('Delete Harbour Cafe?')).toBeInTheDocument();
    expect(
      screen.getByText("This removes the site from this browser. It can't be undone."),
    ).toBeInTheDocument();
  });

  test('confirms deletion', async () => {
    const { onConfirm, onOpenChange } = renderDialog();
    const user = userEvent.setup();

    await user.click(screen.getByRole('button', { name: 'Delete site' }));

    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  test('Cancel closes without deleting', async () => {
    const { onConfirm, onOpenChange } = renderDialog();
    const user = userEvent.setup();

    await user.click(screen.getByRole('button', { name: 'Cancel' }));

    expect(onConfirm).not.toHaveBeenCalled();
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  test('offers Export site when the caller can export', async () => {
    const onExport = vi.fn();
    const { onConfirm } = renderDialog({ onExport });
    const user = userEvent.setup();

    await user.click(screen.getByRole('button', { name: /Export site/ }));

    expect(onExport).toHaveBeenCalledTimes(1);
    expect(onConfirm).not.toHaveBeenCalled();
  });

  test('does not show Export site without an export action', () => {
    renderDialog();

    expect(screen.queryByRole('button', { name: /Export site/ })).not.toBeInTheDocument();
  });
});
