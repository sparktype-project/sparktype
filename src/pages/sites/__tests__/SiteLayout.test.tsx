import { render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';

const { storeState, ownership } = vi.hoisted(() => ({
  storeState: {} as Record<string, unknown>,
  ownership: { value: 'own' as 'checking' | 'foreign' | 'own' },
}));

vi.mock('@/core/state/useAppStore', () => ({
  useAppStore: (selector: (state: Record<string, unknown>) => unknown) => selector(storeState),
}));
vi.mock('@/features/sites/useSiteOnlineState', () => ({
  useSiteOnlineState: () => ({ kind: 'cloud', online: false, suspended: false, siteUrl: null, goingOnline: false }),
}));
vi.mock('@/features/sites/useForeignCloudSite', () => ({
  useForeignCloudSite: () => ownership.value,
}));
vi.mock('@/features/shell/AppHeaderContent', () => ({ default: () => <div>app header</div> }));

vi.mock('@/core/services/thumbnails/thumbnailQueue', () => ({ requestThumbnail: (...a: unknown[]) => requestThumbnailSpy(...a) }));
const requestThumbnailSpy = vi.fn();

import SiteLayout from '../SiteLayout';

function renderLayout(path: string) {
  storeState.getSiteById = () => ({ siteId: 's1', manifest: { title: 'T' }, contentFiles: [] });
  storeState.loadSite = vi.fn();
  storeState.setActiveSiteId = vi.fn();
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/" element={<div>sites list</div>} />
        <Route path="/sites/:siteId" element={<SiteLayout />}>
          <Route path="pages" element={<div>pages page</div>} />
          <Route path="settings/*" element={<div>settings page</div>} />
          <Route path="edit/*" element={<div>editor page</div>} />
        </Route>
      </Routes>
    </MemoryRouter>,
  );
}

describe('SiteLayout', () => {
  beforeEach(() => {
    ownership.value = 'own';
  });

  test('asks for a fresh thumbnail when the person leaves the site', () => {
    requestThumbnailSpy.mockClear();
    const { unmount } = renderLayout('/sites/s1/pages');
    expect(requestThumbnailSpy).not.toHaveBeenCalled();
    unmount();
    expect(requestThumbnailSpy).toHaveBeenCalledWith('s1');
  });

  test("redirects to the sites list for another account's cloud site", () => {
    ownership.value = 'foreign';
    renderLayout('/sites/s1/edit/content/about');
    expect(screen.getByText('sites list')).toBeInTheDocument();
    expect(screen.queryByText('editor page')).not.toBeInTheDocument();
  });

  test('shows nothing of the site while the owner is being checked', () => {
    ownership.value = 'checking';
    renderLayout('/sites/s1/pages');
    expect(screen.queryByText('pages page')).not.toBeInTheDocument();
    expect(screen.queryByText('sites list')).not.toBeInTheDocument();
  });

  test('shows the app header and the wide sidebar with Pages, Menus, Collections and Settings', () => {
    renderLayout('/sites/s1/pages');
    expect(screen.getByText('app header')).toBeInTheDocument();
    expect(screen.getByText('pages page')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Pages' })).toHaveAttribute('href', '/sites/s1/pages');
    expect(screen.getByRole('link', { name: 'Menus' })).toHaveAttribute('href', '/sites/s1/menus');
    expect(screen.getByRole('link', { name: 'Collections' })).toHaveAttribute('href', '/sites/s1/collections');
    expect(screen.getByRole('link', { name: 'Settings' })).toHaveAttribute('href', '/sites/s1/settings');
    expect(screen.queryByRole('link', { name: 'View site' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Dashboard' })).not.toBeInTheDocument();
  });

  test('on a site screen the sidebar has the way back to the sites list', () => {
    renderLayout('/sites/s1/pages');
    expect(screen.getByRole('link', { name: 'Sites' })).toHaveAttribute('href', '/');
  });

  test('in settings the sidebar shows the settings list and a way back to the site', () => {
    renderLayout('/sites/s1/settings/theme');
    expect(screen.getByRole('link', { name: 'Back to site' })).toHaveAttribute('href', '/sites/s1/pages');
    expect(screen.getByRole('link', { name: 'Theme' })).toHaveAttribute('aria-current', 'page');
    expect(screen.queryByRole('link', { name: 'Menus' })).not.toBeInTheDocument();
  });

  test('the shell clips its contents, so nothing inside can make the whole page scroll', () => {
    const { container } = renderLayout('/sites/s1/settings');
    expect(container.firstElementChild).toHaveClass('relative', 'overflow-hidden', 'h-screen');
  });

  test('the header sits beside the sidebar, not above it', () => {
    renderLayout('/sites/s1/settings');
    const header = screen.getByRole('banner');
    const sidebar = screen.getByRole('complementary');
    expect(header.parentElement).not.toBe(sidebar.parentElement);
    expect(screen.getByRole('main').parentElement).toBe(header.parentElement);
  });

  test('the page editor has no sidebar', () => {
    renderLayout('/sites/s1/edit/content/about');
    expect(screen.getByText('editor page')).toBeInTheDocument();
    expect(screen.queryByRole('navigation', { name: 'Site' })).not.toBeInTheDocument();
  });

  test('the page editor keeps a full-width header', () => {
    renderLayout('/sites/s1/edit/content/about');
    expect(screen.getByRole('banner')).toBeInTheDocument();
    expect(screen.queryByRole('complementary')).not.toBeInTheDocument();
  });
});
