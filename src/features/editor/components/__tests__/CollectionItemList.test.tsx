import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import CollectionItemList from '../CollectionItemList';
import { createSiteFixture } from '@/test/support/siteFixtures';

const { storeState } = vi.hoisted(() => ({ storeState: {} as Record<string, unknown> }));

vi.mock('@/core/state/useAppStore', () => ({
  useAppStore: (selector: (state: Record<string, unknown>) => unknown) => selector(storeState),
}));

function renderList(extra: Record<string, unknown>) {
  const site = createSiteFixture('collectionSite');
  const post = site.contentFiles!.find((file) => file.path === 'content/posts/launch-day.md')!;
  Object.assign(post.frontmatter, extra);
  storeState.getSiteById = () => site;
  storeState.updateContentFileOnly = vi.fn();
  storeState.deleteContentFileAndState = vi.fn();
  render(
    <MemoryRouter>
      <CollectionItemList siteId={site.siteId} collectionId="posts" />
    </MemoryRouter>,
  );
}

describe('CollectionItemList status badge', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-06-01T12:00:00Z'));
  });
  afterEach(() => vi.useRealTimers());

  test('shows Scheduled for <date> while the item is held back', () => {
    renderList({ publishAt: '2026-06-10T09:00:00Z' });
    expect(screen.getByText(/^Scheduled for /)).toBeInTheDocument();
    expect(within(screen.getByRole('table')).queryByText('Published')).not.toBeInTheDocument();
  });

  test('shows Published once the time has passed or the stored value is invalid', () => {
    renderList({ publishAt: 'soon' });
    expect(within(screen.getByRole('table')).getByText('Published')).toBeInTheDocument();
  });

  test('a draft stays a draft whatever its schedule says', () => {
    renderList({ publishAt: '2026-06-10T09:00:00Z', published: false });
    expect(within(screen.getByRole('table')).getByText('Draft')).toBeInTheDocument();
  });
});

describe('CollectionItemList filters and tags', () => {
  const extra = (path: string, title: string, frontmatter: Record<string, unknown>) => ({
    slug: path, path, content: '', frontmatter: { title, layout: 'post', ...frontmatter },
  });

  function renderFilterable() {
    const site = createSiteFixture('collectionSite');
    site.manifest.tags = [{ id: 't1', name: 'Process', groupId: 'topics' }];
    site.contentFiles = [
      ...site.contentFiles!.filter((file) => file.path !== 'content/posts/launch-day.md'),
      extra('content/posts/live.md', 'Live post', { date: '2026-02-01', tags: { topics: ['t1'] } }),
      extra('content/posts/held.md', 'Held post', { date: '2026-02-02', published: false }),
      extra('content/posts/other.md', 'Other post', { date: '2026-02-03' }),
    ];
    storeState.getSiteById = () => site;
    storeState.updateContentFileOnly = vi.fn();
    storeState.deleteContentFileAndState = vi.fn();
    return render(
      <MemoryRouter>
        <CollectionItemList siteId={site.siteId} collectionId="posts" />
      </MemoryRouter>,
    );
  }

  test('shows the names of an item’s tags', () => {
    renderFilterable();
    expect(screen.getByText('Process')).toBeInTheDocument();
  });

  test('a status chip narrows the list, and All brings everything back', async () => {
    renderFilterable();
    expect(screen.getByText('Live post')).toBeInTheDocument();
    expect(screen.getByText('Held post')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Drafts' }));
    expect(screen.queryByText('Live post')).not.toBeInTheDocument();
    expect(screen.getByText('Held post')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'All' }));
    expect(screen.getByText('Live post')).toBeInTheDocument();
  });

  test('an empty filter says so and offers to show everything', async () => {
    renderFilterable();
    await userEvent.click(screen.getByRole('button', { name: 'Scheduled' }));
    expect(screen.getByText('Nothing scheduled')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Show all items' }));
    expect(screen.getByText('Live post')).toBeInTheDocument();
  });

  test('the primary action is New item', () => {
    renderFilterable();
    expect(screen.getByRole('link', { name: 'New item' })).toBeInTheDocument();
  });

  test('the tag filter narrows the list to items with that tag', async () => {
    renderFilterable();
    await userEvent.click(screen.getByRole('combobox', { name: 'Filter by tag' }));
    await userEvent.click(await screen.findByRole('option', { name: 'Process' }));
    expect(screen.getByText('Live post')).toBeInTheDocument();
    expect(screen.queryByText('Other post')).not.toBeInTheDocument();
    expect(screen.queryByText('Held post')).not.toBeInTheDocument();
  });

  test('no tag filter appears when no item has a tag', () => {
    const site = createSiteFixture('collectionSite');
    site.contentFiles!.forEach((file) => { delete file.frontmatter.tags; });
    storeState.getSiteById = () => site;
    render(
      <MemoryRouter>
        <CollectionItemList siteId={site.siteId} collectionId="posts" />
      </MemoryRouter>,
    );
    expect(screen.queryByRole('combobox', { name: 'Filter by tag' })).not.toBeInTheDocument();
  });
});
