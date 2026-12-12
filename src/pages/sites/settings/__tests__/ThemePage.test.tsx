import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';

const { storeState, updateManifest, toast, themes, services } = vi.hoisted(() => ({
  storeState: {} as Record<string, unknown>,
  updateManifest: vi.fn(),
  toast: { success: vi.fn(), error: vi.fn() },
  themes: [
    { id: 'sparksite', name: 'Sparksite', path: 'sparksite' },
    { id: 'sparkdocs', name: 'Sparkdocs', path: 'sparkdocs' },
  ],
  services: { hasColours: true, hasHeader: true },
}));

vi.mock('@/core/state/useAppStore', () => ({
  useAppStore: (selector: (state: Record<string, unknown>) => unknown) => selector(storeState),
}));
vi.mock('sonner', () => ({ toast }));
vi.mock('@/core/services/config/configHelpers.service', () => ({ getAvailableThemes: () => themes }));
vi.mock('@/core/services/config/theme.service', () => ({
  getMergedThemeDataForForm: vi.fn(async (theme: string, saved: Record<string, unknown>) => ({
    schema: services.hasColours ? { type: 'object', properties: { accent: { type: 'string' } } } : null,
    initialConfig: { accent: theme === 'sparkdocs' ? '#000' : '#fff', ...saved },
  })),
  getMergedThemeDataFieldsForForm: vi.fn(async (_theme: string, saved: Record<string, unknown>) => ({
    schema: services.hasHeader ? { type: 'object', properties: { footer: { type: 'string' } } } : null,
    initialData: { footer: '', ...saved },
  })),
}));
vi.mock('@/core/services/themeImport.service', () => ({
  importThemeFromZip: vi.fn(async () => ({ success: false, errors: ['Not a theme package'], warnings: [] })),
}));
vi.mock('@/features/themes/ThemePreviewCard', () => ({
  default: ({ name }: { name: string }) => <div data-testid={`preview-${name}`} />,
}));
vi.mock('@/features/site-settings/components/ThemeImportReportDialog', () => ({
  default: ({ report }: { report: { errors: string[] } | null }) => (report ? <p>{report.errors[0]}</p> : null),
}));

import ThemePage from '../ThemePage';

const site = {
  siteId: 's1',
  manifest: { siteId: 's1', title: 'T', theme: { name: 'sparksite', config: { accent: '#112233' }, themeData: { footer: 'Mine' } } },
};

function renderPage() {
  storeState.getSiteById = () => site;
  storeState.updateManifest = updateManifest;
  return render(
    <MemoryRouter initialEntries={['/sites/s1/settings/theme']}>
      <Routes><Route path="/sites/:siteId/settings/theme" element={<ThemePage />} /></Routes>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  updateManifest.mockReset();
  toast.success.mockReset();
  toast.error.mockReset();
  services.hasColours = true;
  services.hasHeader = true;
});

describe('ThemePage', () => {
  test('shows the current theme and every theme in the picker, with the current one marked', async () => {
    renderPage();
    expect(await screen.findByRole('heading', { name: 'Sparksite' })).toBeInTheDocument();
    const picker = screen.getByRole('list', { name: 'Themes' });
    expect(within(picker).getAllByRole('listitem')).toHaveLength(2);
    expect(within(picker).getByRole('button', { name: /Sparkdocs/ })).toBeEnabled();
    expect(within(picker).getByRole('button', { name: /Sparksite/ })).toHaveAttribute('aria-pressed', 'true');
  });

  test('links to Colours and fonts and Header and footer when the theme has them', async () => {
    renderPage();
    expect(await screen.findByRole('link', { name: 'Colours and fonts' })).toHaveAttribute('href', '/sites/s1/settings/colours');
    expect(screen.getByRole('link', { name: 'Header and footer' })).toHaveAttribute('href', '/sites/s1/settings/header-footer');
  });

  test('leaves out a link when the theme has nothing for it', async () => {
    services.hasColours = false;
    services.hasHeader = false;
    renderPage();
    await screen.findByRole('heading', { name: 'Sparksite' });
    await vi.waitFor(() => expect(screen.queryByRole('link', { name: 'Colours and fonts' })).not.toBeInTheDocument());
    expect(screen.queryByRole('link', { name: 'Header and footer' })).not.toBeInTheDocument();
  });

  test('choosing another theme asks first and saves nothing yet', async () => {
    renderPage();
    await userEvent.click(await screen.findByRole('button', { name: /Sparkdocs/ }));
    expect(await screen.findByRole('alertdialog')).toHaveTextContent('Switch to Sparkdocs?');
    expect(updateManifest).not.toHaveBeenCalled();
  });

  test('confirming saves the new theme with the settings that carry over', async () => {
    updateManifest.mockResolvedValue(undefined);
    renderPage();
    await userEvent.click(await screen.findByRole('button', { name: /Sparkdocs/ }));
    await userEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Switch theme' }));

    await vi.waitFor(() => expect(updateManifest).toHaveBeenCalledWith('s1', expect.objectContaining({
      theme: expect.objectContaining({ name: 'sparkdocs', config: { accent: '#112233' }, themeData: { footer: 'Mine' } }),
    })));
    expect(toast.success).toHaveBeenCalledWith('Switched to Sparkdocs.');
  });

  test('cancelling changes nothing', async () => {
    renderPage();
    await userEvent.click(await screen.findByRole('button', { name: /Sparkdocs/ }));
    await userEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Cancel' }));
    expect(updateManifest).not.toHaveBeenCalled();
  });

  test('a failed switch says so and leaves the theme as it was', async () => {
    updateManifest.mockRejectedValue(new Error('storage full'));
    renderPage();
    await userEvent.click(await screen.findByRole('button', { name: /Sparkdocs/ }));
    await userEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Switch theme' }));
    await vi.waitFor(() => expect(toast.error).toHaveBeenCalledWith("Couldn't switch theme. Nothing was changed."));
  });

  test('a theme package that cannot be imported shows the report', async () => {
    renderPage();
    const input = await screen.findByLabelText('Upload a theme (.zip)');
    await userEvent.upload(input, new File(['x'], 'theme.zip', { type: 'application/zip' }));
    expect(await screen.findByText('Not a theme package')).toBeInTheDocument();
  });
});
