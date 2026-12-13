import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import type { SignOutResult } from '@/core/services/sync/accountStore';
import { useServicesSyncStore } from '@/core/services/sync/servicesSyncStore';
import { useSignOut } from '../useSignOut';

const { signOutMock, syncNowMock, toastMock, accountState } = vi.hoisted(() => ({
  signOutMock: vi.fn(),
  syncNowMock: vi.fn(),
  toastMock: { success: vi.fn(), error: vi.fn(), warning: vi.fn() },
  accountState: { status: 'signed-in' },
}));

vi.mock('sonner', () => ({ toast: toastMock }));
vi.mock('../engineInstance', () => ({
  getSyncEngine: () => ({ syncNow: syncNowMock }),
  getServiceBaseUrl: () => 'http://service.test',
}));
vi.mock('@/core/services/sync/accountStore', () => ({
  useAccountStore: Object.assign(
    (selector: (state: { signOut: typeof signOutMock }) => unknown) =>
      selector({ signOut: signOutMock }),
    { getState: () => accountState },
  ),
}));
vi.mock('@/core/services/sync/syncState', () => ({
  servicesSyncState: { get: vi.fn(async () => null) },
}));

const twoSites = [
  { siteId: 's1', name: 'Harbour cafe' },
  { siteId: 's2', name: 'Garden log' },
];
const blocked = (sites = twoSites): SignOutResult => ({ ok: false, reason: 'unsynced', sites });
const signedOut: SignOutResult = { ok: true, purgeFailed: [] };

function Harness() {
  const { signOut, signOutDialog } = useSignOut();
  return (
    <>
      <button type="button" onClick={() => void signOut()}>
        Sign out
      </button>
      {signOutDialog}
    </>
  );
}

function setOnline(value: boolean) {
  Object.defineProperty(window.navigator, 'onLine', { configurable: true, value });
}

async function open(user: ReturnType<typeof userEvent.setup>) {
  render(<Harness />);
  await user.click(screen.getByRole('button', { name: 'Sign out' }));
}

describe('useSignOut', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setOnline(true);
    accountState.status = 'signed-in';
    useServicesSyncStore.setState({ statuses: {} });
  });

  test('signs out straight away when nothing is unsynced', async () => {
    signOutMock.mockResolvedValue(signedOut);
    await open(userEvent.setup());

    await waitFor(() =>
      expect(toastMock.success).toHaveBeenCalledWith(
        'Signed out. Your cloud sites were removed from this device.',
      ),
    );
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  test('names the unsynced sites and offers sync, discard and cancel', async () => {
    signOutMock.mockResolvedValue(blocked());
    await open(userEvent.setup());

    expect(await screen.findByText(/2 sites have changes that haven't synced\./)).toBeInTheDocument();
    expect(screen.getByText(/Sync them before you sign out, or discard the changes\./)).toBeInTheDocument();
    expect(screen.getByText('Harbour cafe')).toBeInTheDocument();
    expect(screen.getByText('Garden log')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Sync now' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Discard changes and sign out' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeInTheDocument();
  });

  test('Sync now syncs those sites, then signs out', async () => {
    const user = userEvent.setup();
    signOutMock.mockResolvedValueOnce(blocked()).mockResolvedValueOnce(signedOut);
    syncNowMock.mockResolvedValue(undefined);
    await open(user);

    await user.click(await screen.findByRole('button', { name: 'Sync now' }));

    await waitFor(() => expect(toastMock.success).toHaveBeenCalled());
    expect(syncNowMock.mock.calls.map(([siteId]) => siteId)).toEqual(['s1', 's2']);
    expect(signOutMock).toHaveBeenCalledTimes(2);
    expect(signOutMock).toHaveBeenLastCalledWith(undefined);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  test('a failed sync stops the sign-out and keeps the site listed with the reason', async () => {
    const user = userEvent.setup();
    signOutMock
      .mockResolvedValueOnce(blocked())
      .mockResolvedValueOnce(blocked([twoSites[1]]));
    syncNowMock.mockImplementation(async (siteId: string) => {
      if (siteId === 's2') {
        useServicesSyncStore.getState().setStatus('s2', { status: 'conflict' });
      }
    });
    await open(user);

    await user.click(await screen.findByRole('button', { name: 'Sync now' }));

    expect(await screen.findByText('Has a conflict to resolve', { exact: false })).toBeInTheDocument();
    expect(screen.getByText('Garden log')).toBeInTheDocument();
    expect(screen.queryByText('Harbour cafe')).not.toBeInTheDocument();
    expect(toastMock.success).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  test('discarding asks again before it signs out', async () => {
    const user = userEvent.setup();
    signOutMock.mockResolvedValueOnce(blocked()).mockResolvedValueOnce(signedOut);
    await open(user);

    await user.click(await screen.findByRole('button', { name: 'Discard changes and sign out' }));
    expect(screen.getByText('Discard changes?')).toBeInTheDocument();
    expect(signOutMock).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole('button', { name: 'Go back' }));
    expect(screen.getByRole('button', { name: 'Sync now' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Discard changes and sign out' }));
    await user.click(screen.getByRole('button', { name: 'Discard and sign out' }));

    await waitFor(() => expect(signOutMock).toHaveBeenLastCalledWith({ discardUnsynced: true }));
    expect(syncNowMock).not.toHaveBeenCalled();
  });

  test('Cancel closes the dialog and signs nothing out', async () => {
    const user = userEvent.setup();
    signOutMock.mockResolvedValue(blocked());
    await open(user);

    await user.click(await screen.findByRole('button', { name: 'Cancel' }));

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(signOutMock).toHaveBeenCalledTimes(1);
  });

  test('offline, sync is not offered', async () => {
    setOnline(false);
    signOutMock.mockResolvedValue(blocked([twoSites[0]]));
    await open(userEvent.setup());

    expect(await screen.findByText(/1 site has changes that haven't synced\./)).toBeInTheDocument();
    expect(screen.getByText(/Sync isn't possible while you're offline\./)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Sync now' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Discard changes and sign out' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeInTheDocument();
  });

  test('a sign-out the service does not confirm says so', async () => {
    signOutMock.mockRejectedValue(new Error('offline'));
    await open(userEvent.setup());

    await waitFor(() =>
      expect(toastMock.error).toHaveBeenCalledWith(
        "We couldn't sign you out. Check your connection and try again.",
      ),
    );
  });
});

