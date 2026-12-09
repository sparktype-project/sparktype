import { render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';

const { storeState } = vi.hoisted(() => ({ storeState: {} as Record<string, unknown> }));

vi.mock('@/core/state/useAppStore', () => ({
  useAppStore: (selector: (state: Record<string, unknown>) => unknown) => selector(storeState),
}));
vi.mock('@/features/shell/AppHeaderContent', () => ({ default: () => <div>app header</div> }));

import SiteLayout from '../SiteLayout';

function renderLayout(path: string) {
  storeState.getSiteById = () => ({ siteId: 's1', manifest: { title: 'T' }, contentFiles: [] });
  storeState.loadSite = vi.fn();
  storeState.setActiveSiteId = vi.fn();
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/sites/:siteId" element={<SiteLayout />}>
          <Route path="settings" element={<div>settings page</div>} />
        </Route>
      </Routes>
    </MemoryRouter>,
  );
}

describe('SiteLayout', () => {
  test('shows the app header and a rail with Pages, Collections and Settings', () => {
    renderLayout('/sites/s1/settings');
    expect(screen.getByText('app header')).toBeInTheDocument();
    expect(screen.getByText('settings page')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Pages' })).toHaveAttribute('href', '/sites/s1/edit');
    expect(screen.getByRole('link', { name: 'Collections' })).toHaveAttribute('href', '/sites/s1/collections');
    expect(screen.getByRole('link', { name: 'Settings' })).toHaveAttribute('href', '/sites/s1/settings');
    expect(screen.queryByRole('link', { name: 'View site' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Dashboard' })).not.toBeInTheDocument();
  });
});
