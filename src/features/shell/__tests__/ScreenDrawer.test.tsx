import { useState } from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import ScreenDrawer from '../ScreenDrawer';

function Harness({ initialOpen = false }: { initialOpen?: boolean }) {
  const [open, setOpen] = useState(initialOpen);
  return (
    <>
      <button id="open-drawer" type="button" onClick={() => setOpen(true)}>Settings</button>
      <ScreenDrawer open={open} onOpenChange={setOpen} title="Collection settings" returnFocusId="open-drawer">
        <label>Name<input /></label>
      </ScreenDrawer>
    </>
  );
}

describe('ScreenDrawer', () => {
  test('is closed until it is opened, and its content is hidden from everyone', () => {
    render(<Harness />);
    expect(screen.getByRole('complementary', { hidden: true })).toHaveAttribute('hidden');
    expect(screen.queryByRole('complementary')).not.toBeInTheDocument();
  });

  test('opens with its title, labelled for screen readers', async () => {
    render(<Harness />);
    await userEvent.click(screen.getByRole('button', { name: 'Settings' }));
    expect(screen.getByRole('complementary', { name: 'Collection settings' })).toBeVisible();
    expect(screen.getByRole('heading', { name: 'Collection settings' })).toBeInTheDocument();
  });

  test('moves focus to its heading when it opens', async () => {
    render(<Harness />);
    await userEvent.click(screen.getByRole('button', { name: 'Settings' }));
    expect(screen.getByRole('heading', { name: 'Collection settings' })).toHaveFocus();
  });

  test('the close button closes it and focus goes back to the button that opened it', async () => {
    render(<Harness />);
    await userEvent.click(screen.getByRole('button', { name: 'Settings' }));
    await userEvent.click(screen.getByRole('button', { name: 'Close collection settings' }));
    expect(screen.queryByRole('complementary')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Settings' })).toHaveFocus();
  });

  test('Escape closes it from inside', async () => {
    render(<Harness />);
    await userEvent.click(screen.getByRole('button', { name: 'Settings' }));
    await userEvent.type(screen.getByLabelText('Name'), '{Escape}');
    expect(screen.queryByRole('complementary')).not.toBeInTheDocument();
  });

  test('on a small screen a backdrop covers the page, and clicking it closes the drawer', async () => {
    render(<Harness />);
    expect(screen.queryByTestId('drawer-backdrop')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Settings' }));
    const backdrop = screen.getByTestId('drawer-backdrop');
    expect(backdrop).toHaveClass('lg:hidden');
    await userEvent.click(backdrop);
    expect(screen.queryByRole('complementary')).not.toBeInTheDocument();
  });
});
