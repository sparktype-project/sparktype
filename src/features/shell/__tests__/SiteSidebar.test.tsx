import { render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { SiteSidebar } from '../SiteSidebar';

function renderSidebar(pathname: string) {
  return render(<MemoryRouter><SiteSidebar siteId="s1" pathname={pathname} /></MemoryRouter>);
}

describe('SiteSidebar on a site screen', () => {
  test('starts with a way back to the sites list, then Pages, Menus, Collections and Settings last', () => {
    renderSidebar('/sites/s1/menus');
    expect(screen.getByRole('link', { name: 'Sites' })).toHaveAttribute('href', '/');
    const nav = screen.getByRole('navigation', { name: 'Site' });
    const links = within(nav).getAllByRole('link');
    expect(links.map((l) => l.textContent)).toEqual(['Pages', 'Menus', 'Collections', 'Settings']);
    expect(links.map((l) => l.getAttribute('href'))).toEqual([
      '/sites/s1/pages', '/sites/s1/menus', '/sites/s1/collections', '/sites/s1/settings',
    ]);
  });

  test.each([
    ['/sites/s1/pages', 'Pages'],
    ['/sites/s1/edit/content/about', 'Pages'],
    ['/sites/s1/menus', 'Menus'],
    ['/sites/s1/collections/news', 'Collections'],
  ])('%s marks %s as the current entry', (pathname, current) => {
    renderSidebar(pathname);
    const nav = screen.getByRole('navigation', { name: 'Site' });
    const active = within(nav).getAllByRole('link').filter((l) => l.getAttribute('aria-current') === 'page');
    expect(active.map((l) => l.textContent)).toEqual([current]);
  });

  test('no Tags entry until its screen exists', () => {
    renderSidebar('/sites/s1/pages');
    expect(screen.queryByRole('link', { name: 'Tags' })).not.toBeInTheDocument();
  });
});

describe('SiteSidebar in settings', () => {
  test('swaps to the settings list: a way back to the site, then the groups and their screens', () => {
    renderSidebar('/sites/s1/settings');
    expect(screen.getByRole('link', { name: 'Back to site' })).toHaveAttribute('href', '/sites/s1/pages');
    const nav = screen.getByRole('navigation', { name: 'Settings' });
    expect(within(nav).getAllByRole('heading').map((h) => h.textContent)).toEqual([
      'General', 'Appearance', 'Publishing and access',
    ]);
    const links = within(nav).getAllByRole('link');
    expect(links.map((l) => l.textContent)).toEqual(['Site details', 'Media', 'Theme', 'Colours and fonts', 'Header and footer', 'Publishing', 'Sync', 'Security']);
    expect(links.map((l) => l.getAttribute('href'))).toEqual([
      '/sites/s1/settings', '/sites/s1/settings/images', '/sites/s1/settings/theme',
      '/sites/s1/settings/colours', '/sites/s1/settings/header-footer',
      '/sites/s1/settings/publishing', '/sites/s1/settings/sync', '/sites/s1/settings/security',
    ]);
  });

  test('does not show the site entries while in settings', () => {
    renderSidebar('/sites/s1/settings/theme');
    expect(screen.queryByRole('navigation', { name: 'Site' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Pages' })).not.toBeInTheDocument();
  });

  test.each([
    ['/sites/s1/settings', 'Site details'],
    ['/sites/s1/settings/images', 'Media'],
    ['/sites/s1/settings/theme', 'Theme'],
    ['/sites/s1/settings/colours', 'Colours and fonts'],
    ['/sites/s1/settings/header-footer', 'Header and footer'],
    ['/sites/s1/settings/publishing', 'Publishing'],
    ['/sites/s1/settings/sync', 'Sync'],
    ['/sites/s1/settings/security', 'Security'],
  ])('%s marks %s as the current entry, and only it', (pathname, current) => {
    renderSidebar(pathname);
    const nav = screen.getByRole('navigation', { name: 'Settings' });
    const active = within(nav).getAllByRole('link').filter((l) => l.getAttribute('aria-current') === 'page');
    expect(active.map((l) => l.textContent)).toEqual([current]);
  });
});
