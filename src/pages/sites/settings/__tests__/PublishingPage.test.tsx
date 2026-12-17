import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';

const { storeState, updateManifest, updateSiteSecrets, loadSite, toast, online } = vi.hoisted(() => ({
  online: { state: { kind: 'local', siteUrl: null } as { kind: string; siteUrl: string | null } },
  storeState: {} as Record<string, unknown>,
  updateManifest: vi.fn(),
  updateSiteSecrets: vi.fn(),
  loadSite: vi.fn(),
  toast: { success: vi.fn(), error: vi.fn() },
}));

vi.mock('@/core/state/useAppStore', () => ({
  useAppStore: (selector: (state: Record<string, unknown>) => unknown) => selector(storeState),
}));
vi.mock('sonner', () => ({ toast }));
vi.mock('../publishing/DeployHistory', () => ({ default: () => null }));
vi.mock('@/features/sites/useSiteOnlineState', () => ({ useSiteOnlineState: () => online.state }));
vi.mock('../publishing/CloudPublishing', () => ({
  default: ({ address }: { address: string | null }) => <p>Cloud section {address}</p>,
}));
vi.mock('@/features/sites/MoveToCloudDialog', () => ({
  MoveToCloudDialog: ({ open, site }: { open: boolean; site: { id: string } | null }) =>
    open ? <p>Move dialog for {site?.id}</p> : null,
}));

import PublishingPage from '../PublishingPage';

const site = {
  siteId: 's1',
  manifest: {
    siteId: 's1',
    title: 'T',
    publishingConfig: { provider: 'netlify', netlify: { siteId: 'abc', siteName: '' } },
  },
  secrets: { publishing: { netlify: { apiToken: 'token' } } },
};

function renderPage() {
  storeState.getSiteById = () => site;
  storeState.updateManifest = updateManifest;
  storeState.updateSiteSecrets = updateSiteSecrets;
  storeState.loadSite = loadSite;
  return render(
    <MemoryRouter initialEntries={['/sites/s1/settings/publishing']}>
      <Routes><Route path="/sites/:siteId/settings/publishing" element={<PublishingPage />} /></Routes>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  online.state = { kind: 'local', siteUrl: null };
  [updateManifest, updateSiteSecrets, loadSite, toast.success, toast.error].forEach((mock) => mock.mockReset());
});

describe('PublishingPage saving', () => {
  test('the Netlify settings have no proxy field', async () => {
    renderPage();
    await screen.findByLabelText('Site ID (Optional)');
    expect(screen.queryByLabelText('Proxy URL')).not.toBeInTheDocument();
    expect(screen.queryByText('Proxy Settings')).not.toBeInTheDocument();
  });

  test('has no save control until something changes, and no separate Save button', async () => {
    renderPage();
    await screen.findByLabelText('Site ID (Optional)');
    expect(screen.queryByText('You have unsaved changes')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /save/i })).not.toBeInTheDocument();
  });

  test('a change brings up the bar; Save changes stores the config and the secrets, then the bar goes', async () => {
    updateManifest.mockResolvedValue(undefined);
    updateSiteSecrets.mockResolvedValue(undefined);
    renderPage();
    const field = await screen.findByLabelText('Site ID (Optional)');
    await userEvent.clear(field);
    await userEvent.type(field, 'xyz');

    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(updateManifest).toHaveBeenCalledWith('s1', expect.objectContaining({
      publishingConfig: expect.objectContaining({ provider: 'netlify', netlify: expect.objectContaining({ siteId: 'xyz' }) }),
    }));
    expect(updateSiteSecrets).toHaveBeenCalled();
    await vi.waitFor(() => expect(screen.queryByText('You have unsaved changes')).not.toBeInTheDocument());
  });

  test('a failed save is reported by the bar, once, and the edit is kept', async () => {
    updateManifest.mockRejectedValue(new Error('storage full'));
    renderPage();
    const field = await screen.findByLabelText('Site ID (Optional)');
    await userEvent.type(field, '1');
    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));

    expect(await screen.findByRole('alert')).toHaveTextContent("Couldn't save your changes");
    expect(toast.error).not.toHaveBeenCalled();
    expect(screen.getByLabelText('Site ID (Optional)')).toHaveValue('abc1');
  });

  test('Discard puts the stored value back', async () => {
    renderPage();
    const field = await screen.findByLabelText('Site ID (Optional)');
    await userEvent.type(field, '1');
    await userEvent.click(screen.getByRole('button', { name: 'Discard' }));
    expect(screen.getByLabelText('Site ID (Optional)')).toHaveValue('abc');
    expect(screen.queryByText('You have unsaved changes')).not.toBeInTheDocument();
  });
});

describe('PublishingPage on Sparktype Cloud', () => {
  test('a local site offers to move to Sparktype Cloud, and the offer opens the move dialog', async () => {
    renderPage();
    await screen.findByLabelText('Site ID (Optional)');
    await userEvent.click(screen.getByRole('button', { name: 'Move to Sparktype Cloud' }));
    expect(await screen.findByText('Move dialog for s1')).toBeInTheDocument();
  });

  test('a cloud site shows the cloud section with its address and no providers form or offer', () => {
    online.state = { kind: 'cloud', siteUrl: 'https://t.sparktype.site' };
    renderPage();
    expect(screen.getByText(/Cloud section https:\/\/t.sparktype.site/)).toBeInTheDocument();
    expect(screen.queryByLabelText('Publishing provider')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Move to Sparktype Cloud' })).not.toBeInTheDocument();
  });

  test('a cloud site has no unsaved-changes bar', () => {
    online.state = { kind: 'cloud', siteUrl: null };
    renderPage();
    expect(screen.queryByText('You have unsaved changes')).not.toBeInTheDocument();
  });
});
