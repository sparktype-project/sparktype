import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';

const { storeState, addOrUpdateContentFile, createCollectionPage, navigate } = vi.hoisted(() => ({
  storeState: {} as Record<string, unknown>,
  addOrUpdateContentFile: vi.fn<(siteId: string, path: string, markdown: string) => Promise<boolean>>(
    async () => true,
  ),
  createCollectionPage: vi.fn(),
  navigate: vi.fn(),
}));

vi.mock('@/core/state/useAppStore', () => {
  const useAppStore = (selector: (state: Record<string, unknown>) => unknown) => selector(storeState);
  Object.assign(useAppStore, {
    getState: () => ({ addOrUpdateContentFile, createCollectionPage }),
  });
  return { useAppStore };
});

vi.mock('react-router-dom', async () => {
  const actual = await vi.importActual<typeof import('react-router-dom')>('react-router-dom');
  return { ...actual, useNavigate: () => navigate };
});

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() } }));

vi.mock('@/features/editor/components/CreateCollectionDialog', () => ({
  default: ({ open }: { open: boolean }) => (open ? <div>New collection dialog</div> : null),
}));

import NewPageDialog from '../NewPageDialog';
import { toast } from 'sonner';

const collectionsSite = {
  contentFiles: [],
  manifest: {
    collections: [
      { id: 'news', name: 'News', contentPath: 'content/news', defaultItemLayout: 'post' },
      { id: 'events', name: 'Events', contentPath: 'content/events', defaultItemLayout: 'post' },
    ],
  },
};

function renderDialog(open = true) {
  return render(
    <MemoryRouter>
      <NewPageDialog siteId="s1" open={open} onOpenChange={() => {}} />
    </MemoryRouter>,
  );
}

describe('NewPageDialog', () => {
  beforeEach(() => {
    addOrUpdateContentFile.mockClear();
    createCollectionPage.mockReset();
    createCollectionPage.mockResolvedValue({ ok: true, path: 'content/news.md', slug: 'news' });
    navigate.mockClear();
    vi.mocked(toast.error).mockClear();
    storeState.getSiteById = () => ({ contentFiles: [], manifest: { collections: [] } });
  });

  test('creates a new page as a draft and opens it', async () => {
    render(
      <MemoryRouter>
        <NewPageDialog siteId="s1" open onOpenChange={() => {}} />
      </MemoryRouter>,
    );

    await userEvent.type(screen.getByLabelText('Page title'), 'About us');
    await userEvent.click(screen.getByRole('button', { name: 'Create page' }));

    await waitFor(() => expect(addOrUpdateContentFile).toHaveBeenCalled());
    const [, path, markdown] = addOrUpdateContentFile.mock.calls[0];
    expect(path).toBe('content/about-us.md');
    expect(markdown).toContain('published: false');
    expect(navigate).toHaveBeenCalledWith('/sites/s1/edit/content/about-us');
  });

  test('refuses a slug another content file already uses, with the same message', async () => {
    storeState.getSiteById = () => ({
      contentFiles: [{ path: 'content/news.md', slug: 'news', frontmatter: { title: 'News', layout: 'page' } }],
      manifest: { collections: [] },
    });
    render(
      <MemoryRouter>
        <NewPageDialog siteId="s1" open onOpenChange={() => {}} />
      </MemoryRouter>,
    );

    await userEvent.type(screen.getByLabelText('Page title'), 'News');
    await userEvent.click(screen.getByRole('button', { name: 'Create page' }));

    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith('A page with the slug "news" already exists.'),
    );
    expect(addOrUpdateContentFile).not.toHaveBeenCalled();
    expect(navigate).not.toHaveBeenCalled();
  });

  test('allows a slug no content file uses', async () => {
    storeState.getSiteById = () => ({
      contentFiles: [{ path: 'content/news.md', slug: 'news', frontmatter: { title: 'News', layout: 'page' } }],
      manifest: { collections: [] },
    });
    render(
      <MemoryRouter>
        <NewPageDialog siteId="s1" open onOpenChange={() => {}} />
      </MemoryRouter>,
    );

    await userEvent.type(screen.getByLabelText('Page title'), 'About us');
    await userEvent.click(screen.getByRole('button', { name: 'Create page' }));

    await waitFor(() => expect(addOrUpdateContentFile).toHaveBeenCalled());
    const [, path] = addOrUpdateContentFile.mock.calls[0];
    expect(path).toBe('content/about-us.md');
  });
});

describe('NewPageDialog collection pages', () => {
  beforeEach(() => {
    addOrUpdateContentFile.mockClear();
    createCollectionPage.mockReset();
    createCollectionPage.mockResolvedValue({ ok: true, path: 'content/news.md', slug: 'news' });
    navigate.mockClear();
    vi.mocked(toast.error).mockClear();
    vi.mocked(toast.success).mockClear();
    storeState.getSiteById = () => collectionsSite;
  });

  test('offers Page (selected) and Collection page cards with their descriptions', () => {
    renderDialog();
    expect(screen.getByRole('radio', { name: 'Page' })).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByRole('radio', { name: 'Collection page' })).toHaveAttribute('aria-checked', 'false');
    expect(screen.getByText('Text, images and cards.')).toBeInTheDocument();
    expect(screen.getByText('Lists the items of a collection.')).toBeInTheDocument();
    expect(screen.getByLabelText('Page title')).toBeInTheDocument();
    expect(screen.queryByRole('combobox', { name: 'Collection' })).not.toBeInTheDocument();
  });

  test('choosing Collection page shows the collection select and defaults title and address', async () => {
    renderDialog();
    await userEvent.click(screen.getByRole('radio', { name: 'Collection page' }));

    expect(screen.getByRole('combobox', { name: 'Collection' })).toBeInTheDocument();
    expect(screen.getByLabelText('Title')).toHaveValue('News');
    expect(screen.getByLabelText('Address')).toHaveValue('news');
  });

  test('typing an address that is taken explains why and disables Create page', async () => {
    storeState.getSiteById = () => ({
      contentFiles: [{ path: 'content/news.md', slug: 'news', frontmatter: { title: 'News', layout: 'page' } }],
      manifest: {
        collections: [{ id: 'updates', name: 'Updates', contentPath: 'content/updates', defaultItemLayout: 'post' }],
      },
    });
    renderDialog();
    await userEvent.click(screen.getByRole('radio', { name: 'Collection page' }));
    const address = screen.getByLabelText('Address');
    expect(address).toHaveValue('updates');
    await userEvent.clear(address);
    await userEvent.type(address, 'news');

    expect(
      screen.getByText('A page at /news already exists. Choose another address.'),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Create page' })).toBeDisabled();
  });

  test('treats an old collection page address as taken', async () => {
    storeState.getSiteById = () => ({
      contentFiles: [
        {
          path: 'content/blog.md',
          slug: 'blog',
          frontmatter: { title: 'Blog', layout: 'page', collection: 'news' },
        },
      ],
      manifest: {
        collections: [{ id: 'news', name: 'News', contentPath: 'content/news', defaultItemLayout: 'post' }],
        structure: [
          { type: 'page', title: 'Blog', slug: 'blog', path: 'content/blog.md', children: [] },
        ],
      },
    });
    renderDialog();
    await userEvent.click(screen.getByRole('radio', { name: 'Collection page' }));

    expect(
      screen.getByText('A page at /news already exists. Choose another address.'),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Create page' })).toBeDisabled();
  });

  test('cleans the typed address before checking and saving it', async () => {
    createCollectionPage.mockResolvedValue({
      ok: true,
      path: 'content/news-archive.md',
      slug: 'news-archive',
    });
    renderDialog();
    await userEvent.click(screen.getByRole('radio', { name: 'Collection page' }));
    const address = screen.getByLabelText('Address');
    await userEvent.clear(address);
    await userEvent.type(address, 'News Archive');

    await userEvent.click(screen.getByRole('button', { name: 'Create page' }));

    await waitFor(() =>
      expect(createCollectionPage).toHaveBeenCalledWith('s1', {
        collectionId: 'news',
        title: 'News',
        slug: 'news-archive',
      }),
    );
  });

  test('cleans a leading slash from a pasted address', async () => {
    renderDialog();
    await userEvent.click(screen.getByRole('radio', { name: 'Collection page' }));
    const address = screen.getByLabelText('Address');
    await userEvent.clear(address);
    await userEvent.type(address, '/news');

    await userEvent.click(screen.getByRole('button', { name: 'Create page' }));

    await waitFor(() =>
      expect(createCollectionPage).toHaveBeenCalledWith('s1', {
        collectionId: 'news',
        title: 'News',
        slug: 'news',
      }),
    );
  });

  test('refuses an address containing a slash with an inline error and disables Create page', async () => {
    renderDialog();
    await userEvent.click(screen.getByRole('radio', { name: 'Collection page' }));
    const address = screen.getByLabelText('Address');
    await userEvent.clear(address);
    await userEvent.type(address, 'news/featured');

    expect(screen.getByText("Address can't contain a slash.")).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Create page' })).toBeDisabled();
    expect(createCollectionPage).not.toHaveBeenCalled();
  });

  test('creates the collection page with its collection, title and address, then opens its editor', async () => {
    createCollectionPage.mockResolvedValue({
      ok: true,
      path: 'content/latest-news.md',
      slug: 'latest-news',
    });
    renderDialog();
    await userEvent.click(screen.getByRole('radio', { name: 'Collection page' }));
    const title = screen.getByLabelText('Title');
    await userEvent.clear(title);
    await userEvent.type(title, 'Latest news');
    expect(screen.getByLabelText('Address')).toHaveValue('latest-news');

    await userEvent.click(screen.getByRole('button', { name: 'Create page' }));

    await waitFor(() =>
      expect(createCollectionPage).toHaveBeenCalledWith('s1', {
        collectionId: 'news',
        title: 'Latest news',
        slug: 'latest-news',
      }),
    );
    expect(addOrUpdateContentFile).not.toHaveBeenCalled();
    expect(navigate).toHaveBeenCalledWith('/sites/s1/edit/content/latest-news');
  });

  test('with no collections it says so and offers a New collection button instead of the select', async () => {
    storeState.getSiteById = () => ({ contentFiles: [], manifest: { collections: [] } });
    renderDialog();
    await userEvent.click(screen.getByRole('radio', { name: 'Collection page' }));

    expect(screen.getByText('You have no collections yet.')).toBeInTheDocument();
    expect(screen.queryByRole('combobox', { name: 'Collection' })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'New collection' }));
    expect(screen.getByText('New collection dialog')).toBeInTheDocument();
  });

  test('an initial collection starts at the first free address when its own address is taken', () => {
    storeState.getSiteById = () => ({
      contentFiles: [
        {
          path: 'content/news.md',
          slug: 'news',
          frontmatter: { title: 'News', layout: 'list', layoutConfig: { collectionId: 'news', layout: 'post' } },
        },
      ],
      manifest: {
        collections: [{ id: 'news', name: 'News', contentPath: 'content/news', defaultItemLayout: 'post' }],
        structure: [{ type: 'page', title: 'News', slug: 'news', path: 'content/news.md', children: [] }],
      },
    });
    render(
      <MemoryRouter>
        <NewPageDialog
          siteId="s1"
          open
          onOpenChange={() => {}}
          initial={{ kind: 'collection', collectionId: 'news' }}
        />
      </MemoryRouter>,
    );

    expect(screen.getByLabelText('Address')).toHaveValue('news-2');
    expect(screen.queryByText(/already exists/)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Create page' })).toBeEnabled();
  });

  test('an initial collection opens on Collection page with that collection selected', () => {
    render(
      <MemoryRouter>
        <NewPageDialog
          siteId="s1"
          open
          onOpenChange={() => {}}
          initial={{ kind: 'collection', collectionId: 'events' }}
        />
      </MemoryRouter>,
    );

    expect(screen.getByRole('radio', { name: 'Collection page' })).toHaveAttribute(
      'aria-checked',
      'true',
    );
    expect(screen.getByRole('combobox', { name: 'Collection' })).toHaveTextContent('Events');
    expect(screen.getByLabelText('Title')).toHaveValue('Events');
    expect(screen.getByLabelText('Address')).toHaveValue('events');
  });

  test('the title is focused on open', () => {
    renderDialog();
    expect(screen.getByLabelText('Page title')).toHaveFocus();
  });

  test('the kind cards are a keyboard-operable radio group', async () => {
    renderDialog();
    const page = screen.getByRole('radio', { name: 'Page' });
    page.focus();
    await userEvent.keyboard('{ArrowRight}');
    expect(screen.getByRole('radio', { name: 'Collection page' })).toHaveAttribute(
      'aria-checked',
      'true',
    );
    expect(screen.getByRole('radio', { name: 'Collection page' })).toHaveFocus();
    await userEvent.keyboard('{ArrowLeft}');
    expect(screen.getByRole('radio', { name: 'Page' })).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByRole('radio', { name: 'Page' })).toHaveFocus();
  });
});
