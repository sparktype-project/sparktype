import { render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { SiteSidebar } from '../SiteSidebar';

function renderSidebar(pathname: string) {
  return render(<MemoryRouter><SiteSidebar siteId="s1" pathname={pathname} /></MemoryRouter>);
}

describe('SiteSidebar', () => {
  test('lists Pages, Menus, Collections and Settings with their addresses, Settings last', () => {
    renderSidebar('/sites/s1/menus');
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
    ['/sites/s1/settings/theme', 'Settings'],
  ])('%s marks %s as the current entry', (pathname, current) => {
    renderSidebar(pathname);
    const active = screen.getAllByRole('link').filter((l) => l.getAttribute('aria-current') === 'page');
    expect(active.map((l) => l.textContent)).toEqual([current]);
  });

  test('no Tags entry until its screen exists', () => {
    renderSidebar('/sites/s1/pages');
    expect(screen.queryByRole('link', { name: 'Tags' })).not.toBeInTheDocument();
  });
});
