import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';

const { storeState, updateManifest, updateSiteSecrets, toast } = vi.hoisted(() => ({
  storeState: {} as Record<string, unknown>,
  updateManifest: vi.fn(),
  updateSiteSecrets: vi.fn(),
  toast: { success: vi.fn(), error: vi.fn() },
}));

vi.mock('@/core/state/useAppStore', () => ({
  useAppStore: (selector: (state: Record<string, unknown>) => unknown) => selector(storeState),
}));
vi.mock('sonner', () => ({ toast }));

const service = {
  id: 'cloudinary',
  name: 'Cloudinary',
  capabilities: {},
  configFields: { public: [{ key: 'cloudName', label: 'Cloud name' }], secret: [] },
};
vi.mock('@/core/services/images/images.service', () => ({
  getRegisteredImageServices: () => [service],
  getImageServiceById: () => service,
  getConfiguredImageServiceId: () => 'cloudinary',
}));

import MediaPage from '../MediaPage';

const site = {
  siteId: 's1',
  manifest: { siteId: 's1', title: 'T', settings: { imageProviders: { cloudinary: { cloudName: 'studio' } } } },
  secrets: {},
};

function renderPage() {
  storeState.getSiteById = () => site;
  storeState.updateManifest = updateManifest;
  storeState.updateSiteSecrets = updateSiteSecrets;
  return render(
    <MemoryRouter initialEntries={['/sites/s1/settings/images']}>
      <Routes><Route path="/sites/:siteId/settings/images" element={<MediaPage />} /></Routes>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  [updateManifest, updateSiteSecrets, toast.success, toast.error].forEach((mock) => mock.mockReset());
});

describe('MediaPage saving', () => {
  test('has no save control until something changes, and no separate Save button', async () => {
    renderPage();
    await screen.findByLabelText('Cloud name');
    expect(screen.queryByText('You have unsaved changes')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /save/i })).not.toBeInTheDocument();
  });

  test('a change brings up the bar; Save changes stores the manifest and the secrets, then the bar goes', async () => {
    updateManifest.mockResolvedValue(undefined);
    updateSiteSecrets.mockResolvedValue(undefined);
    renderPage();
    const field = await screen.findByLabelText('Cloud name');
    await userEvent.clear(field);
    await userEvent.type(field, 'field-notes');

    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(updateManifest).toHaveBeenCalledWith('s1', expect.objectContaining({
      settings: expect.objectContaining({ imageProviders: { cloudinary: { cloudName: 'field-notes' } } }),
    }));
    expect(updateSiteSecrets).toHaveBeenCalled();
    await vi.waitFor(() => expect(screen.queryByText('You have unsaved changes')).not.toBeInTheDocument());
  });

  test('a failed save is reported by the bar and the edit is kept', async () => {
    updateManifest.mockRejectedValue(new Error('storage full'));
    renderPage();
    const field = await screen.findByLabelText('Cloud name');
    await userEvent.type(field, '-2');
    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));

    expect(await screen.findByRole('alert')).toHaveTextContent("Couldn't save your changes");
    expect(screen.getByLabelText('Cloud name')).toHaveValue('studio-2');
  });

  test('Discard puts the stored value back', async () => {
    renderPage();
    const field = await screen.findByLabelText('Cloud name');
    await userEvent.type(field, '-2');
    await userEvent.click(screen.getByRole('button', { name: 'Discard' }));
    expect(screen.getByLabelText('Cloud name')).toHaveValue('studio');
    expect(screen.queryByText('You have unsaved changes')).not.toBeInTheDocument();
  });
});
