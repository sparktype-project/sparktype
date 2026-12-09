import { render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';

const { storeState, statusMock } = vi.hoisted(() => ({
  storeState: {} as Record<string, unknown>,
  statusMock: vi.fn(),
}));

vi.mock('@/core/state/useAppStore', () => ({
  useAppStore: (selector: (state: Record<string, unknown>) => unknown) => selector(storeState),
}));
vi.mock('../useSiteStatus', () => ({ useSiteStatus: statusMock }));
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

describe('AppHeaderContent', () => {
  beforeEach(() => {
    storeState.getSiteById = () => ({
      siteId: 's1',
      manifest: { title: 'Studio notes' },
      contentFiles: [{ path: 'content/home.md', slug: 'home', content: '', frontmatter: { title: 'Home', layout: 'page', homepage: true } }],
    });
    statusMock.mockReturnValue({ kind: 'not-published', label: 'Not published', liveUrl: null });
  });

  test('links back to the Sites list and names the site and its status', () => {
    renderHeader();
    expect(screen.getByRole('link', { name: 'Sites' })).toHaveAttribute('href', '/');
    expect(screen.getByText('Studio notes')).toBeInTheDocument();
    expect(screen.getByText('Not published')).toBeInTheDocument();
    expect(screen.getByText('search box')).toBeInTheDocument();
    expect(screen.getByText('new menu')).toBeInTheDocument();
    expect(screen.getByText('account menu')).toBeInTheDocument();
  });

  test('Preview opens the open page, or the homepage elsewhere', () => {
    renderHeader('/sites/s1/edit/content/about');
    expect(screen.getByRole('link', { name: 'Preview' })).toHaveAttribute('href', '/sites/s1/view/about');
  });

  test('View site is disabled with no href until the site is published with an address', () => {
    renderHeader();
    const viewSite = screen.getByRole('button', { name: 'View site' });
    expect(viewSite).toHaveAttribute('aria-disabled', 'true');
    expect(screen.queryByRole('link', { name: 'View site' })).not.toBeInTheDocument();
  });

  test('View site opens the live address in a new tab once there is one', () => {
    statusMock.mockReturnValue({ kind: 'published', label: 'Live', liveUrl: 'https://x.test' });
    renderHeader();
    const link = screen.getByRole('link', { name: 'View site' });
    expect(link).toHaveAttribute('href', 'https://x.test');
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', 'noreferrer');
    expect(screen.getByText('Live')).toBeInTheDocument();
  });

  test('shows nothing while the site is not loaded', () => {
    storeState.getSiteById = () => undefined;
    const { container } = renderHeader();
    expect(container).toBeEmptyDOMElement();
  });
});
