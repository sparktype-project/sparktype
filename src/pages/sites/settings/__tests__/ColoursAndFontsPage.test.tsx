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
  default: ({ formData, onFormChange, formContext }: {
    formData: { accent: string };
    onFormChange: (data: unknown) => void;
    formContext?: { reportColourValidity?: (id: string, name: string, invalid: boolean) => void };
  }) => (
    <>
      <label>
        Accent
        <input value={formData.accent} onChange={(event) => onFormChange({ ...formData, accent: event.target.value })} />
      </label>
      <button type="button" onClick={() => formContext?.reportColourValidity?.('root_accent', 'Accent', true)}>Break colour</button>
      <button type="button" onClick={() => formContext?.reportColourValidity?.('root_accent', 'Accent', false)}>Fix colour</button>
    </>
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

  test('an unfinished colour turns the bar into a message and turns Save off', async () => {
    renderPage();
    await userEvent.type(await screen.findByLabelText('Accent'), '0');
    await userEvent.click(screen.getByRole('button', { name: 'Break colour' }));
    expect(screen.getByText('Enter a 6-digit colour for Accent, like #0d6efd.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save changes' })).toBeDisabled();

    await userEvent.click(screen.getByRole('button', { name: 'Fix colour' }));
    expect(screen.getByRole('button', { name: 'Save changes' })).toBeEnabled();
  });

  describe('contrast', () => {
    const themed = (config: Record<string, string>) => async () => {
      const themeService = await import('@/core/services/config/theme.service');
      vi.mocked(themeService.getMergedThemeDataForForm).mockResolvedValueOnce({
        schema: { type: 'object', properties: { accent: { type: 'string' }, '--color-text': { type: 'string' }, '--color-background': { type: 'string' }, '--color-headings': { type: 'string' } } },
        initialConfig: { accent: '#112233', ...config },
      });
    };

    test('warns when body text is hard to read on the page background', async () => {
      await themed({ '--color-background': '#ffffff', '--color-text': '#eeeeee' })();
      renderPage();
      expect(await screen.findByRole('status')).toHaveTextContent('Body text is hard to read on the page background. Aim for a contrast of 4.5:1 or more.');
    });

    test('warns about headings too', async () => {
      await themed({ '--color-background': '#ffffff', '--color-text': '#000000', '--color-headings': '#fafafa' })();
      renderPage();
      expect(await screen.findByRole('status')).toHaveTextContent('Headings are hard to read');
    });

    test('says nothing when the contrast is fine', async () => {
      await themed({ '--color-background': '#ffffff', '--color-text': '#111111', '--color-headings': '#000000' })();
      renderPage();
      await screen.findByLabelText('Accent');
      expect(screen.queryByRole('status')).not.toBeInTheDocument();
    });

    test('is not a reason to stop saving', async () => {
      await themed({ '--color-background': '#ffffff', '--color-text': '#eeeeee' })();
      renderPage();
      await userEvent.type(await screen.findByLabelText('Accent'), '0');
      expect(screen.getByRole('button', { name: 'Save changes' })).toBeEnabled();
    });
  });
});
