import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import type { Mock } from 'vitest';
import type { LocalSiteData } from '@/core/types';

const { storeState } = vi.hoisted(() => ({ storeState: {} as Record<string, unknown> }));

vi.mock('@/core/state/useAppStore', () => ({
  useAppStore: (selector: (state: Record<string, unknown>) => unknown) => selector(storeState),
}));
vi.mock('@/core/services/config/configHelpers.service', () => ({
  getAvailableLayouts: vi.fn(async () => []),
}));

import CollectionSettingsSidebar from '../CollectionSettingsSidebar';

function site(itemCount: number): LocalSiteData {
  return {
    siteId: 's1',
    manifest: {
      siteId: 's1',
      collections: [{ id: 'news', name: 'News', contentPath: 'content/news/', defaultItemLayout: 'post' }],
    },
    contentFiles: Array.from({ length: itemCount }, (_, i) => ({
      slug: `n${i}`, path: `content/news/n${i}.md`, content: '', frontmatter: { title: `n${i}`, layout: 'post' },
    })),
  } as unknown as LocalSiteData;
}

async function openDelete(itemCount: number) {
  storeState.getSiteById = () => site(itemCount);
  storeState.updateManifest = vi.fn();
  storeState.deleteContentFileAndState = vi.fn();
  render(
    <MemoryRouter>
      <CollectionSettingsSidebar siteId="s1" collectionId="news" />
    </MemoryRouter>,
  );
  await userEvent.click(screen.getByRole('button', { name: 'Delete collection' }));
}

describe('CollectionSettingsSidebar', () => {
  test('shows the collection address', () => {
    storeState.getSiteById = () => site(2);
    render(
      <MemoryRouter>
        <CollectionSettingsSidebar siteId="s1" collectionId="news" />
      </MemoryRouter>,
    );
    expect(screen.getByText('/news')).toBeInTheDocument();
  });

  test.each([
    [0, "It has no items. This can't be undone."],
    [1, "Keep its item as a page, or delete it too. This can't be undone."],
    [3, "Keep its 3 items as pages, or delete them too. This can't be undone."],
  ])('the delete confirmation for %i items says what happens to them', async (count, text) => {
    await openDelete(count);
    expect(screen.getByText('Delete News?')).toBeInTheDocument();
    expect(screen.getByText(text)).toBeInTheDocument();
  });
});

describe('deleting a collection', () => {
  test('with no items there is one delete button', async () => {
    await openDelete(0);
    expect(screen.getByRole('button', { name: 'Delete collection' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /keep items/ })).not.toBeInTheDocument();
  });

  test('keeping items removes only the collection', async () => {
    await openDelete(2);
    await userEvent.click(screen.getByRole('button', { name: 'Delete collection, keep items' }));
    expect(storeState.deleteContentFileAndState).not.toHaveBeenCalled();
    expect(storeState.updateManifest).toHaveBeenCalledTimes(1);
    expect((storeState.updateManifest as Mock).mock.calls[0][1].collections).toEqual([]);
  });

  test('deleting the items removes each one, then the collection', async () => {
    await openDelete(2);
    await userEvent.click(screen.getByRole('button', { name: 'Delete collection and 2 items' }));
    expect(storeState.deleteContentFileAndState).toHaveBeenCalledWith('s1', 'content/news/n0.md');
    expect(storeState.deleteContentFileAndState).toHaveBeenCalledWith('s1', 'content/news/n1.md');
    expect(storeState.updateManifest).toHaveBeenCalledTimes(1);
  });
});
