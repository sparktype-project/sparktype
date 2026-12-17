import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import type { LocalSiteData } from '@/core/types';

const { storeState } = vi.hoisted(() => ({ storeState: {} as Record<string, unknown> }));

vi.mock('@/core/state/useAppStore', () => ({
  useAppStore: (selector: (state: Record<string, unknown>) => unknown) => selector(storeState),
}));
vi.mock('@/features/editor/components/CreateTagGroupDialog', () => ({
  default: ({ open }: { open: boolean }) => (open ? <div>New tag group dialog</div> : null),
}));

import TagGroupsListPage from '../TagGroupsListPage';

function renderPage(site: unknown) {
  storeState.getSiteById = () => site;
  return render(
    <MemoryRouter initialEntries={['/sites/s1/taggroups']}>
      <Routes>
        <Route path="/sites/:siteId/taggroups" element={<TagGroupsListPage />} />
      </Routes>
    </MemoryRouter>,
  );
}

const site = {
  siteId: 's1',
  manifest: {
    siteId: 's1',
    title: 'T',
    collections: [
      { id: 'news', name: 'News', contentPath: 'content/news', defaultItemLayout: 'post' },
      { id: 'events', name: 'Events', contentPath: 'content/events', defaultItemLayout: 'post' },
    ],
    tagGroups: [
      { id: 'topics', name: 'Topics', applicableCollections: ['news', 'events'] },
      { id: 'unused', name: 'Unused', applicableCollections: [] },
    ],
    tags: [
      { id: 't1', name: 'Process', groupId: 'topics' },
      { id: 't2', name: 'Tools', groupId: 'topics' },
    ],
  },
} as unknown as LocalSiteData;

describe('TagGroupsListPage', () => {
  test('lists tag groups with Name link, Tags count and Used by collection names', () => {
    renderPage(site);

    expect(screen.getByRole('heading', { name: 'Tags' })).toBeInTheDocument();
    for (const name of ['Name', 'Tags', 'Used by']) {
      expect(screen.getByRole('columnheader', { name })).toBeInTheDocument();
    }
    const topicsRow = screen.getByRole('link', { name: 'Topics' }).closest('tr')!;
    expect(within(topicsRow).getByRole('link', { name: 'Topics' })).toHaveAttribute(
      'href',
      '/sites/s1/taggroups/topics',
    );
    expect(within(topicsRow).getByText('2')).toBeInTheDocument();
    expect(within(topicsRow).getByText('News, Events')).toBeInTheDocument();

    const unusedRow = screen.getByRole('link', { name: 'Unused' }).closest('tr')!;
    expect(within(unusedRow).getByText('0')).toBeInTheDocument();
    expect(within(unusedRow).getByText('No collections')).toBeInTheDocument();
  });

  test('New tag group opens the dialog', async () => {
    renderPage(site);
    await userEvent.click(screen.getByRole('button', { name: 'New tag group' }));
    expect(screen.getByText('New tag group dialog')).toBeInTheDocument();
  });

  test('with no tag groups it says so and offers to make one', async () => {
    renderPage({ siteId: 's1', manifest: { siteId: 's1', title: 'T', collections: [] } });
    expect(screen.getByText('No tag groups yet')).toBeInTheDocument();
    expect(
      screen.getByText('Make a tag group to tag the items in a collection.'),
    ).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Make a tag group' }));
    expect(screen.getByText('New tag group dialog')).toBeInTheDocument();
  });
});
