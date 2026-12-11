import { render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';

const { storeState } = vi.hoisted(() => ({ storeState: {} as Record<string, unknown> }));

vi.mock('@/core/state/useAppStore', () => ({
  useAppStore: (selector: (state: Record<string, unknown>) => unknown) => selector(storeState),
}));
vi.mock('@/features/sites/useSiteOnlineState', () => ({
  useSiteOnlineState: () => ({ kind: 'cloud', online: false, suspended: false, siteUrl: null, goingOnline: false }),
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
          <Route path="edit/*" element={<div>editor page</div>} />
        </Route>
      </Routes>
    </MemoryRouter>,
  );
}

describe('SiteLayout', () => {
  test('shows the app header and the wide sidebar with Pages, Menus, Collections and Settings', () => {
    renderLayout('/sites/s1/settings');
    expect(screen.getByText('app header')).toBeInTheDocument();
    expect(screen.getByText('settings page')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Pages' })).toHaveAttribute('href', '/sites/s1/pages');
    expect(screen.getByRole('link', { name: 'Menus' })).toHaveAttribute('href', '/sites/s1/menus');
    expect(screen.getByRole('link', { name: 'Collections' })).toHaveAttribute('href', '/sites/s1/collections');
    expect(screen.getByRole('link', { name: 'Settings' })).toHaveAttribute('href', '/sites/s1/settings');
    expect(screen.queryByRole('link', { name: 'View site' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Dashboard' })).not.toBeInTheDocument();
  });

  test('the page editor has no sidebar', () => {
    renderLayout('/sites/s1/edit/content/about');
    expect(screen.getByText('editor page')).toBeInTheDocument();
    expect(screen.queryByRole('navigation', { name: 'Site' })).not.toBeInTheDocument();
  });
});
