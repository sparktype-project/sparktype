import { render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import SettingsLayout from '../SettingsLayout';

function renderLayout() {
  return render(
    <MemoryRouter initialEntries={['/sites/s1/settings/theme']}>
      <Routes>
        <Route path="/sites/:siteId/settings" element={<SettingsLayout />}>
          <Route path="theme" element={<div>theme page</div>} />
        </Route>
      </Routes>
    </MemoryRouter>,
  );
}

describe('SettingsLayout', () => {
  test('is just the page: the settings list lives in the main sidebar now', () => {
    renderLayout();
    expect(screen.getByText('theme page')).toBeInTheDocument();
    expect(screen.queryByRole('navigation')).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Settings' })).not.toBeInTheDocument();
  });

  test('scrolls the page, which a tall settings form needs', () => {
    renderLayout();
    expect(screen.getByText('theme page').parentElement).toHaveClass('overflow-y-auto');
    expect(screen.getByText('theme page').parentElement).toHaveClass('h-full');
    // A column, so a save bar that is the last child can sit at the bottom of a short page.
    expect(screen.getByText('theme page').parentElement).toHaveClass('flex', 'flex-col');
  });
});
