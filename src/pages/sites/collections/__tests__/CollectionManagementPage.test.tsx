import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { toast } from 'sonner';

const { storeState, navigate } = vi.hoisted(() => ({
  storeState: {} as Record<string, unknown>,
  navigate: vi.fn(),
}));

vi.mock('@/core/state/useAppStore', () => ({
  useAppStore: (selector: (state: Record<string, unknown>) => unknown) => selector(storeState),
}));
vi.mock('react-router-dom', async () => {
  const actual = await vi.importActual<typeof import('react-router-dom')>('react-router-dom');
  return { ...actual, useNavigate: () => navigate };
});
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));
vi.mock('@/features/editor/contexts/EditorProvider', () => ({ EditorProvider: ({ children }: { children: React.ReactNode }) => <>{children}</> }));
vi.mock('@/features/editor/components/ErrorBoundary', () => ({ CollectionErrorBoundary: ({ children }: { children: React.ReactNode }) => <>{children}</> }));
vi.mock('@/features/editor/components/CollectionItemList', () => ({ default: () => <p>item list</p> }));
vi.mock('@/features/editor/components/CollectionSettingsSidebar', () => ({
  default: () => <label>Name<input defaultValue="News" /></label>,
}));
vi.mock('@/features/editor/components/NewPageDialog', () => ({
  default: ({ open, initial }: { open?: boolean; initial?: { kind: string; collectionId: string } }) => (
    open ? <div>New page dialog {initial?.kind} {initial?.collectionId}</div> : null
  ),
}));

import CollectionManagementPage from '../CollectionManagementPage';

const site = {
  siteId: 's1',
  manifest: {
    siteId: 's1',
    title: 'T',
    collections: [{ id: 'news', name: 'News', contentPath: 'content/news/', defaultItemLayout: 'post', settings: { description: 'What is new' } }],
  },
};

function renderPage(path = '/sites/s1/collections/news', siteData: unknown = site) {
  storeState.getSiteById = () => siteData;
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes><Route path="/sites/:siteId/collections/:collectionId" element={<CollectionManagementPage />} /></Routes>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  navigate.mockClear();
  vi.mocked(toast.error).mockClear();
  storeState.createCollectionPage = vi.fn(async () => ({ ok: true, path: 'content/news.md', slug: 'news' }));
});

describe('CollectionManagementPage', () => {
  test('has the same column and heading as Pages, Menus and Collections', () => {
    renderPage();
    const heading = screen.getByRole('heading', { level: 1, name: 'News' });
    expect(heading).toHaveClass('text-3xl', 'font-bold');
    expect(heading.closest('.max-w-\\[1000px\\]')).toHaveClass('mx-auto', 'p-6', 'md:p-10');
  });

  test('links back to Collections, shows the description and the item list', () => {
    renderPage();
    expect(screen.getByRole('link', { name: 'Collections' })).toHaveAttribute('href', '/sites/s1/collections');
    expect(screen.getByText('What is new')).toBeInTheDocument();
    expect(screen.getByText('item list')).toBeInTheDocument();
  });

  test('settings are in a drawer that starts closed, opened by a Settings button', async () => {
    renderPage();
    expect(screen.getByLabelText('Name')).not.toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'Settings' }));
    expect(screen.getByRole('complementary', { name: 'Collection settings' })).toBeVisible();
    expect(screen.getByLabelText('Name')).toBeVisible();
  });

  test('closing the drawer hides the settings again', async () => {
    renderPage();
    await userEvent.click(screen.getByRole('button', { name: 'Settings' }));
    await userEvent.click(screen.getByRole('button', { name: 'Close collection settings' }));
    expect(screen.getByLabelText('Name')).not.toBeVisible();
  });

  test('an edit survives closing and reopening the drawer', async () => {
    renderPage();
    await userEvent.click(screen.getByRole('button', { name: 'Settings' }));
    await userEvent.type(screen.getByLabelText('Name'), ' now');
    await userEvent.click(screen.getByRole('button', { name: 'Close collection settings' }));
    await userEvent.click(screen.getByRole('button', { name: 'Settings' }));
    expect(screen.getByLabelText('Name')).toHaveValue('News now');
  });

  test('has no page-tree column or side panels of its own', () => {
    renderPage();
    expect(screen.queryByRole('complementary', { name: /file|page tree/i })).not.toBeInTheDocument();
  });

  test('an unknown collection says so and links back', () => {
    renderPage('/sites/s1/collections/nope');
    expect(screen.getByText('Collection not found')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /All collections/ })).toBeInTheDocument();
  });

  test('with no listing it explains and adds the default page, then opens its editor', async () => {
    const createCollectionPage = vi.fn(async () => ({ ok: true, path: 'content/news.md', slug: 'news' }));
    storeState.createCollectionPage = createCollectionPage;
    renderPage();

    expect(
      screen.getByText('No page shows this collection yet. Add one to list its items on your site.'),
    ).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Add page' }));

    await waitFor(() =>
      expect(createCollectionPage).toHaveBeenCalledWith('s1', { collectionId: 'news' }),
    );
    expect(navigate).toHaveBeenCalledWith('/sites/s1/edit/content/news');
  });

  test('when the default page address is taken it tells the person where to add one instead', async () => {
    storeState.createCollectionPage = vi.fn(async () => ({ ok: false, reason: 'address-taken' }));
    renderPage();

    await userEvent.click(screen.getByRole('button', { name: 'Add page' }));

    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(
        'A page at /news already exists. Add a page from Pages and choose another address.',
      ),
    );
    expect(navigate).not.toHaveBeenCalled();
  });

  test('with listings it shows where the collection is listed and opens a new collection page dialog', async () => {
    const withListings = {
      ...site,
      manifest: {
        ...site.manifest,
        structure: [
          { type: 'page', title: 'Our news', slug: 'our-news', path: 'content/our-news.md', children: [] },
          { type: 'page', title: 'Featured news', slug: 'featured-news', path: 'content/featured-news.md', children: [] },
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
    };
    renderPage('/sites/s1/collections/news', withListings);

    expect(screen.getByText('Shown on')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Our news' })).toHaveAttribute(
      'href',
      '/sites/s1/edit/content/our-news',
    );
    expect(screen.getByRole('link', { name: 'Featured news' })).toHaveAttribute(
      'href',
      '/sites/s1/edit/content/featured-news',
    );
    expect(screen.queryByText(/No page shows this collection yet/)).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Add another page' }));
    expect(await screen.findByText(/New page dialog/)).toHaveTextContent('collection news');
  });
});
