import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import ConfirmMoveDialog from '../ConfirmMoveDialog';

function setup() {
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
    />,
  );
  return { onConfirm, onCancel };
}

describe('ConfirmMoveDialog', () => {
  test('shows the address now and after, with the warning', () => {
    setup();
    expect(screen.getByText('Move Team under Careers?')).toBeInTheDocument();
    expect(screen.getByText('/about-us/team')).toBeInTheDocument();
    expect(screen.getByText('/about-us/careers/team')).toBeInTheDocument();
    expect(screen.getByText('The old address will stop working until redirects are added.')).toBeInTheDocument();
  });

  test('confirming calls onConfirm', async () => {
    const { onConfirm, onCancel } = setup();
    await userEvent.click(screen.getByRole('button', { name: 'Move Team' }));
    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(onCancel).not.toHaveBeenCalled();
  });

  test('cancelling calls onCancel and never onConfirm', async () => {
    const { onConfirm, onCancel } = setup();
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(onConfirm).not.toHaveBeenCalled();
  });
});
