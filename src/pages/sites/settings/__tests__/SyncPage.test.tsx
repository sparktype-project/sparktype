import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { ServiceError } from '@/core/services/sync/serviceClient';
import { useServicesSyncStore } from '@/core/services/sync/servicesSyncStore';
import type { ServicesSyncState } from '@/core/services/sync/syncState';
import SyncPage from '../SyncPage';

const { meMock, getSiteMock, connectMock, disconnectMock, syncNowMock, getSyncStateMock, setDevTokenMock } =
  vi.hoisted(() => ({
    meMock: vi.fn(),
    getSiteMock: vi.fn(),
    connectMock: vi.fn(),
    disconnectMock: vi.fn(),
    syncNowMock: vi.fn(),
    getSyncStateMock: vi.fn(),
    setDevTokenMock: vi.fn(),
  }));

vi.mock('@/features/sync/engineInstance', () => ({
  getServiceClient: () => ({ me: meMock, getSite: getSiteMock }),
  getSyncEngine: () => ({ connect: connectMock, disconnect: disconnectMock, syncNow: syncNowMock }),
  getServiceBaseUrl: () => 'http://service.test',
  setDevToken: setDevTokenMock,
}));

vi.mock('@/core/services/sync/syncState', () => ({
  servicesSyncState: { get: getSyncStateMock },
}));

const connectedState: ServicesSyncState = {
  siteId: 'site-1',
  remoteSiteId: 'remote-1',
  lastSyncedRevision: 4,
  baseIndex: {},
  lastBuiltHash: null,
  pending: false,
  status: 'synced',
  lastError: null,
  lastSyncedAt: Date.parse('2026-12-07T10:00:00Z'),
};

const remoteSite = {
  id: 'remote-1',
  name: 'My notebook',
  currentRevision: 4,
  createdAt: '2026-12-01T10:00:00Z',
  updatedAt: '2026-12-07T10:00:00Z',
};

function renderPage() {
  return render(
    <MemoryRouter initialEntries={['/sites/site-1/settings/sync']}>
      <Routes>
        <Route path="/sites/:siteId/settings/sync" element={<SyncPage />} />
      </Routes>
    </MemoryRouter>,
  );
}

describe('SyncPage', () => {
  beforeEach(() => {
    meMock.mockReset();
    getSiteMock.mockReset();
    connectMock.mockReset();
    disconnectMock.mockReset();
    syncNowMock.mockReset();
    getSyncStateMock.mockReset();
    setDevTokenMock.mockReset();

    meMock.mockResolvedValue({ id: 'user-1', email: 'person@example.com' });
    getSiteMock.mockResolvedValue(remoteSite);
    connectMock.mockResolvedValue(undefined);
    disconnectMock.mockResolvedValue(undefined);
    syncNowMock.mockResolvedValue(undefined);
    getSyncStateMock.mockResolvedValue(null);

    useServicesSyncStore.setState({ statuses: {} });
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  test('SyncPage shows "Not signed in" and a sign-in button when me() is unauthorized', async () => {
    meMock.mockRejectedValue(new ServiceError('unauthorized'));

    renderPage();

    expect(await screen.findByText('Not signed in')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Sign in' })).toBeInTheDocument();
  });

  test('SyncPage shows the signed-in email', async () => {
    renderPage();

    expect(await screen.findByText('person@example.com')).toBeInTheDocument();
  });

  test('toggling on calls engine.connect with the site id', async () => {
    const user = userEvent.setup();

    renderPage();
    const toggle = await screen.findByRole('switch', {
      name: 'Sync this site with Sparktype Services',
    });

    await user.click(toggle);

    await waitFor(() => expect(connectMock).toHaveBeenCalledWith('site-1'));
  });

  test('toggling off calls engine.disconnect after confirmation', async () => {
    getSyncStateMock.mockResolvedValue(connectedState);
    const user = userEvent.setup();

    renderPage();
    const toggle = await screen.findByRole('switch', {
      name: 'Sync this site with Sparktype Services',
    });
    await waitFor(() => expect(toggle).toBeChecked());

    await user.click(toggle);

    expect(screen.getByText(/The copy in Sparktype Services is kept/)).toBeInTheDocument();
    expect(disconnectMock).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: 'Disconnect' }));
    await waitFor(() => expect(disconnectMock).toHaveBeenCalledWith('site-1'));
  });

  test('Sync now calls engine.syncNow', async () => {
    getSyncStateMock.mockResolvedValue(connectedState);
    const user = userEvent.setup();

    renderPage();
    await user.click(await screen.findByRole('button', { name: 'Sync now' }));

    await waitFor(() => expect(syncNowMock).toHaveBeenCalledWith('site-1'));
  });

  test('the development token field is absent outside DEV and writes through setDevToken in DEV', async () => {
    vi.stubEnv('DEV', false);
    const outsideDev = renderPage();
    expect(screen.queryByLabelText('Development token')).not.toBeInTheDocument();
    outsideDev.unmount();

    vi.stubEnv('DEV', true);
    const user = userEvent.setup();
    renderPage();

    const field = screen.getByLabelText('Development token');
    await user.type(field, 'dev-token-123');
    await user.click(screen.getByRole('button', { name: 'Save token' }));

    await waitFor(() => expect(setDevTokenMock).toHaveBeenCalledWith('dev-token-123'));
  });

  test('shows a long detail as truncated plain text with the full text in the title', async () => {
    const detail = `<b>Build failed</b> ${'the builder message goes on. '.repeat(8)}`.trim();
    useServicesSyncStore.setState({
      statuses: { 'site-1': { status: 'error', detail } },
    });

    renderPage();

    const line = await screen.findByTitle(detail);
    expect(line.textContent).toContain('<b>Build failed</b>');
    expect(line.textContent?.endsWith('…')).toBe(true);
    expect((line.textContent ?? '').length).toBeLessThan(detail.length);
    expect(document.querySelector('b')).toBeNull();
  });

  test('skipped files and a detail message are listed', async () => {
    useServicesSyncStore.setState({
      statuses: {
        'site-1': {
          status: 'offline',
          detail: 'You are offline.',
          skipped: [{ path: 'content/huge-video.md', reason: 'too_large', size: 30 * 1024 * 1024 }],
        },
      },
    });

    renderPage();

    expect(await screen.findByText('1 file is too large to sync')).toBeInTheDocument();
    expect(screen.getByText('content/huge-video.md')).toBeInTheDocument();
    expect(screen.getByText('You are offline.')).toBeInTheDocument();
  });
});
