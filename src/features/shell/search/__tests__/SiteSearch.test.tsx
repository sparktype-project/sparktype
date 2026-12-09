import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useLocation } from 'react-router-dom';
import type { LocalSiteData } from '@/core/types';

const { storeState } = vi.hoisted(() => ({ storeState: {} as Record<string, unknown> }));

vi.mock('@/core/state/useAppStore', () => ({
  useAppStore: (selector: (state: Record<string, unknown>) => unknown) => selector(storeState),
}));

import { SiteSearch } from '../SiteSearch';

const page = (path: string, title: string) => ({ slug: path, path, content: '', frontmatter: { title, layout: 'page' } });

function setSite(site: unknown) {
  storeState.getSiteById = () => site;
}

const fullSite = {
  siteId: 's1',
  manifest: { siteId: 's1', collections: [{ id: 'news', name: 'News', contentPath: 'content/news/', defaultItemLayout: 'post' }] },
  contentFiles: [page('content/about.md', 'About us'), page('content/news/launch.md', 'Launch notes')],
} as unknown as LocalSiteData;

function Location() {
  return <div data-testid="location">{useLocation().pathname}</div>;
}

function renderSearch() {
  return render(
    <MemoryRouter>
      <SiteSearch siteId="s1" />
      <Location />
    </MemoryRouter>,
  );
}

beforeAll(() => {
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
  Element.prototype.scrollIntoView ??= () => {};
});

describe('SiteSearch', () => {
  test('is a button named Search that opens the dialog, and Ctrl+K opens it too', async () => {
    setSite(fullSite);
    renderSearch();
    await userEvent.click(screen.getByRole('button', { name: 'Search' }));
    expect(screen.getByPlaceholderText('Search')).toBeInTheDocument();
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByPlaceholderText('Search')).not.toBeInTheDocument();
    await userEvent.keyboard('{Control>}k{/Control}');
    expect(screen.getByPlaceholderText('Search')).toBeInTheDocument();
  });

  test('lists matches under their group headings and navigates to the chosen one', async () => {
    setSite(fullSite);
    renderSearch();
    await userEvent.click(screen.getByRole('button', { name: 'Search' }));
    await userEvent.type(screen.getByPlaceholderText('Search'), 'la');
    expect(screen.getByText('Items')).toBeInTheDocument();
    await userEvent.click(screen.getByText('Launch notes'));
    expect(screen.getByTestId('location')).toHaveTextContent('/sites/s1/edit/content/news/launch');
    expect(screen.queryByPlaceholderText('Search')).not.toBeInTheDocument();
  });

  test('says so when nothing matches', async () => {
    setSite(fullSite);
    renderSearch();
    await userEvent.click(screen.getByRole('button', { name: 'Search' }));
    await userEvent.type(screen.getByPlaceholderText('Search'), 'zzz');
    expect(screen.getByText('No results for "zzz"')).toBeInTheDocument();
  });

  test('opens on an empty index without error', async () => {
    setSite({ siteId: 's1', manifest: { siteId: 's1' } });
    renderSearch();
    await userEvent.click(screen.getByRole('button', { name: 'Search' }));
    expect(screen.getByPlaceholderText('Search')).toBeInTheDocument();
  });
});
