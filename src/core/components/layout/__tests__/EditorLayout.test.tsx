import { useState, type ReactNode } from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { HeaderContext } from '@/core/contexts/HeaderContext.shared';

vi.mock('@/core/components/header-content/EditorHeaderContent', () => ({
  default: (props: { backTo?: { to: string; label: string }; onToggleDrawer?: () => void; drawerOpen?: boolean; status?: ReactNode }) => (
    <div>
      {props.backTo && <a href={props.backTo.to}>{props.backTo.label}</a>}
      <span>{props.status}</span>
      <button type="button" id="page-settings-toggle" aria-controls="page-settings-drawer" aria-expanded={props.drawerOpen} onClick={props.onToggleDrawer}>Open page settings</button>
    </div>
  ),
}));

import EditorLayout from '../EditorLayout';

function Shell({ children }: { children: ReactNode }) {
  const [header, setHeader] = useState<ReactNode>(null);
  return (
    <HeaderContext.Provider value={{ setHeaderContent: setHeader }}>
      <div data-testid="header">{header}</div>
      {children}
    </HeaderContext.Provider>
  );
}

function renderLayout() {
  render(
    <MemoryRouter initialEntries={['/sites/s1/edit/content/about']}>
      <Routes>
        <Route
          path="/sites/:siteId/*"
          element={
            <Shell>
              <EditorLayout drawer={<div>Drawer body</div>} headerStatus={<span>Draft</span>}>
                <p>Writing area</p>
              </EditorLayout>
            </Shell>
          }
        />
      </Routes>
    </MemoryRouter>,
  );
}

describe('EditorLayout', () => {
  test('shows the writing area and the page state, with the settings drawer closed', () => {
    renderLayout();
    expect(screen.getByText('Writing area')).toBeInTheDocument();
    expect(screen.getByText('Draft')).toBeInTheDocument();
    expect(screen.getByText('Drawer body')).not.toBeVisible();
    expect(screen.getByRole('button', { name: 'Open page settings' })).toHaveAttribute('aria-expanded', 'false');
  });

  test('the header links back to the Pages screen', () => {
    renderLayout();
    expect(screen.getByRole('link', { name: 'Pages' })).toHaveAttribute('href', '/sites/s1/pages');
  });

  test('the toggle opens the drawer and its close button closes it', async () => {
    renderLayout();
    await userEvent.click(screen.getByRole('button', { name: 'Open page settings' }));
    expect(screen.getByText('Drawer body')).toBeVisible();
    expect(screen.getByRole('heading', { name: 'Page settings' })).toBeVisible();
    expect(screen.getByRole('button', { name: 'Open page settings' })).toHaveAttribute('aria-expanded', 'true');

    await userEvent.click(screen.getByRole('button', { name: 'Close page settings' }));
    expect(screen.getByText('Drawer body')).not.toBeVisible();
  });

  test('on small screens the open drawer sits over the writing area, and a tap outside closes it', async () => {
    renderLayout();
    expect(screen.queryByTestId('drawer-backdrop')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Open page settings' }));
    expect(screen.getByRole('complementary', { name: 'Page settings' })).toHaveClass('max-lg:absolute');
    await userEvent.click(screen.getByTestId('drawer-backdrop'));
    expect(screen.getByText('Drawer body')).not.toBeVisible();
  });

  test('opening the drawer moves focus into it; closing returns focus to the toggle', async () => {
    renderLayout();
    await userEvent.click(screen.getByRole('button', { name: 'Open page settings' }));
    expect(screen.getByRole('heading', { name: 'Page settings' })).toHaveFocus();
    await userEvent.click(screen.getByRole('button', { name: 'Close page settings' }));
    expect(screen.getByRole('button', { name: 'Open page settings' })).toHaveFocus();
  });

  test('Escape closes the drawer and returns focus to the toggle', async () => {
    renderLayout();
    await userEvent.click(screen.getByRole('button', { name: 'Open page settings' }));
    await userEvent.keyboard('{Escape}');
    expect(screen.getByText('Drawer body')).not.toBeVisible();
    expect(screen.getByRole('button', { name: 'Open page settings' })).toHaveFocus();
  });

  test('without a drawer there is no settings region', () => {
    render(
      <MemoryRouter initialEntries={['/sites/s1/edit']}>
        <Routes>
          <Route path="/sites/:siteId/*" element={<Shell><EditorLayout drawer={null}><p>Empty</p></EditorLayout></Shell>} />
        </Routes>
      </MemoryRouter>,
    );
    expect(screen.queryByRole('heading', { name: 'Page settings' })).not.toBeInTheDocument();
  });
});
