import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';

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
vi.mock('@/features/editor/contexts/EditorProvider', () => ({ EditorProvider: ({ children }: { children: React.ReactNode }) => <>{children}</> }));
vi.mock('@/features/editor/components/ErrorBoundary', () => ({ CollectionErrorBoundary: ({ children }: { children: React.ReactNode }) => <>{children}</> }));
vi.mock('@/features/editor/components/TagList', () => ({ default: () => <p>tag list</p> }));
vi.mock('@/features/editor/components/TagGroupSettingsSidebar', () => ({
  default: () => <label>Name<input defaultValue="Topics" /></label>,
}));

import TagGroupManagementPage from '../TagGroupManagementPage';

const site = {
  siteId: 's1',
  manifest: {
    siteId: 's1',
    title: 'T',
    tagGroups: [{ id: 'topics', name: 'Topics', description: 'What posts are about', applicableCollections: [] }],
  },
};

function renderPage(path = '/sites/s1/taggroups/topics') {
  storeState.getSiteById = () => site;
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes><Route path="/sites/:siteId/taggroups/:tagGroupId" element={<TagGroupManagementPage />} /></Routes>
    </MemoryRouter>,
  );
}

describe('TagGroupManagementPage', () => {
  test('has the same column and heading as Pages, Menus and Collections', () => {
    renderPage();
    const heading = screen.getByRole('heading', { level: 1, name: 'Topics' });
    expect(heading).toHaveClass('text-3xl', 'font-bold');
    expect(heading.closest('.max-w-\\[1000px\\]')).toHaveClass('mx-auto', 'p-6', 'md:p-10');
  });

  test('has a Tags breadcrumb above the title linking to the list', () => {
    renderPage();
    const crumb = screen.getByRole('link', { name: 'Tags' });
    expect(crumb).toHaveAttribute('href', '/sites/s1/taggroups');
    const heading = screen.getByRole('heading', { level: 1, name: 'Topics' });
    expect(crumb.compareDocumentPosition(heading) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  test('shows the description and the tag list', () => {
    renderPage();
    expect(screen.getByText('What posts are about')).toBeInTheDocument();
    expect(screen.getByText('tag list')).toBeInTheDocument();
  });

  test('settings are in a drawer that starts closed, opened by a Settings button', async () => {
    renderPage();
    expect(screen.getByLabelText('Name')).not.toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'Settings' }));
    expect(screen.getByRole('complementary', { name: 'Tag group settings' })).toBeVisible();
    expect(screen.getByLabelText('Name')).toBeVisible();
  });

  test('an unknown tag group says so and its All tag groups button goes to the list', async () => {
    renderPage('/sites/s1/taggroups/nope');
    expect(screen.getByText('Tag group not found')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /All tag groups/ }));
    expect(navigate).toHaveBeenCalledWith('/sites/s1/taggroups');
  });
});
