import { render, screen } from '@testing-library/react';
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
