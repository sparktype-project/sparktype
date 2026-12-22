import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { ServiceError } from '@/core/services/sync/serviceClient';
import { LocalSiteExistsError } from '@/core/services/sync/syncEngine';
import { OpenFromServicesDialog } from '../OpenFromServicesDialog';

const publicConfig = vi.hoisted(() => ({ signUp: 'open' as 'open' | 'invite' }));
vi.mock('@/core/services/sync/usePublicConfig', () => ({
  usePublicConfig: () => ({ signUp: publicConfig.signUp }),
}));

vi.mock('../TurnstileWidget', () => ({
  TurnstileWidget: ({ onToken }: { onToken: (token: string | null) => void }) => (
    <button type="button" onClick={() => onToken('captcha-token')}>
      Turnstile test token
    </button>
  ),
}));

const { listSitesMock, openRemoteMock, initializeSitesMock, loadSiteMock } = vi.hoisted(() => ({
  listSitesMock: vi.fn(),
  openRemoteMock: vi.fn(),
  initializeSitesMock: vi.fn(),
  loadSiteMock: vi.fn(),
}));

vi.mock('../engineInstance', () => ({
  getServiceClient: () => ({ listSites: listSitesMock }),
  getSyncEngine: () => ({ openRemote: openRemoteMock }),
  getServiceBaseUrl: () => 'http://service.test',
}));

vi.mock('@/core/state/useAppStore', () => ({
  useAppStore: {
    getState: () => ({ initializeSites: initializeSitesMock, loadSite: loadSiteMock }),
  },
}));

const remoteSites = [
  {
    id: 'remote-1',
    name: 'My notebook',
    currentRevision: 4,
    createdAt: '2026-12-01T10:00:00Z',
    updatedAt: '2026-12-07T10:00:00Z',
    role: 'owner',
  },
  {
    id: 'remote-2',
    name: 'Field notes',
    currentRevision: 2,
    createdAt: '2026-12-02T10:00:00Z',
    updatedAt: '2026-12-06T10:00:00Z',
    role: 'owner',
  },
];

function renderDialog() {
  return render(
    <MemoryRouter initialEntries={['/']}>
      <Routes>
        <Route path="/" element={<OpenFromServicesDialog open onOpenChange={vi.fn()} />} />
        <Route path="/sites/:siteId/edit" element={<div>Editor page</div>} />
      </Routes>
    </MemoryRouter>,
  );
}

describe('OpenFromServicesDialog', () => {
  beforeEach(() => {
    publicConfig.signUp = 'open';
    listSitesMock.mockReset();
    openRemoteMock.mockReset();
    initializeSitesMock.mockReset();
    loadSiteMock.mockReset();
    initializeSitesMock.mockResolvedValue(undefined);
    loadSiteMock.mockResolvedValue(undefined);
  });

  test('lists remote sites, opens the chosen one with engine.openRemote and navigates', async () => {
    listSitesMock.mockResolvedValue(remoteSites);
    openRemoteMock.mockResolvedValue({ siteId: 'local-1' });
    const user = userEvent.setup();

    renderDialog();

    expect(await screen.findByText('My notebook')).toBeInTheDocument();
    expect(screen.getByText('Field notes')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /My notebook/ }));

    await waitFor(() => expect(openRemoteMock).toHaveBeenCalledWith('remote-1'));
    await waitFor(() => expect(initializeSitesMock).toHaveBeenCalled());
    expect(loadSiteMock).toHaveBeenCalledWith('local-1');
    expect(await screen.findByText('Editor page')).toBeInTheDocument();
  });

  test('shows the sign-in prompt when unauthorized', async () => {
    listSitesMock.mockRejectedValue(new ServiceError('unauthorized'));

    renderDialog();

    expect(
      await screen.findByText(/Sign in to see the sites in your Sparktype Services account/),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Sign in' })).toBeInTheDocument();
  });

  test('invite mode signed out shows coming soon and I have an invite opens sign-in', async () => {
    publicConfig.signUp = 'invite';
    listSitesMock.mockRejectedValue(new ServiceError('unauthorized'));
    const user = userEvent.setup();

    renderDialog();

    expect(
      await screen.findByRole('heading', { name: 'Sparktype Cloud is coming soon' }),
    ).toBeInTheDocument();
    expect(screen.getByText(/Cloud hosting and sync are invite only/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Sign in' })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'I have an invite' }));

    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeInTheDocument();
    expect(screen.getByText('Use the email address your invite was sent to')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Create an account' })).not.toBeInTheDocument();
  });

  test('says the site is already on this device when openRemote refuses', async () => {
    listSitesMock.mockResolvedValue(remoteSites);
    openRemoteMock.mockRejectedValue(new LocalSiteExistsError('local-9'));
    const user = userEvent.setup();

    // No matched routes, so the dialog stays mounted while the handler navigates.
    render(
      <MemoryRouter initialEntries={['/']}>
        <OpenFromServicesDialog open onOpenChange={vi.fn()} />
      </MemoryRouter>,
    );

    await user.click(await screen.findByRole('button', { name: /My notebook/ }));

    expect(await screen.findByText(/already on this device/)).toBeInTheDocument();
  });
});
