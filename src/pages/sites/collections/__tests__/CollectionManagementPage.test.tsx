import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';

const { storeState } = vi.hoisted(() => ({ storeState: {} as Record<string, unknown> }));

vi.mock('@/core/state/useAppStore', () => ({
  useAppStore: (selector: (state: Record<string, unknown>) => unknown) => selector(storeState),
}));
vi.mock('@/features/editor/contexts/EditorProvider', () => ({ EditorProvider: ({ children }: { children: React.ReactNode }) => <>{children}</> }));
vi.mock('@/features/editor/components/ErrorBoundary', () => ({ CollectionErrorBoundary: ({ children }: { children: React.ReactNode }) => <>{children}</> }));
vi.mock('@/features/editor/components/CollectionItemList', () => ({ default: () => <p>item list</p> }));
vi.mock('@/features/editor/components/CollectionSettingsSidebar', () => ({
  default: () => <label>Name<input defaultValue="News" /></label>,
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

function renderPage(path = '/sites/s1/collections/news') {
  storeState.getSiteById = () => site;
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes><Route path="/sites/:siteId/collections/:collectionId" element={<CollectionManagementPage />} /></Routes>
    </MemoryRouter>,
  );
}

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
});
