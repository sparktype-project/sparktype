import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';

const { storeState, updateManifest, toast } = vi.hoisted(() => ({
  storeState: {} as Record<string, unknown>,
  updateManifest: vi.fn(),
  toast: { success: vi.fn(), error: vi.fn() },
}));

vi.mock('@/core/state/useAppStore', () => ({
  useAppStore: (selector: (state: Record<string, unknown>) => unknown) => selector(storeState),
}));
vi.mock('sonner', () => ({ toast }));
vi.mock('@/core/services/config/theme.service', () => ({
  getMergedThemeDataFieldsForForm: vi.fn(async () => ({ schema: undefined, initialData: {} })),
}));
vi.mock('@/features/site-settings/components/StoragePersistenceStatus', () => ({ default: () => null }));
vi.mock('@/features/site-settings/components/SiteSettingsForm', () => ({
  default: ({ formData, onFormChange }: { formData: { title: string }; onFormChange: (data: unknown) => void }) => (
    <label>
      Site title
      <input value={formData.title} onChange={(event) => onFormChange({ ...formData, title: event.target.value })} />
    </label>
  ),
}));

import { getMergedThemeDataFieldsForForm } from '@/core/services/config/theme.service';
import SiteDetailsPage from '../SiteDetailsPage';

const site = {
  siteId: 's1',
  manifest: { siteId: 's1', title: 'Studio notes', description: 'About', theme: { name: 'sparksite', config: {} } },
};

function renderPage() {
  storeState.getSiteById = () => site;
  storeState.updateManifest = updateManifest;
  return render(
    <MemoryRouter initialEntries={['/sites/s1/settings']}>
      <Routes><Route path="/sites/:siteId/settings" element={<SiteDetailsPage />} /></Routes>
    </MemoryRouter>,
  );
}

beforeEach(() => { updateManifest.mockReset(); toast.success.mockReset(); toast.error.mockReset(); });

describe('SiteDetailsPage saving', () => {
  test('has no save control until something changes, and no separate Save button at all', async () => {
    renderPage();
    await screen.findByLabelText('Site title');
    expect(screen.queryByText('You have unsaved changes')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /save/i })).not.toBeInTheDocument();
  });

  test('a change brings up the bar; Save changes stores it, trimmed, and the bar goes', async () => {
    updateManifest.mockResolvedValue(undefined);
    renderPage();
    const title = await screen.findByLabelText('Site title');
    await userEvent.clear(title);
    await userEvent.type(title, '  Field notes  ');
    expect(screen.getByRole('status')).toHaveTextContent('You have unsaved changes');

    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(updateManifest).toHaveBeenCalledWith('s1', expect.objectContaining({ title: 'Field notes' }));
    await vi.waitFor(() => expect(screen.queryByText('You have unsaved changes')).not.toBeInTheDocument());
  });

  test('a failed save is reported by the bar, once, and the edit is kept', async () => {
    updateManifest.mockRejectedValue(new Error('storage full'));
    renderPage();
    const title = await screen.findByLabelText('Site title');
    await userEvent.clear(title);
    await userEvent.type(title, 'Field notes');
    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));

    expect(await screen.findByRole('alert')).toHaveTextContent("Couldn't save your changes");
    expect(toast.error).not.toHaveBeenCalled();
    expect(screen.getByLabelText('Site title')).toHaveValue('Field notes');
  });

  test('Discard puts the stored title back and the bar goes', async () => {
    renderPage();
    const title = await screen.findByLabelText('Site title');
    await userEvent.type(title, ' and more');
    await userEvent.click(screen.getByRole('button', { name: 'Discard' }));
    expect(screen.getByLabelText('Site title')).toHaveValue('Studio notes');
    expect(screen.queryByText('You have unsaved changes')).not.toBeInTheDocument();
  });

  test('theme content now lives on Header and footer, so this page does not load it', async () => {
    renderPage();
    await screen.findByLabelText('Site title');
    expect(getMergedThemeDataFieldsForForm).not.toHaveBeenCalled();
  });
});
