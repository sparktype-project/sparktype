import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';

const { storeState, onlineMock } = vi.hoisted(() => ({
  storeState: {} as Record<string, unknown>,
  onlineMock: vi.fn(),
}));

vi.mock('@/core/state/useAppStore', () => ({
  useAppStore: (selector: (state: Record<string, unknown>) => unknown) => selector(storeState),
}));
vi.mock('@/features/sites/useSiteOnlineState', () => ({ useSiteOnlineState: onlineMock }));
vi.mock('@/features/editor/components/publish/PublishDialog', () => ({
  default: ({ open }: { open: boolean }) => (open ? <div>publish dialog</div> : null),
}));
vi.mock('../search/SiteSearch', () => ({ SiteSearch: () => <div>search box</div> }));
vi.mock('../QuickAddMenu', () => ({ QuickAddMenu: () => <div>new menu</div> }));
vi.mock('../AccountMenu', () => ({ AccountMenu: () => <div>account menu</div> }));

import AppHeaderContent from '../AppHeaderContent';

function renderHeader(path = '/sites/s1/settings') {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/sites/:siteId/*" element={<AppHeaderContent />} />
      </Routes>
    </MemoryRouter>,
  );
}

const localState = {
  kind: 'local',
  online: false,
  suspended: false,
  siteUrl: null,
  goingOnline: false,
};

const cloudState = (over: Partial<typeof localState> = {}) => ({
  kind: 'cloud',
  online: false,
  suspended: false,
  siteUrl: 'https://my-test-site.sparktype.site',
  goingOnline: false,
  ...over,
});

describe('AppHeaderContent', () => {
  beforeEach(() => {
    storeState.getSiteById = () => ({
      siteId: 's1',
      manifest: { title: 'Studio notes' },
      contentFiles: [{ path: 'content/home.md', slug: 'home', content: '', frontmatter: { title: 'Home', layout: 'page', homepage: true } }],
    });
    onlineMock.mockReturnValue(localState);
  });

  test('links back to the Sites list and names the site', () => {
    renderHeader();
    expect(screen.getByRole('link', { name: 'Sites' })).toHaveAttribute('href', '/');
    expect(screen.getByText('Studio notes')).toBeInTheDocument();
    expect(screen.getByText('search box')).toBeInTheDocument();
    expect(screen.getByText('new menu')).toBeInTheDocument();
    expect(screen.getByText('account menu')).toBeInTheDocument();
  });

  test('on a phone the Sites link is just the arrow and the status badge steps aside, so the actions fit', () => {
    onlineMock.mockReturnValue(cloudState({ online: false }));
    renderHeader();
    const link = screen.getByRole('link', { name: 'Sites' });
    expect(link.querySelector('span')).toHaveClass('max-sm:sr-only');
    expect(screen.getByRole('button', { name: 'Site status: Unpublished' }).parentElement).toHaveClass('max-sm:hidden');
  });

  test('the Sites link is only for small screens: on large ones the sidebar has it', () => {
    onlineMock.mockReturnValue(localState);
    renderHeader();
    expect(screen.getByRole('link', { name: 'Sites' }).className).toMatch(/\bmd:hidden\b/);
  });

  test('Preview opens the open page, or the homepage elsewhere', () => {
    renderHeader('/sites/s1/edit/content/about');
    expect(screen.getByRole('link', { name: 'Preview' })).toHaveAttribute('href', '/sites/s1/view/about');
  });

  test('a local site has no status badge and offers Publish site', async () => {
    const user = userEvent.setup();
    renderHeader();

    expect(screen.queryByRole('button', { name: /Site status:/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'View site' })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Publish site' }));
    expect(screen.getByText('publish dialog')).toBeInTheDocument();
  });

  test('a cloud site shows its status badge and no View site link while unpublished', () => {
    onlineMock.mockReturnValue(cloudState({ online: false }));
    renderHeader();

    expect(screen.getByRole('button', { name: 'Site status: Unpublished' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'View site' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Publish site' })).not.toBeInTheDocument();
  });

  test('an online cloud site shows the badge and links to the live address', () => {
    onlineMock.mockReturnValue(cloudState({ online: true }));
    renderHeader();

    expect(screen.getByRole('button', { name: 'Site status: Live' })).toBeInTheDocument();
    const link = screen.getByRole('link', { name: 'View site' });
    expect(link).toHaveAttribute('href', 'https://my-test-site.sparktype.site');
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', 'noreferrer');
  });

  test('a suspended cloud site shows the suspended badge and no View site link', () => {
    onlineMock.mockReturnValue(cloudState({ online: false, suspended: true }));
    renderHeader();

    expect(screen.getByRole('button', { name: 'Site status: Suspended' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'View site' })).not.toBeInTheDocument();
  });

  test('shows nothing while the site is not loaded', () => {
    storeState.getSiteById = () => undefined;
    const { container } = renderHeader();
    expect(container).toBeEmptyDOMElement();
  });
});
