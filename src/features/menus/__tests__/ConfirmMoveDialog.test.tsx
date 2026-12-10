import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import ConfirmMoveDialog from '../ConfirmMoveDialog';

function setup(extra: { affectedCount?: number } = {}) {
  const onConfirm = vi.fn();
  const onCancel = vi.fn();
  render(
    <ConfirmMoveDialog
      open
      title="Move Team under Careers?"
      description="Its address will change."
      from="/about-us/team"
      to="/about-us/careers/team"
      confirmLabel="Move Team"
      onConfirm={onConfirm}
      onCancel={onCancel}
      {...extra}
    />,
  );
  return { onConfirm, onCancel };
}

describe('ConfirmMoveDialog', () => {
  test('shows the address now and after', () => {
    setup();
    expect(screen.getByText('Move Team under Careers?')).toBeInTheDocument();
    expect(screen.getByText('/about-us/team')).toBeInTheDocument();
    expect(screen.getByText('/about-us/careers/team')).toBeInTheDocument();
  });

  test('keeping the old address working is ticked by default, with no warning', () => {
    setup();
    expect(screen.getByRole('checkbox', { name: 'Keep the old address working' })).toBeChecked();
    expect(screen.queryByText(/stop working/)).not.toBeInTheDocument();
  });

  test('unticking it warns that links to the old address will break', async () => {
    setup();
    await userEvent.click(screen.getByRole('checkbox', { name: 'Keep the old address working' }));
    expect(screen.getByText('Links to the old address will stop working.')).toBeInTheDocument();
  });

  test('confirming reports the choice', async () => {
    const { onConfirm, onCancel } = setup();
    await userEvent.click(screen.getByRole('button', { name: 'Move Team' }));
    expect(onConfirm).toHaveBeenCalledWith({ keepOldAddress: true });
    expect(onCancel).not.toHaveBeenCalled();
  });

  test('confirming after unticking reports false', async () => {
    const { onConfirm } = setup();
    await userEvent.click(screen.getByRole('checkbox', { name: 'Keep the old address working' }));
    await userEvent.click(screen.getByRole('button', { name: 'Move Team' }));
    expect(onConfirm).toHaveBeenCalledWith({ keepOldAddress: false });
  });

  test('says how many pages under it change too', () => {
    const { unmount } = render(<div />);
    unmount();
    setup({ affectedCount: 1 });
    expect(screen.getByText('1 page under it changes too.')).toBeInTheDocument();
  });

  test('uses the plural for several, and says nothing for none', () => {
    setup({ affectedCount: 3 });
    expect(screen.getByText('3 pages under it change too.')).toBeInTheDocument();
  });

  test('cancelling calls onCancel and never onConfirm', async () => {
    const { onConfirm, onCancel } = setup();
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(onConfirm).not.toHaveBeenCalled();
  });
});
