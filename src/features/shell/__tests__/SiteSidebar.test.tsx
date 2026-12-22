import { render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { SiteSidebar } from '../SiteSidebar';
import { useAppStore } from '@/core/state/useAppStore';

function renderSidebar(pathname: string) {
  return render(<MemoryRouter><SiteSidebar siteId="s1" pathname={pathname} /></MemoryRouter>);
}

describe('SiteSidebar on a site screen', () => {
  test('starts with a way back to the sites list, then Pages, Menus, Collections, Tags and Settings last', () => {
    renderSidebar('/sites/s1/menus');
    expect(screen.getByRole('link', { name: 'Sites' })).toHaveAttribute('href', '/');
    const nav = screen.getByRole('navigation', { name: 'Site' });
    const links = within(nav).getAllByRole('link');
    expect(links.map((l) => l.textContent)).toEqual(['Pages', 'Menus', 'Collections', 'Tags', 'Settings']);
    expect(links.map((l) => l.getAttribute('href'))).toEqual([
      '/sites/s1/pages', '/sites/s1/menus', '/sites/s1/collections', '/sites/s1/taggroups', '/sites/s1/settings',
    ]);
  });

  test.each([
    ['/sites/s1/pages', 'Pages'],
    ['/sites/s1/edit/content/about', 'Pages'],
    ['/sites/s1/menus', 'Menus'],
    ['/sites/s1/collections/news', 'Collections'],
    ['/sites/s1/taggroups', 'Tags'],
    ['/sites/s1/taggroups/topics', 'Tags'],
  ])('%s marks %s as the current entry', (pathname, current) => {
    renderSidebar(pathname);
    const nav = screen.getByRole('navigation', { name: 'Site' });
    const active = within(nav).getAllByRole('link').filter((l) => l.getAttribute('aria-current') === 'page');
    expect(active.map((l) => l.textContent)).toEqual([current]);
  });
});

describe('SiteSidebar on small screens', () => {
  const originalScroll = Element.prototype.scrollIntoView;
  afterEach(() => { Element.prototype.scrollIntoView = originalScroll; });

  test('in settings the way back to the site is in the bottom bar too', () => {
    renderSidebar('/sites/s1/settings/theme');
    const back = screen.getByRole('link', { name: 'Back to site' });
    expect(back.className).not.toMatch(/(^|\s)hidden(\s|$)/);
  });

  test('on a site screen the sites link stays desktop only, since the header has one', () => {
    renderSidebar('/sites/s1/pages');
    expect(screen.getByRole('link', { name: 'Sites' }).className).toMatch(/(^|\s)hidden(\s|$)/);
  });

  test('a long settings bar scrolls the current entry into view', () => {
    const scroll = vi.fn();
    Element.prototype.scrollIntoView = scroll;
    renderSidebar('/sites/s1/settings/publishing');
    expect(scroll).toHaveBeenCalledTimes(1);
    expect(scroll.mock.contexts[0]).toHaveTextContent('Publishing');
  });

  test('labels stay on one line so they never overlap', () => {
    renderSidebar('/sites/s1/settings');
    const nav = screen.getByRole('navigation', { name: 'Settings' });
    within(nav).getAllByRole('link').forEach((link) => expect(link).toHaveClass('whitespace-nowrap'));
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
    expect(links.map((l) => l.textContent)).toEqual(['Site details', 'Media', 'Theme', 'Colours and fonts', 'Header and footer', 'Publishing', 'People', 'Security']);
    expect(links.map((l) => l.getAttribute('href'))).toEqual([
      '/sites/s1/settings', '/sites/s1/settings/images', '/sites/s1/settings/theme',
      '/sites/s1/settings/colours', '/sites/s1/settings/header-footer',
      '/sites/s1/settings/publishing', '/sites/s1/settings/people', '/sites/s1/settings/security',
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
    ['/sites/s1/settings/people', 'People'],
    ['/sites/s1/settings/security', 'Security'],
  ])('%s marks %s as the current entry, and only it', (pathname, current) => {
    renderSidebar(pathname);
    const nav = screen.getByRole('navigation', { name: 'Settings' });
    const active = within(nav).getAllByRole('link').filter((l) => l.getAttribute('aria-current') === 'page');
    expect(active.map((l) => l.textContent)).toEqual([current]);
  });
});

describe('SiteSidebar collections', () => {
  const collection = (id: string, name: string) => ({ id, name, contentPath: `content/${id}/`, defaultItemLayout: 'blog-post' });
  beforeEach(() => {
    useAppStore.setState({
      sites: [{ siteId: 's1', manifest: { title: 'S', collections: [collection('news', 'News'), collection('events', 'Events')] }, contentFiles: [] }],
    } as never);
  });
  afterEach(() => { useAppStore.setState({ sites: [] } as never); });

  test('lists each collection under the Collections entry, linking to its page', () => {
    renderSidebar('/sites/s1/pages');
    const nav = screen.getByRole('navigation', { name: 'Site' });
    const links = within(nav).getAllByRole('link');
    expect(links.map((l) => l.textContent)).toEqual(['Pages', 'Menus', 'Collections', 'News', 'Events', 'Tags', 'Settings']);
    expect(screen.getByRole('link', { name: 'News' })).toHaveAttribute('href', '/sites/s1/collections/news');
    expect(screen.getByRole('link', { name: 'Events' })).toHaveAttribute('href', '/sites/s1/collections/events');
  });

  test('marks the open collection as current, and Collections itself only on the list', () => {
    const { unmount } = renderSidebar('/sites/s1/collections/news');
    let nav = screen.getByRole('navigation', { name: 'Site' });
    expect(within(nav).getAllByRole('link').filter((l) => l.getAttribute('aria-current') === 'page').map((l) => l.textContent)).toEqual(['News']);
    unmount();
    renderSidebar('/sites/s1/collections');
    nav = screen.getByRole('navigation', { name: 'Site' });
    expect(within(nav).getAllByRole('link').filter((l) => l.getAttribute('aria-current') === 'page').map((l) => l.textContent)).toEqual(['Collections']);
  });

  test('the collection links are desktop only, since the bottom bar has no room', () => {
    renderSidebar('/sites/s1/pages');
    expect(screen.getByRole('link', { name: 'News' }).closest('ul')?.className).toMatch(/(^|\s)hidden(\s|$)/);
  });

  test('a site with no collections shows no children', () => {
    useAppStore.setState({ sites: [{ siteId: 's1', manifest: { title: 'S', collections: [] }, contentFiles: [] }] } as never);
    renderSidebar('/sites/s1/pages');
    expect(within(screen.getByRole('navigation', { name: 'Site' })).getAllByRole('link')).toHaveLength(5);
  });
});
