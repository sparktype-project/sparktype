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
  getMergedThemeDataForForm: vi.fn(async (_theme: string, saved: Record<string, unknown>) => ({
    schema: { type: 'object', properties: { accent: { type: 'string' } } },
    initialConfig: { accent: '#0d6efd', ...saved },
  })),
}));
vi.mock('@/core/components/SchemaDrivenForm', () => ({
  default: ({ formData, onFormChange }: { formData: { accent: string }; onFormChange: (data: unknown) => void }) => (
    <label>
      Accent
      <input value={formData.accent} onChange={(event) => onFormChange({ ...formData, accent: event.target.value })} />
    </label>
  ),
}));

import ColoursAndFontsPage from '../ColoursAndFontsPage';

const site = {
  siteId: 's1',
  manifest: { siteId: 's1', title: 'T', theme: { name: 'sparksite', config: { accent: '#112233' } } },
};

function renderPage() {
  storeState.getSiteById = () => site;
  storeState.updateManifest = updateManifest;
  return render(
    <MemoryRouter initialEntries={['/sites/s1/settings/colours']}>
      <Routes><Route path="/sites/:siteId/settings/colours" element={<ColoursAndFontsPage />} /></Routes>
    </MemoryRouter>,
  );
}

beforeEach(() => { updateManifest.mockReset(); toast.success.mockReset(); toast.error.mockReset(); });

describe('ColoursAndFontsPage saving', () => {
  test('has no save control until something changes, and no separate Save button', async () => {
    renderPage();
    await screen.findByLabelText('Accent');
    expect(screen.queryByText('You have unsaved changes')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /save/i })).not.toBeInTheDocument();
  });

  test('a change brings up the bar; Save changes stores the colours and fonts, then the bar goes', async () => {
    updateManifest.mockResolvedValue(undefined);
    renderPage();
    const field = await screen.findByLabelText('Accent');
    await userEvent.clear(field);
    await userEvent.type(field, '#ff0000');

    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(updateManifest).toHaveBeenCalledWith('s1', expect.objectContaining({
      theme: expect.objectContaining({ name: 'sparksite', config: { accent: '#ff0000' } }),
    }));
    await vi.waitFor(() => expect(screen.queryByText('You have unsaved changes')).not.toBeInTheDocument());
  });

  test('a failed save is reported by the bar, once, and the edit is kept', async () => {
    updateManifest.mockRejectedValue(new Error('storage full'));
    renderPage();
    const field = await screen.findByLabelText('Accent');
    await userEvent.type(field, '0');
    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));

    expect(await screen.findByRole('alert')).toHaveTextContent("Couldn't save your changes");
    expect(toast.error).not.toHaveBeenCalled();
    expect(screen.getByLabelText('Accent')).toHaveValue('#1122330');
  });

  test('Discard puts the stored settings back', async () => {
    renderPage();
    const field = await screen.findByLabelText('Accent');
    await userEvent.type(field, '0');
    await userEvent.click(screen.getByRole('button', { name: 'Discard' }));
    await vi.waitFor(() => expect(screen.getByLabelText('Accent')).toHaveValue('#112233'));
    expect(screen.queryByText('You have unsaved changes')).not.toBeInTheDocument();
  });

  test('a theme with no colour or font options says so and offers no bar', async () => {
    const themeService = await import('@/core/services/config/theme.service');
    vi.mocked(themeService.getMergedThemeDataForForm).mockResolvedValueOnce({ schema: null, initialConfig: {} });
    renderPage();
    expect(await screen.findByText('This theme has no colour or font options.')).toBeInTheDocument();
    expect(screen.queryByText('You have unsaved changes')).not.toBeInTheDocument();
  });
});
