import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';

const { storeState, createTagGroup, navigate } = vi.hoisted(() => ({
  storeState: {} as Record<string, unknown>,
  createTagGroup: vi.fn(),
  navigate: vi.fn(),
}));

vi.mock('@/core/state/useAppStore', () => {
  const useAppStore = (selector: (state: Record<string, unknown>) => unknown) => selector(storeState);
  Object.assign(useAppStore, { getState: () => storeState });
  return { useAppStore };
});

vi.mock('react-router-dom', async () => {
  const actual = await vi.importActual<typeof import('react-router-dom')>('react-router-dom');
  return { ...actual, useNavigate: () => navigate };
});

import CreateTagGroupDialog from '../CreateTagGroupDialog';

const siteWithCollections = {
  siteId: 's1',
  manifest: {
    siteId: 's1',
    title: 'T',
    collections: [
      { id: 'news', name: 'News', contentPath: 'content/news', defaultItemLayout: 'post' },
      { id: 'events', name: 'Events', contentPath: 'content/events', defaultItemLayout: 'post' },
    ],
  },
};

function renderDialog(onOpenChange = vi.fn()) {
  return render(
    <MemoryRouter>
      <CreateTagGroupDialog siteId="s1" open onOpenChange={onOpenChange} />
    </MemoryRouter>,
  );
}

beforeEach(() => {
  navigate.mockClear();
  createTagGroup.mockReset();
  createTagGroup.mockResolvedValue({
    id: 'topics',
    name: 'Topics',
    applicableCollections: ['news'],
  });
  storeState.getSiteById = () => siteWithCollections;
  storeState.createTagGroup = createTagGroup;
});

describe('CreateTagGroupDialog', () => {
  test('has Name, Description (Optional) and a Used by checklist of collections', async () => {
    renderDialog();
    expect(screen.getByLabelText('Name')).toBeInTheDocument();
    expect(screen.getByLabelText('Description')).toBeInTheDocument();
    expect(screen.getByText('Optional')).toBeInTheDocument();
    expect(screen.getByText('Used by')).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: 'News' })).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: 'Events' })).toBeInTheDocument();
  });

  test('creates the group with its chosen collections and opens the new group', async () => {
    const onOpenChange = vi.fn();
    renderDialog(onOpenChange);
    await userEvent.type(screen.getByLabelText('Name'), 'Topics');
    await userEvent.type(screen.getByLabelText('Description'), 'What posts are about');
    await userEvent.click(screen.getByRole('checkbox', { name: 'News' }));
    await userEvent.click(screen.getByRole('button', { name: 'Create tag group' }));

    await waitFor(() => expect(createTagGroup).toHaveBeenCalled());
    expect(createTagGroup).toHaveBeenCalledWith('s1', {
      name: 'Topics',
      description: 'What posts are about',
      applicableCollections: ['news'],
      settings: {},
    });
    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(navigate).toHaveBeenCalledWith('/sites/s1/taggroups/topics');
  });

  test('with no collections it explains and links to Collections, and can still create a group', async () => {
    storeState.getSiteById = () => ({
      siteId: 's1',
      manifest: { ...siteWithCollections.manifest, collections: [] },
    });
    createTagGroup.mockResolvedValue({ id: 'topics', name: 'Topics', applicableCollections: [] });
    renderDialog();

    expect(
      screen.getByText(
        'You have no collections yet. Make one first, then choose it here. You can also add it to this group later.',
      ),
    ).toBeInTheDocument();
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Go to Collections' })).toHaveAttribute(
      'href',
      '/sites/s1/collections',
    );

    await userEvent.type(screen.getByLabelText('Name'), 'Topics');
    await userEvent.click(screen.getByRole('button', { name: 'Create tag group' }));
    await waitFor(() =>
      expect(createTagGroup).toHaveBeenCalledWith('s1', {
        name: 'Topics',
        description: undefined,
        applicableCollections: [],
        settings: {},
      }),
    );
    expect(navigate).toHaveBeenCalledWith('/sites/s1/taggroups/topics');
  });
});
