import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { toast } from 'sonner';

const { storeState, navigate, updateManifest, createCollectionPage } = vi.hoisted(() => ({
  storeState: {} as Record<string, unknown>,
  navigate: vi.fn(),
  updateManifest: vi.fn(),
  createCollectionPage: vi.fn(),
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

vi.mock('sonner', () => ({
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() },
}));

vi.mock('@/core/services/config/configHelpers.service', () => ({
  getAvailableLayouts: vi.fn(async () => [
    { id: 'post', name: 'Post', layoutType: 'item', files: [] },
  ]),
}));

import CreateCollectionDialog from '../CreateCollectionDialog';

function renderDialog(onOpenChange = vi.fn()) {
  return render(
    <MemoryRouter>
      <CreateCollectionDialog siteId="s1" open onOpenChange={onOpenChange} />
    </MemoryRouter>,
  );
}

async function fillAndSubmit(name = 'News') {
  await userEvent.type(screen.getByLabelText('Collection Name'), name);
  const button = screen.getByRole('button', { name: 'Create Collection' });
  await waitFor(() => expect(button).toBeEnabled());
  await userEvent.click(button);
}

beforeEach(() => {
  navigate.mockClear();
  updateManifest.mockReset();
  updateManifest.mockResolvedValue(undefined);
  createCollectionPage.mockReset();
  createCollectionPage.mockResolvedValue({ ok: true, path: 'content/news.md', slug: 'news' });
  vi.mocked(toast.success).mockClear();
  vi.mocked(toast.error).mockClear();
  storeState.getSiteById = () => ({
    siteId: 's1',
    manifest: {
      siteId: 's1',
      generatorVersion: '1.0.0',
      title: 'T',
      description: '',
      theme: { name: 'starter', config: {} },
      structure: [],
      collections: [],
    },
    contentFiles: [],
  });
  storeState.updateManifest = updateManifest;
  storeState.createCollectionPage = createCollectionPage;
});

describe('CreateCollectionDialog', () => {
  test('offers "Add a page for this collection", checked by default', async () => {
    renderDialog();
    const checkbox = await screen.findByRole('checkbox', { name: 'Add a page for this collection' });
    expect(checkbox).toHaveAttribute('aria-checked', 'true');
  });

  test('creates the collection, then its page, and goes to the collection screen', async () => {
    const onOpenChange = vi.fn();
    renderDialog(onOpenChange);
    await fillAndSubmit('News');

    await waitFor(() => expect(createCollectionPage).toHaveBeenCalled());
    expect(createCollectionPage).toHaveBeenCalledWith('s1', { collectionId: 'news' });
    expect(updateManifest).toHaveBeenCalled();
    expect(updateManifest.mock.invocationCallOrder[0]).toBeLessThan(
      createCollectionPage.mock.invocationCallOrder[0],
    );
    const manifest = updateManifest.mock.calls[0][1];
    expect(manifest.collections).toEqual([
      expect.objectContaining({ id: 'news', name: 'News' }),
    ]);
    expect(toast.success).toHaveBeenCalledTimes(1);
    expect(toast.success).toHaveBeenCalledWith('Collection "News" created successfully!');
    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(navigate).toHaveBeenCalledWith('/sites/s1/collections/news');
  });

  test('with the box unchecked it creates no page', async () => {
    renderDialog();
    const checkbox = await screen.findByRole('checkbox', { name: 'Add a page for this collection' });
    await userEvent.click(checkbox);
    expect(checkbox).toHaveAttribute('aria-checked', 'false');

    await fillAndSubmit('News');
    await waitFor(() => expect(updateManifest).toHaveBeenCalled());
    expect(createCollectionPage).not.toHaveBeenCalled();
    expect(navigate).toHaveBeenCalledWith('/sites/s1/collections/news');
  });

  test('when the address is taken the collection stays, the dialog says so and opens the collection', async () => {
    createCollectionPage.mockResolvedValue({ ok: false, reason: 'address-taken' });
    const onOpenChange = vi.fn();
    renderDialog(onOpenChange);
    await fillAndSubmit('News');

    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(
        'Collection created. A page at /news already exists, so it has no page yet.',
      ),
    );
    expect(updateManifest).toHaveBeenCalled();
    expect(updateManifest.mock.calls[0][1].collections).toHaveLength(1);
    expect(toast.success).not.toHaveBeenCalled();
    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(navigate).toHaveBeenCalledWith('/sites/s1/collections/news');
  });

  test('when the page cannot be made the collection stays and the toast says so', async () => {
    createCollectionPage.mockResolvedValue({ ok: false, reason: 'save-failed' });
    renderDialog();
    await fillAndSubmit('News');

    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith("Collection created, but its page couldn't be made."),
    );
    expect(toast.success).not.toHaveBeenCalled();
    expect(updateManifest).toHaveBeenCalled();
    expect(navigate).toHaveBeenCalledWith('/sites/s1/collections/news');
  });
});
