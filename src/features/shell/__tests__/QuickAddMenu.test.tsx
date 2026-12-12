import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';

const { storeState } = vi.hoisted(() => ({ storeState: {} as Record<string, unknown> }));

vi.mock('@/core/state/useAppStore', () => ({
  useAppStore: (selector: (state: Record<string, unknown>) => unknown) => selector(storeState),
}));
vi.mock('@/features/editor/components/NewPageDialog', () => ({
  default: ({ open }: { open?: boolean }) => (open ? <div>New page dialog</div> : null),
}));
vi.mock('@/features/editor/components/CreateCollectionDialog', () => ({
  default: ({ open }: { open: boolean }) => (open ? <div>New collection dialog</div> : null),
}));

import { QuickAddMenu } from '../QuickAddMenu';

function setCollections(collections: unknown[]) {
  storeState.getSiteById = () => ({ siteId: 's1', manifest: { collections } });
}

async function openMenu() {
  render(
    <MemoryRouter>
      <QuickAddMenu siteId="s1" />
    </MemoryRouter>,
  );
  await userEvent.click(screen.getByRole('button', { name: 'New' }));
}

describe('QuickAddMenu', () => {
  test('lists Page and Collection, and no item group without collections', async () => {
    setCollections([]);
    await openMenu();
    expect(screen.getByRole('menuitem', { name: 'Page' })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: 'Collection' })).toBeInTheDocument();
    expect(screen.queryByText('Collection item')).not.toBeInTheDocument();
  });

  test('each collection links to a new item in it', async () => {
    setCollections([
      { id: 'news', name: 'News', contentPath: 'content/news/', defaultItemLayout: 'post' },
      { id: 'events', name: 'Events', contentPath: 'content/events/', defaultItemLayout: 'post' },
    ]);
    await openMenu();
    expect(screen.getByText('Collection item')).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: 'News' })).toHaveAttribute('href', '/sites/s1/edit/content/news/_new');
    expect(screen.getByRole('menuitem', { name: 'Events' })).toHaveAttribute('href', '/sites/s1/edit/content/events/_new');
  });

  test('Page opens the new page dialog and Collection opens the collection dialog', async () => {
    setCollections([]);
    await openMenu();
    await userEvent.click(screen.getByRole('menuitem', { name: 'Page' }));
    expect(screen.getByText('New page dialog')).toBeInTheDocument();
  });

  test('Collection opens the collection dialog', async () => {
    setCollections([]);
    await openMenu();
    await userEvent.click(screen.getByRole('menuitem', { name: 'Collection' }));
    expect(screen.getByText('New collection dialog')).toBeInTheDocument();
  });
});
