import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import type { LocalSiteData } from '@/core/types';

const { storeState } = vi.hoisted(() => ({ storeState: {} as Record<string, unknown> }));

vi.mock('@/core/state/useAppStore', () => ({
  useAppStore: (selector: (state: Record<string, unknown>) => unknown) => selector(storeState),
}));
vi.mock('@/features/editor/components/CreateCollectionDialog', () => ({
  default: ({ open }: { open: boolean }) => (open ? <div>New collection dialog</div> : null),
}));

import CollectionsListPage from '../CollectionsListPage';

const post = (path: string, date: string) => ({ slug: path, path, content: '', frontmatter: { title: path, layout: 'post', date } });

function renderPage(site: unknown) {
  storeState.getSiteById = () => site;
  return render(
    <MemoryRouter initialEntries={['/sites/s1/collections']}>
      <Routes>
        <Route path="/sites/:siteId/collections" element={<CollectionsListPage />} />
      </Routes>
    </MemoryRouter>,
  );
}

describe('CollectionsListPage', () => {
  test('lists each collection with its address, item count and a link to open it', () => {
    renderPage({
      siteId: 's1',
      manifest: { siteId: 's1', title: 'T', collections: [{ id: 'news', name: 'News', contentPath: 'content/news/', defaultItemLayout: 'post' }] },
      contentFiles: [post('content/news/a.md', '2026-02-01'), post('content/news/b.md', '2026-03-02')],
    } as unknown as LocalSiteData);

    expect(screen.getByRole('link', { name: 'News' })).toHaveAttribute('href', '/sites/s1/collections/news');
    expect(screen.getByText('/news')).toBeInTheDocument();
    expect(screen.getByText('2')).toBeInTheDocument();
  });

  test('the Pages column links the first listing to the collection screen, shows +N and None', () => {
    renderPage({
      siteId: 's1',
      manifest: {
        siteId: 's1',
        title: 'T',
        structure: [
          { type: 'page', title: 'Our news', slug: 'our-news', path: 'content/our-news.md', children: [] },
          { type: 'page', title: 'Featured news', slug: 'featured-news', path: 'content/featured-news.md', children: [] },
        ],
        collections: [
          { id: 'news', name: 'News', contentPath: 'content/news/', defaultItemLayout: 'post' },
          { id: 'events', name: 'Events', contentPath: 'content/events/', defaultItemLayout: 'post' },
        ],
      },
      contentFiles: [
        {
          path: 'content/our-news.md',
          slug: 'our-news',
          content: '',
          frontmatter: { title: 'Our news', layout: 'list', layoutConfig: { collectionId: 'news', layout: 'post' } },
        },
        {
          path: 'content/featured-news.md',
          slug: 'featured-news',
          content: '',
          frontmatter: { title: 'Featured news', layout: 'list', layoutConfig: { collectionId: 'news', layout: 'post' } },
        },
      ],
    } as unknown as LocalSiteData);

    expect(screen.getByRole('columnheader', { name: 'Pages' })).toBeInTheDocument();
    const newsRow = screen.getByRole('link', { name: 'News' }).closest('tr')!;
    expect(within(newsRow).getByRole('link', { name: 'Our news' })).toHaveAttribute(
      'href',
      '/sites/s1/collections/news',
    );
    expect(within(newsRow).getByText('+1')).toBeInTheDocument();
    expect(within(newsRow).queryByRole('button', { name: /Add page/ })).not.toBeInTheDocument();

    const eventsRow = screen.getByRole('link', { name: 'Events' }).closest('tr')!;
    expect(within(eventsRow).getByText('None')).toBeInTheDocument();
  });

  test('New collection opens the dialog', async () => {
    renderPage({ siteId: 's1', manifest: { siteId: 's1', title: 'T', collections: [] }, contentFiles: [] });
    await userEvent.click(screen.getByRole('button', { name: 'New collection' }));
    expect(screen.getByText('New collection dialog')).toBeInTheDocument();
  });

  test('with no collections it says so and offers to make the first one', async () => {
    renderPage({ siteId: 's1', manifest: { siteId: 's1', title: 'T' }, contentFiles: [] });
    expect(screen.getByText('No collections yet')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Make your first collection' }));
    expect(screen.getByText('New collection dialog')).toBeInTheDocument();
  });
});
