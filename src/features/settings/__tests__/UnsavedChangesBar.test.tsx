import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import UnsavedChangesBar from '../UnsavedChangesBar';

function deferred() {
  let resolve!: () => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<void>((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

describe('UnsavedChangesBar', () => {
  test('shows nothing until there is something to save', () => {
    const { container } = render(<UnsavedChangesBar dirty={false} onSave={vi.fn()} onDiscard={vi.fn()} />);
    expect(container).toBeEmptyDOMElement();
  });

  test('sticks to the bottom of the page, even a short one', () => {
    const { container } = render(<UnsavedChangesBar dirty onSave={vi.fn()} onDiscard={vi.fn()} />);
    expect(container.firstElementChild).toHaveClass('sticky', 'bottom-0', 'mt-auto');
  });

  test('on a phone the message gets its own line above the buttons', () => {
    const { container } = render(<UnsavedChangesBar dirty onSave={vi.fn()} onDiscard={vi.fn()} />);
    expect(container.firstElementChild).toHaveClass('flex-wrap');
    expect(screen.getByRole('status')).toHaveClass('max-sm:basis-full');
  });

  test('says there are unsaved changes and offers Discard and Save changes', () => {
    render(<UnsavedChangesBar dirty onSave={vi.fn()} onDiscard={vi.fn()} />);
    expect(screen.getByRole('status')).toHaveTextContent('You have unsaved changes');
    expect(screen.getByRole('button', { name: 'Discard' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Save changes' })).toBeEnabled();
  });

  test('Save changes saves, shows that it is saving, and cannot be started twice', async () => {
    const pending = deferred();
    const onSave = vi.fn(() => pending.promise);
    render(<UnsavedChangesBar dirty onSave={onSave} onDiscard={vi.fn()} />);

    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    const saving = screen.getByRole('button', { name: 'Saving…' });
    expect(saving).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Discard' })).toBeDisabled();
    await userEvent.click(saving);
    expect(onSave).toHaveBeenCalledTimes(1);

    pending.resolve();
    expect(await screen.findByRole('button', { name: 'Save changes' })).toBeEnabled();
  });

  test('a failed save says so, keeps the bar, and offers Try again', async () => {
    const onSave = vi.fn().mockRejectedValueOnce(new Error('disk full')).mockResolvedValue(undefined);
    render(<UnsavedChangesBar dirty onSave={onSave} onDiscard={vi.fn()} />);

    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(await screen.findByRole('alert')).toHaveTextContent("Couldn't save your changes. Your edits are still here.");

    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(onSave).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  test('Discard hands back to the page, and clears an earlier failure', async () => {
    const onSave = vi.fn().mockRejectedValue(new Error('no'));
    const onDiscard = vi.fn();
    render(<UnsavedChangesBar dirty onSave={onSave} onDiscard={onDiscard} />);

    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    await screen.findByRole('alert');
    await userEvent.click(screen.getByRole('button', { name: 'Discard' }));
    expect(onDiscard).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  test('a problem the page names stops saving but not discarding', async () => {
    const onSave = vi.fn();
    const onDiscard = vi.fn();
    render(<UnsavedChangesBar dirty invalidMessage="Fix the colour marked above to save." onSave={onSave} onDiscard={onDiscard} />);

    expect(screen.getByRole('status')).toHaveTextContent('Fix the colour marked above to save.');
    expect(screen.getByRole('button', { name: 'Save changes' })).toBeDisabled();
    await userEvent.click(screen.getByRole('button', { name: 'Discard' }));
    expect(onDiscard).toHaveBeenCalled();
    expect(onSave).not.toHaveBeenCalled();
  });

  test('goes away when the page says the changes are saved', async () => {
    const { rerender, container } = render(<UnsavedChangesBar dirty onSave={vi.fn()} onDiscard={vi.fn()} />);
    rerender(<UnsavedChangesBar dirty={false} onSave={vi.fn()} onDiscard={vi.fn()} />);
    expect(container).toBeEmptyDOMElement();
  });
});
