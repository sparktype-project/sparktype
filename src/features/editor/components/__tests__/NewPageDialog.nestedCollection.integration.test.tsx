import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { useAppStore } from '@/core/state/useAppStore';
import { createSiteFixture } from '@/test/support/siteFixtures';
import { resetIndexedDbForTests } from '@/test/support/storage';
import { QuickAddMenu } from '@/features/shell/QuickAddMenu';

vi.mock('sonner', () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
    info: vi.fn(),
    warning: vi.fn(),
  },
}));

vi.mock('@/core/services/siteSecrets.service', () => ({
  loadSiteSecretsFromDb: vi.fn(async () => ({})),
  deleteSiteSecretsFromDb: vi.fn(async () => undefined),
}));

vi.mock('@/core/services/images/imageRegistry.service', () => ({
  updateImageReferences: vi.fn(async () => undefined),
  deleteImageRegistry: vi.fn(async () => undefined),
}));

vi.mock('@/core/services/images/imageReferenceFinder.service', () => ({
  findImagesInContentFile: vi.fn(() => []),
}));

vi.mock('@/core/services/assetStorage.service', () => ({
  deleteCustomAssetsForSite: vi.fn(async () => undefined),
}));

vi.mock('@/core/services/publishing/gitSync.service', () => ({
  gitSyncService: {
    clearSyncState: vi.fn(async () => undefined),
  },
}));

vi.mock('@/core/services/images/derivativeCache.service', () => ({
  clearSiteDerivativeCache: vi.fn(async () => undefined),
}));

vi.mock('@/core/services/config/configHelpers.service', () => ({
  getAvailableLayouts: vi.fn(async () => [
    { id: 'post', name: 'Post', layoutType: 'item', files: [] },
  ]),
}));

describe('New collection inside the New page dialog', () => {
  beforeEach(async () => {
    await resetIndexedDbForTests();
    localStorage.clear();
    useAppStore.setState({ sites: [] } as never);
    const site = createSiteFixture('basicSite', { siteId: 's1' });
    site.manifest.structure = [];
    site.contentFiles = [];
    await useAppStore.getState().addSite(site);
  });

  afterEach(() => {
    useAppStore.setState({ sites: [] } as never);
  });

  test('closes the New page dialog and creates the collection page once', async () => {
    render(
      <MemoryRouter>
        <QuickAddMenu siteId="s1" />
      </MemoryRouter>,
    );

    await userEvent.click(screen.getByRole('button', { name: 'New' }));
    await userEvent.click(screen.getByRole('menuitem', { name: 'Page' }));
    expect(screen.getByText('Create a new page')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('radio', { name: 'Collection page' }));
    await userEvent.click(screen.getByRole('button', { name: 'New collection' }));
    expect(screen.getByText('Create New Collection')).toBeInTheDocument();

    await userEvent.type(screen.getByLabelText('Collection Name'), 'News');
    await userEvent.click(screen.getByRole('combobox', { name: 'Default Item Layout' }));
    await userEvent.click(await screen.findByRole('option', { name: 'Post' }));
    const createCollection = screen.getByRole('button', { name: 'Create Collection' });
    await waitFor(() => expect(createCollection).toBeEnabled());
    await userEvent.click(createCollection);

    await waitFor(() => expect(screen.queryByText('Create a new page')).not.toBeInTheDocument());
    expect(screen.queryByText('Create New Collection')).not.toBeInTheDocument();

    const site = useAppStore.getState().getSiteById('s1')!;
    expect(site.contentFiles?.filter((file) => file.path === 'content/news.md')).toHaveLength(1);
    expect(
      site.manifest.structure.filter((node) => node.path === 'content/news.md'),
    ).toHaveLength(1);
  });
});
