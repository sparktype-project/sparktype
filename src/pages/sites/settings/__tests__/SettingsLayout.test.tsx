import { render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import SettingsLayout from '../SettingsLayout';

describe('SettingsLayout', () => {
  test('is just the page: the settings list lives in the main sidebar now', () => {
    render(
      <MemoryRouter initialEntries={['/sites/s1/settings/theme']}>
        <Routes>
          <Route path="/sites/:siteId/settings" element={<SettingsLayout />}>
            <Route path="theme" element={<div>theme page</div>} />
          </Route>
        </Routes>
      </MemoryRouter>,
    );
    expect(screen.getByText('theme page')).toBeInTheDocument();
    expect(screen.queryByRole('navigation')).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Settings' })).not.toBeInTheDocument();
  });
});
