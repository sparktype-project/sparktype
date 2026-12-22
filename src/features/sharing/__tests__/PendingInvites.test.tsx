import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import type { PendingInvite, RemoteSite, ServiceClient } from '@/core/services/sync/serviceClient';
import { ServiceError } from '@/core/services/sync/serviceClient';
import { formatAccountDate } from '@/features/sync/accountDates';

const h = vi.hoisted(() => ({
  client: {
    listInvites: vi.fn(),
    acceptInvite: vi.fn(),
    declineInvite: vi.fn(),
  },
  account: {
    status: 'signed-in' as string,
    userId: 'user-1' as string | null,
    refreshRemoteSites: vi.fn(),
  },
  toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() },
}));

vi.mock('@/features/sync/engineInstance', () => ({
  getServiceClient: () => h.client as unknown as ServiceClient,
}));

vi.mock('@/core/services/sync/accountStore', () => ({
  useAccountStore: Object.assign(
    (selector: (state: typeof h.account) => unknown) => selector(h.account),
    { getState: () => h.account },
  ),
}));

vi.mock('sonner', () => ({ toast: h.toast }));

import { PendingInvites } from '../PendingInvites';

const invite: PendingInvite = {
  id: 'invite-1',
  siteName: 'Harbour Cafe',
  inviterName: 'Sam Lee',
  expiresAt: '2027-01-05T12:00:00.000Z',
};

const acceptedSite: RemoteSite = {
  id: 'remote-9',
  name: 'Harbour Cafe',
  slug: 'harbour-cafe',
  currentRevision: 1,
  liveRevision: null,
  createdAt: '2026-12-20T12:00:00.000Z',
  updatedAt: '2026-12-20T12:00:00.000Z',
  url: 'https://harbour-cafe.sparktype.site',
  online: false,
  onlineAt: null,
  role: 'editor',
  ownerName: 'Sam Lee',
};

describe('PendingInvites', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    h.account.status = 'signed-in';
    h.account.userId = 'user-1';
    h.account.refreshRemoteSites.mockResolvedValue(undefined);
  });

  test('shows a loading state, then each invitation with who sent it and when it expires', async () => {
    let resolve!: (value: PendingInvite[]) => void;
    h.client.listInvites.mockReturnValue(
      new Promise<PendingInvite[]>((done) => {
        resolve = done;
      }),
    );

    render(<PendingInvites />);

    expect(screen.getByText('Loading invitations')).toBeInTheDocument();
    expect(screen.queryByText('Harbour Cafe')).not.toBeInTheDocument();

    resolve([invite]);

    expect(await screen.findByText('Harbour Cafe')).toBeInTheDocument();
    expect(screen.getByText(/Invited by Sam Lee/)).toBeInTheDocument();
    expect(screen.getByText(`Expires ${formatAccountDate(invite.expiresAt)}`)).toBeInTheDocument();
    expect(screen.queryByText('Loading invitations')).not.toBeInTheDocument();
  });

  test('renders nothing when there are no invitations', async () => {
    h.client.listInvites.mockResolvedValue([]);
    const { container } = render(<PendingInvites />);

    await waitFor(() => expect(h.client.listInvites).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(container).toBeEmptyDOMElement());
  });

  test('shows an error state that can be retried', async () => {
    const user = userEvent.setup();
    h.client.listInvites
      .mockRejectedValueOnce(new ServiceError('offline'))
      .mockResolvedValueOnce([invite]);

    render(<PendingInvites />);

    expect(await screen.findByText('You are offline.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Try again' }));

    expect(await screen.findByText('Harbour Cafe')).toBeInTheDocument();
  });

  test('does not ask the service while signed out', async () => {
    h.account.status = 'signed-out';
    const { container } = render(<PendingInvites />);

    await waitFor(() => expect(container).toBeEmptyDOMElement());
    expect(h.client.listInvites).not.toHaveBeenCalled();
  });

  test('accepting an invitation calls the service, refreshes the site list and removes the invitation', async () => {
    const user = userEvent.setup();
    h.client.listInvites.mockResolvedValue([invite]);
    h.client.acceptInvite.mockResolvedValue(acceptedSite);

    render(<PendingInvites />);
    const row = (await screen.findByText('Harbour Cafe')).closest('li') as HTMLElement;
    await user.click(within(row).getByRole('button', { name: /Accept invitation to Harbour Cafe/i }));

    await waitFor(() => expect(h.client.acceptInvite).toHaveBeenCalledWith('invite-1'));
    await waitFor(() => expect(h.account.refreshRemoteSites).toHaveBeenCalled());
    expect(h.toast.success).toHaveBeenCalledWith("You're now an editor of Harbour Cafe.");
    await waitFor(() => expect(screen.queryByText('Harbour Cafe')).not.toBeInTheDocument());
  });

  test('an expired invitation says so', async () => {
    const user = userEvent.setup();
    h.client.listInvites.mockResolvedValue([invite]);
    h.client.acceptInvite.mockRejectedValue(new ServiceError('invite_expired', 410));

    render(<PendingInvites />);
    await user.click(await screen.findByRole('button', { name: /Accept invitation to Harbour Cafe/i }));

    expect(await screen.findByText('This invitation has expired.')).toBeInTheDocument();
    expect(h.account.refreshRemoteSites).not.toHaveBeenCalled();
  });

  test('a refused acceptance explains what went wrong', async () => {
    const user = userEvent.setup();
    h.client.listInvites.mockResolvedValue([invite]);
    h.client.acceptInvite.mockRejectedValue(new ServiceError('editor_limit', 409));

    render(<PendingInvites />);
    await user.click(await screen.findByRole('button', { name: /Accept invitation to Harbour Cafe/i }));

    expect(
      await screen.findByText('This site already has the most editors it can have.'),
    ).toBeInTheDocument();
  });

  test('declining an invitation calls the service and removes it', async () => {
    const user = userEvent.setup();
    h.client.listInvites.mockResolvedValue([invite]);
    h.client.declineInvite.mockResolvedValue(undefined);

    render(<PendingInvites />);
    await user.click(await screen.findByRole('button', { name: /Decline invitation to Harbour Cafe/i }));

    await waitFor(() => expect(h.client.declineInvite).toHaveBeenCalledWith('invite-1'));
    await waitFor(() => expect(screen.queryByText('Harbour Cafe')).not.toBeInTheDocument());
  });
});
