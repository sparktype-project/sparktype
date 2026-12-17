import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import type { LocalSiteData, StructureNode } from '@/core/types';

const { storeState } = vi.hoisted(() => ({ storeState: {} as Record<string, unknown> }));
vi.mock('@/core/state/useAppStore', () => ({
  useAppStore: (selector: (state: Record<string, unknown>) => unknown) => selector(storeState),
}));
vi.mock('@/features/editor/components/NewPageDialog', () => ({
  default: ({ children, open }: { children?: React.ReactNode; open?: boolean }) => (
    <div>{children}{open ? <div>New page dialog</div> : null}</div>
  ),
}));

import PagesListPage from '../PagesListPage';

const node = (path: string, title: string, extra: Partial<StructureNode> = {}): StructureNode => ({
  type: 'page', title, slug: path.replace(/^content\//, '').replace(/\.md$/, ''), path, ...extra,
});
const file = (path: string, frontmatter: Record<string, unknown> = {}) => ({
  slug: path, path, content: '', frontmatter: { title: path, layout: 'page', ...frontmatter },
});

const site = {
  siteId: 's1',
  manifest: { siteId: 's1', title: 'Studio notes', structure: [
    node('content/index.md', 'Home', { navOrder: 0 }),
    node('content/about-us.md', 'About us', { navOrder: 1 }),
    node('content/privacy.md', 'Privacy'),
  ] },
  contentFiles: [file('content/index.md'), file('content/about-us.md', { published: false }), file('content/privacy.md')],
} as unknown as LocalSiteData;

function renderPage(s: LocalSiteData | null = site) {
  storeState.getSiteById = () => s ?? undefined;
  return render(
    <MemoryRouter initialEntries={['/sites/s1/pages']}>
      <Routes><Route path="/sites/:siteId/pages" element={<PagesListPage />} /></Routes>
    </MemoryRouter>,
  );
}

describe('PagesListPage', () => {
  test('has a title, a New page button and a table with the four columns', () => {
    renderPage();
    expect(screen.getByRole('heading', { name: 'Pages' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'New page' })).toBeInTheDocument();
    for (const name of ['Title', 'Address', 'Menus', 'Status']) {
      expect(screen.getByRole('columnheader', { name })).toBeInTheDocument();
    }
  });

  test('a row shows title, address, menu and status, and links to the editor', () => {
    renderPage();
    const row = screen.getByRole('row', { name: /About us/ });
    expect(within(row).getByRole('link', { name: 'About us' })).toHaveAttribute('href', '/sites/s1/edit/content/about-us');
    expect(within(row).getByText('/about-us')).toBeInTheDocument();
    expect(within(row).getByText('None')).toBeInTheDocument(); // flagged, but a draft is not built into the menu
    expect(within(row).getByText('Draft')).toBeInTheDocument();
    expect(within(screen.getByRole('row', { name: /Home/ })).getByText('Header')).toBeInTheDocument();
    const privacy = screen.getByRole('row', { name: /Privacy/ });
    expect(within(privacy).getByText('None')).toBeInTheDocument();
    expect(within(privacy).getByText('Published')).toBeInTheDocument();
  });

  test('the homepage row is marked', () => {
    renderPage();
    expect(within(screen.getByRole('row', { name: /Home/ })).getByLabelText('Homepage')).toBeInTheDocument();
  });

  test('a listing row shows the collection icon and what it lists with its item count; a missing collection says so', () => {
    const listingSite = {
      siteId: 's1',
      manifest: {
        siteId: 's1',
        title: 'Studio notes',
        structure: [
          node('content/news.md', 'News'),
          node('content/mixed.md', 'Mixed'),
          node('content/missing.md', 'Missing'),
          node('content/unchosen.md', 'Unchosen'),
        ],
        collections: [
          { id: 'news', name: 'News', contentPath: 'content/news', defaultItemLayout: 'post' },
          { id: 'events', name: 'Events', contentPath: 'content/events', defaultItemLayout: 'post' },
        ],
      },
      contentFiles: [
        {
          slug: 'news', path: 'content/news.md', content: '',
          frontmatter: { title: 'News', layout: 'list', layoutConfig: { collectionId: 'news', layout: 'post' } },
        },
        {
          slug: 'mixed', path: 'content/mixed.md', content: '',
          frontmatter: {
            title: 'Mixed', layout: 'list', collection: 'news',
            layoutConfig: { collectionId: 'events', layout: 'post' },
          },
        },
        {
          slug: 'missing', path: 'content/missing.md', content: '',
          frontmatter: { title: 'Missing', layout: 'list', layoutConfig: { collectionId: 'gone', layout: 'post' } },
        },
        {
          slug: 'unchosen', path: 'content/unchosen.md', content: '',
          frontmatter: { title: 'Unchosen', layout: 'page', displayCollection: true },
        },
        ...Array.from({ length: 12 }, (_, i) => file(`content/news/item-${i}.md`, { layout: 'post' })),
        file('content/events/one.md', { layout: 'post' }),
      ],
    } as unknown as LocalSiteData;
    renderPage(listingSite);

    const newsRow = screen.getByRole('link', { name: 'News' }).closest('tr')!;
    expect(within(newsRow).getByRole('img', { name: 'Collection page' })).toBeInTheDocument();
    expect(within(newsRow).getByText('Lists News · 12 items')).toBeInTheDocument();

    const mixedRow = screen.getByRole('link', { name: 'Mixed' }).closest('tr')!;
    expect(within(mixedRow).getByText('Lists News +1 · 13 items')).toBeInTheDocument();

    const missingRow = screen.getByRole('link', { name: 'Missing' }).closest('tr')!;
    expect(within(missingRow).getByText('Collection missing')).toBeInTheDocument();

    const unchosenRow = screen.getByRole('link', { name: 'Unchosen' }).closest('tr')!;
    expect(within(unchosenRow).getByText('No collection chosen')).toBeInTheDocument();
    expect(within(unchosenRow).queryByText('Collection missing')).not.toBeInTheDocument();
  });

  test('a status chip narrows the table and All brings everything back', async () => {
    renderPage();
    await userEvent.click(screen.getByRole('button', { name: 'Drafts' }));
    expect(screen.queryByRole('link', { name: 'Privacy' })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'About us' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'All' }));
    expect(screen.getByRole('link', { name: 'Privacy' })).toBeInTheDocument();
  });

  test('search narrows the rows; no match says so and offers to show everything', async () => {
    renderPage();
    await userEvent.type(screen.getByRole('searchbox', { name: 'Search pages' }), 'priv');
    expect(screen.queryByRole('link', { name: 'About us' })).not.toBeInTheDocument();
    await userEvent.clear(screen.getByRole('searchbox', { name: 'Search pages' }));
    await userEvent.type(screen.getByRole('searchbox', { name: 'Search pages' }), 'zzz');
    expect(screen.getByText('No pages match')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Show all pages' }));
    expect(screen.getByRole('link', { name: 'Privacy' })).toBeInTheDocument();
  });

  test('a site with no pages shows the first-run state', () => {
    renderPage({ ...site, manifest: { ...site.manifest, structure: [] }, contentFiles: [] } as unknown as LocalSiteData);
    expect(screen.getByRole('button', { name: 'Create your first page' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Create your first page' })).not.toBeInTheDocument();
    expect(screen.queryByText(/Pages are what visitors read/)).not.toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });

  test('shows a loading state until the site is available', () => {
    renderPage(null);
    expect(screen.getByText('Loading pages')).toBeInTheDocument();
  });

  test('a page whose scheduled time passes while the screen is open turns to Published', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-06-01T12:00:00Z'));
    try {
      const scheduled = {
        ...site,
        contentFiles: [file('content/index.md'), file('content/about-us.md', { publishAt: '2026-06-01T12:10:00Z' }), file('content/privacy.md')],
      } as unknown as LocalSiteData;
      renderPage(scheduled);
      expect(within(screen.getByRole('row', { name: /About us/ })).getByText(/^Scheduled for /)).toBeInTheDocument();
      act(() => { vi.advanceTimersByTime(11 * 60_000); });
      expect(within(screen.getByRole('row', { name: /About us/ })).getByText('Published')).toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });
});
