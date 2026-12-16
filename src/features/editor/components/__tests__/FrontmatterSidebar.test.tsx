import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { CollectionContext } from '@/core/services/collectionContext.service';

const { storeState } = vi.hoisted(() => ({ storeState: {} as Record<string, unknown> }));
vi.mock('@/core/state/useAppStore', () => ({
  useAppStore: Object.assign(
    (selector: (state: Record<string, unknown>) => unknown) => selector(storeState),
    { getState: () => storeState },
  ),
}));
vi.mock('@/core/services/config/configHelpers.service', () => ({ getAvailableLayouts: async () => [] }));
vi.mock('@/features/editor/components/forms/LayoutSelector', () => ({
  default: ({ filterByType }: { filterByType?: string }) => (
    <div>
      <span>Layout selector</span>
      <span data-testid="layout-filter">{filterByType}</span>
    </div>
  ),
}));
vi.mock('@/features/editor/components/forms/PageMetaDataForm', () => ({
  default: ({ hiddenFields }: { hiddenFields?: string[] }) => <div>Details form hiding {(hiddenFields ?? []).join(',')}</div>,
}));
vi.mock('@/features/editor/components/forms/SeoSettingsForm', () => ({ default: () => <div>SEO form</div> }));
vi.mock('@/features/editor/components/forms/AddressField', () => ({ default: () => <div>Address field</div> }));
vi.mock('@/features/editor/components/forms/ParentPagePicker', () => ({ default: () => <div>Parent picker</div> }));
vi.mock('@/features/editor/components/forms/MenuSettings', () => ({ default: () => <div>Menu settings</div> }));
vi.mock('@/features/editor/components/TagSelector', () => ({ MultiTagSelector: () => <div>Tag selector</div> }));

import FrontmatterSidebar from '../FrontmatterSidebar';

const pageContext = { isCollectionItem: false, collection: null, displayName: 'Page' } as unknown as CollectionContext;
const itemContext = { isCollectionItem: true, collection: { id: 'news', defaultItemLayout: 'post' }, displayName: 'News' } as unknown as CollectionContext;

function renderSidebar(overrides: Record<string, unknown> = {}) {
  storeState.setAsHomepage = vi.fn();
  storeState.getSiteById = () => ({ contentFiles: [{ path: 'content/about.md', frontmatter: { homepage: false } }] });
  const props: Record<string, unknown> = {
    siteId: 's1', filePath: 'content/about.md', manifest: { siteId: 's1' }, layoutFiles: [], themeFiles: [],
    frontmatter: { title: 'About', layout: 'page' }, onFrontmatterChange: vi.fn(), isNewFileMode: false,
    slug: 'about', onSlugChange: vi.fn(), onDelete: vi.fn(), collectionContext: pageContext,
    isPublished: true, onPublish: vi.fn(), onUnpublish: vi.fn(), ...overrides,
  };
  return render(<FrontmatterSidebar {...(props as never as Parameters<typeof FrontmatterSidebar>[0])} />);
}

describe('FrontmatterSidebar', () => {
  test.each([
    ['an ordinary page', { title: 'About', layout: 'page' }],
    ['a listing', { title: 'News', layout: 'list', layoutConfig: { collectionId: 'news', layout: 'post' } }],
    ['a half-set-up listing', { title: 'News', layout: 'page', displayCollection: true }],
    ['a legacy collection page', { title: 'News', layout: 'page', collection: 'news' }],
  ])('has no Display collection switch for %s', async (_name, frontmatter) => {
    renderSidebar({ frontmatter });
    await screen.findByText('Layout selector');
    expect(screen.queryByText('Display collection')).not.toBeInTheDocument();
    expect(screen.queryByRole('switch', { name: 'Display collection' })).not.toBeInTheDocument();
  });

  test.each([
    ['ordinary page', { title: 'About', layout: 'page' }, 'page'],
    ['new-style listing', { title: 'News', layout: 'list', layoutConfig: { collectionId: 'news', layout: 'post' } }, 'list'],
    ['legacy collection page', { title: 'News', layout: 'page', collection: 'posts' }, 'list'],
    ['half-set-up listing', { title: 'News', layout: 'page', displayCollection: true }, 'list'],
  ])('%s offers %s layouts only', async (_name, frontmatter, expectedType) => {
    renderSidebar({ frontmatter });
    await screen.findByText('Layout selector');
    expect(screen.getByTestId('layout-filter')).toHaveTextContent(expectedType);
  });

  test('a page shows layout, an editable address, parent, menu settings and details without a second menu title', async () => {
    renderSidebar();
    expect(await screen.findByText('Layout selector')).toBeInTheDocument();
    expect(screen.getByText('Address field')).toBeInTheDocument();
    expect(screen.getByText('Parent picker')).toBeInTheDocument();
    expect(screen.getByText('Menu settings')).toBeInTheDocument();
    expect(screen.getByText('Details form hiding menuTitle,published')).toBeInTheDocument();
  });

  test('the Published switch is on for a published page and turns off through unpublish', async () => {
    const onUnpublish = vi.fn();
    const onPublish = vi.fn();
    renderSidebar({ isPublished: true, onUnpublish, onPublish });
    await screen.findByText('Layout selector');
    const toggle = screen.getByRole('switch', { name: 'Published' });
    expect(toggle).toBeChecked();
    await userEvent.click(toggle);
    expect(onUnpublish).toHaveBeenCalled();
    expect(onPublish).not.toHaveBeenCalled();
  });

  test('turning Published on for a draft opens the publish flow instead of flipping the flag', async () => {
    const onPublish = vi.fn();
    const onUnpublish = vi.fn();
    renderSidebar({ isPublished: false, onPublish, onUnpublish });
    await screen.findByText('Layout selector');
    const toggle = screen.getByRole('switch', { name: 'Published' });
    expect(toggle).not.toBeChecked();
    await userEvent.click(toggle);
    expect(onPublish).toHaveBeenCalled();
    expect(onUnpublish).not.toHaveBeenCalled();
  });

  test('has no Metadata or Advanced sections; search and sharing is collapsed until opened', async () => {
    renderSidebar();
    await screen.findByText('Layout selector');
    expect(screen.queryByText('Metadata')).not.toBeInTheDocument();
    expect(screen.queryByText('Advanced')).not.toBeInTheDocument();
    expect(screen.queryByText('SEO form')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Search and sharing' }));
    expect(screen.getByText('SEO form')).toBeInTheDocument();
  });

  test('use as homepage is off for an ordinary page and sets it when switched on', async () => {
    renderSidebar();
    await screen.findByText('Layout selector');
    const toggle = screen.getByRole('switch', { name: 'Use as homepage' });
    expect(toggle).not.toBeChecked();
    await userEvent.click(toggle);
    expect(storeState.setAsHomepage).toHaveBeenCalledWith('s1', 'content/about.md');
  });

  test('using a page as the homepage refreshes the open page with the redirect the store just recorded', async () => {
    const onFrontmatterChange = vi.fn();
    renderSidebar({ onFrontmatterChange });
    // The store action records the page's old address in the file's frontmatter.
    storeState.setAsHomepage = vi.fn(async () => {
      storeState.getSiteById = () => ({ contentFiles: [{ path: 'content/about.md', frontmatter: { homepage: true, redirect_from: ['/about'] } }] });
    });
    await screen.findByText('Layout selector');
    await userEvent.click(screen.getByRole('switch', { name: 'Use as homepage' }));
    // Without this the editor's older copy of the frontmatter would erase it on the next save.
    await vi.waitFor(() => expect(onFrontmatterChange).toHaveBeenCalledWith({ homepage: true, redirect_from: ['/about'] }));
  });

  test('delete page asks first, then deletes', async () => {
    const onDelete = vi.fn();
    renderSidebar({ onDelete });
    await screen.findByText('Layout selector');
    await userEvent.click(screen.getByRole('button', { name: 'Delete page' }));
    const dialog = await screen.findByRole('alertdialog');
    expect(onDelete).not.toHaveBeenCalled();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Delete page' }));
    expect(onDelete).toHaveBeenCalled();
  });

  test('a collection item has tags but no layout, address, parent, menu settings or homepage switch', async () => {
    renderSidebar({ collectionContext: itemContext });
    expect(await screen.findByText('Tag selector')).toBeInTheDocument();
    expect(screen.queryByText('Layout selector')).not.toBeInTheDocument();
    expect(screen.queryByText('Address field')).not.toBeInTheDocument();
    expect(screen.queryByText('Parent picker')).not.toBeInTheDocument();
    expect(screen.queryByText('Menu settings')).not.toBeInTheDocument();
    expect(screen.queryByRole('switch', { name: 'Use as homepage' })).not.toBeInTheDocument();
  });

  test('a new collection item keeps its slug field too', async () => {
    renderSidebar({ collectionContext: itemContext, isNewFileMode: true });
    await screen.findByText('Tag selector');
    expect(screen.getByRole('textbox', { name: 'Page slug' })).toBeInTheDocument();
    expect(screen.queryByText('Parent picker')).not.toBeInTheDocument();
  });

  test('a new page keeps its slug field and has no parent picker, menu settings or delete', async () => {
    renderSidebar({ isNewFileMode: true });
    await screen.findByText('Layout selector');
    expect(screen.getByRole('textbox', { name: 'Page slug' })).toBeInTheDocument();
    expect(screen.queryByText('Parent picker')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Delete page' })).not.toBeInTheDocument();
  });
});
