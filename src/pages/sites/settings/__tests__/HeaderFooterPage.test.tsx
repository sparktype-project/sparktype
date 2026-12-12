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
  getMergedThemeDataFieldsForForm: vi.fn(async (_theme: string, saved: Record<string, unknown>) => ({
    schema: { type: 'object', properties: { footer: { type: 'string' } } },
    initialData: { footer: 'Default footer', ...saved },
  })),
}));
vi.mock('@/core/components/SchemaDrivenForm', () => ({
  default: ({ formData, onFormChange }: { formData: { footer: string }; onFormChange: (data: unknown) => void }) => (
    <label>
      Footer
      <input value={formData.footer} onChange={(event) => onFormChange({ ...formData, footer: event.target.value })} />
    </label>
  ),
}));

import HeaderFooterPage from '../HeaderFooterPage';

const site = {
  siteId: 's1',
  manifest: { siteId: 's1', title: 'T', theme: { name: 'sparksite', config: {}, themeData: { footer: 'Mine' } } },
};

function renderPage() {
  storeState.getSiteById = () => site;
  storeState.updateManifest = updateManifest;
  return render(
    <MemoryRouter initialEntries={['/sites/s1/settings/header-footer']}>
      <Routes><Route path="/sites/:siteId/settings/header-footer" element={<HeaderFooterPage />} /></Routes>
    </MemoryRouter>,
  );
}

beforeEach(() => { updateManifest.mockReset(); toast.success.mockReset(); toast.error.mockReset(); });

describe('HeaderFooterPage', () => {
  test('has no save control until something changes', async () => {
    renderPage();
    await screen.findByLabelText('Footer');
    expect(screen.queryByText('You have unsaved changes')).not.toBeInTheDocument();
  });

  test('Save changes stores the header and footer content with the theme settings kept', async () => {
    updateManifest.mockResolvedValue(undefined);
    renderPage();
    const field = await screen.findByLabelText('Footer');
    await userEvent.clear(field);
    await userEvent.type(field, 'Hello');
    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));

    expect(updateManifest).toHaveBeenCalledWith('s1', expect.objectContaining({
      theme: expect.objectContaining({ name: 'sparksite', themeData: { footer: 'Hello' } }),
    }));
    await vi.waitFor(() => expect(screen.queryByText('You have unsaved changes')).not.toBeInTheDocument());
  });

  test('content is cleaned of scripts before it is saved', async () => {
    updateManifest.mockResolvedValue(undefined);
    renderPage();
    const field = await screen.findByLabelText('Footer');
    await userEvent.clear(field);
    await userEvent.type(field, 'ok<script>alert(1)</script>');
    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));

    const saved = updateManifest.mock.calls[0][1].theme.themeData.footer as string;
    expect(saved).not.toContain('<script');
  });

  test('a failed save is reported by the bar and the edit is kept', async () => {
    updateManifest.mockRejectedValue(new Error('storage full'));
    renderPage();
    await userEvent.type(await screen.findByLabelText('Footer'), '!');
    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));

    expect(await screen.findByRole('alert')).toHaveTextContent("Couldn't save your changes");
    expect(screen.getByLabelText('Footer')).toHaveValue('Mine!');
  });

  test('Discard puts the stored content back', async () => {
    renderPage();
    await userEvent.type(await screen.findByLabelText('Footer'), '!');
    await userEvent.click(screen.getByRole('button', { name: 'Discard' }));
    await vi.waitFor(() => expect(screen.getByLabelText('Footer')).toHaveValue('Mine'));
  });

  test('a theme with no header or footer options says so', async () => {
    const themeService = await import('@/core/services/config/theme.service');
    vi.mocked(themeService.getMergedThemeDataFieldsForForm).mockResolvedValueOnce({ schema: null, initialData: {} });
    renderPage();
    expect(await screen.findByText('This theme has no header or footer options.')).toBeInTheDocument();
  });
});
