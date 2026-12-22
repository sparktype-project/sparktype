import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import type {
  ServiceClient,
  SiteInvite,
  SiteMember,
  SiteMembers,
} from '@/core/services/sync/serviceClient';
import { ServiceError } from '@/core/services/sync/serviceClient';
import type { ServicesSyncState } from '@/core/services/sync/syncState';

const h = vi.hoisted(() => ({
  client: {
    listMembers: vi.fn(),
    invite: vi.fn(),
    resendInvite: vi.fn(),
    cancelInvite: vi.fn(),
    removeMember: vi.fn(),
    leaveSite: vi.fn(),
  },
  record: { current: null as ServicesSyncState | null },
  purgeCloudSite: vi.fn(),
  refreshRemoteSites: vi.fn(),
  toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() },
}));

vi.mock('@/features/sync/engineInstance', () => ({
  getServiceClient: () => h.client as unknown as ServiceClient,
}));

vi.mock('@/core/services/sync/syncState', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/core/services/sync/syncState')>();
  return {
    ...actual,
    servicesSyncState: {
      ...actual.servicesSyncState,
      get: vi.fn(async () => h.record.current),
    },
  };
});

vi.mock('@/core/services/sync/cloudCache', () => ({
  purgeCloudSite: h.purgeCloudSite,
}));

vi.mock('@/core/services/sync/accountStore', () => ({
  useAccountStore: Object.assign(
    (selector: (state: { refreshRemoteSites: typeof h.refreshRemoteSites }) => unknown) =>
      selector({ refreshRemoteSites: h.refreshRemoteSites }),
    { getState: () => ({ refreshRemoteSites: h.refreshRemoteSites }) },
  ),
}));

vi.mock('sonner', () => ({ toast: h.toast }));

import { PeopleSettings } from '../PeopleSettings';

function syncRecord(role: 'owner' | 'editor'): ServicesSyncState {
  return {
    siteId: 'local-1',
    remoteSiteId: 'remote-1',
    role,
    lastSyncedRevision: 1,
    baseIndex: {},
    lastBuiltHash: null,
    pending: false,
    status: 'synced',
    lastError: null,
    lastSyncedAt: 1,
  };
}

const editor: SiteMember = {
  userId: 'user-2',
  name: 'Sam Lee',
  email: 'sam@example.com',
  addedAt: '2026-12-01T12:00:00.000Z',
};

const invite: SiteInvite = {
  id: 'invite-1',
  email: 'alex@example.com',
  sentAt: '2026-12-10T12:00:00.000Z',
  expiresAt: '2026-12-24T12:00:00.000Z',
};

function members(over: Partial<SiteMembers> = {}): SiteMembers {
  return { editors: [editor], invites: [invite], limit: 3, ...over };
}

function renderPeople(siteName = 'Harbour Cafe') {
  return render(
    <MemoryRouter initialEntries={['/sites/local-1/settings/people']}>
      <Routes>
        <Route
          path="/sites/local-1/settings/people"
          element={<PeopleSettings siteId="local-1" siteName={siteName} />}
        />
        <Route path="/" element={<div>sites page</div>} />
      </Routes>
    </MemoryRouter>,
  );
}

describe('PeopleSettings for an owner', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    h.record.current = syncRecord('owner');
    h.client.listMembers.mockResolvedValue(members());
    h.refreshRemoteSites.mockResolvedValue(undefined);
    h.purgeCloudSite.mockResolvedValue(undefined);
  });

  test('shows a loading state, then the editors, pending invitations and the count', async () => {
    let resolve!: (value: SiteMembers) => void;
    h.client.listMembers.mockReturnValue(
      new Promise<SiteMembers>((done) => {
        resolve = done;
      }),
    );

    renderPeople();

    expect(await screen.findByText('Loading editors')).toBeInTheDocument();

    resolve(members());

    expect(await screen.findByText('Sam Lee')).toBeInTheDocument();
    expect(screen.getByText('sam@example.com')).toBeInTheDocument();
    expect(screen.getByText('alex@example.com')).toBeInTheDocument();
    expect(screen.getByText('2 of 3')).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Resend invitation for alex@example.com' }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Cancel invitation for alex@example.com' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Remove Sam Lee' })).toBeInTheDocument();
  });

  test('shows an empty state when nobody else has access yet', async () => {
    h.client.listMembers.mockResolvedValue(members({ editors: [], invites: [] }));

    renderPeople();

    expect(await screen.findByText('No editors yet')).toBeInTheDocument();
    expect(screen.getByText('0 of 3')).toBeInTheDocument();
    expect(screen.getByLabelText('Email address')).toBeInTheDocument();
  });

  test('sends an invitation and reloads the list', async () => {
    const user = userEvent.setup();
    h.client.listMembers
      .mockResolvedValueOnce(members({ editors: [], invites: [] }))
      .mockResolvedValueOnce(
        members({
          editors: [],
          invites: [{ ...invite, id: 'invite-2', email: 'new@example.com' }],
        }),
      );
    h.client.invite.mockResolvedValue({
      ...invite,
      id: 'invite-2',
      email: 'new@example.com',
    });

    renderPeople();
    const input = await screen.findByLabelText('Email address');
    await user.type(input, 'new@example.com');
    await user.click(screen.getByRole('button', { name: 'Send invitation' }));

    await waitFor(() =>
      expect(h.client.invite).toHaveBeenCalledWith('remote-1', 'new@example.com'),
    );
    expect(await screen.findByText('new@example.com')).toBeInTheDocument();
    expect(input).toHaveValue('');
    expect(h.toast.success).toHaveBeenCalledWith('Invitation sent to new@example.com.');
  });

  test('shows the service refusal for an invitation', async () => {
    const user = userEvent.setup();
    h.client.listMembers.mockResolvedValue(members({ editors: [], invites: [] }));
    h.client.invite.mockRejectedValue(new ServiceError('already_invited', 409));

    renderPeople();
    await user.type(await screen.findByLabelText('Email address'), 'alex@example.com');
    await user.click(screen.getByRole('button', { name: 'Send invitation' }));

    expect(
      await screen.findByText('That person has already been invited to this site.'),
    ).toBeInTheDocument();
  });

  test('does not offer an invite when the limit is full, and says why', async () => {
    h.client.listMembers.mockResolvedValue(
      members({
        editors: [editor],
        invites: [
          invite,
          { ...invite, id: 'invite-2', email: 'two@example.com' },
        ],
      }),
    );

    renderPeople();

    expect(await screen.findByText('3 of 3')).toBeInTheDocument();
    const button = screen.getByRole('button', { name: 'Send invitation' });
    expect(button).toBeDisabled();
    expect(screen.getByText('This site already has the most editors it can have.')).toBeInTheDocument();
  });

  test('resends an invitation and reports when it was sent', async () => {
    const user = userEvent.setup();
    h.client.resendInvite.mockResolvedValue(undefined);

    renderPeople();
    await user.click(
      await screen.findByRole('button', { name: 'Resend invitation for alex@example.com' }),
    );

    await waitFor(() => expect(h.client.resendInvite).toHaveBeenCalledWith('remote-1', 'invite-1'));
    expect(await screen.findByText('Invitation resent to alex@example.com.')).toBeInTheDocument();
    expect(h.client.listMembers).toHaveBeenCalledTimes(2);
  });

  test('a resend that is too soon shows the service message', async () => {
    const user = userEvent.setup();
    h.client.resendInvite.mockRejectedValue(new ServiceError('resend_too_soon', 429));

    renderPeople();
    await user.click(
      await screen.findByRole('button', { name: 'Resend invitation for alex@example.com' }),
    );

    expect(
      await screen.findByText('Wait a minute before resending that invitation.'),
    ).toBeInTheDocument();
  });

  test('cancels an invitation and removes it from the list', async () => {
    const user = userEvent.setup();
    h.client.listMembers
      .mockResolvedValueOnce(members())
      .mockResolvedValueOnce(members({ invites: [] }));
    h.client.cancelInvite.mockResolvedValue(undefined);

    renderPeople();
    await user.click(
      await screen.findByRole('button', { name: 'Cancel invitation for alex@example.com' }),
    );

    await waitFor(() => expect(h.client.cancelInvite).toHaveBeenCalledWith('remote-1', 'invite-1'));
    await waitFor(() => expect(screen.queryByText('alex@example.com')).not.toBeInTheDocument());
  });

  test('removing an editor asks for confirmation first', async () => {
    const user = userEvent.setup();
    h.client.listMembers
      .mockResolvedValueOnce(members())
      .mockResolvedValueOnce(members({ editors: [] }));
    h.client.removeMember.mockResolvedValue(undefined);

    renderPeople();
    await user.click(await screen.findByRole('button', { name: 'Remove Sam Lee' }));

    const dialog = screen.getByRole('alertdialog');
    expect(within(dialog).getByText('Remove Sam Lee?')).toBeInTheDocument();
    expect(h.client.removeMember).not.toHaveBeenCalled();

    await user.click(within(dialog).getByRole('button', { name: 'Remove' }));

    await waitFor(() => expect(h.client.removeMember).toHaveBeenCalledWith('remote-1', 'user-2'));
    await waitFor(() => expect(screen.queryByText('Sam Lee')).not.toBeInTheDocument());
    expect(h.toast.success).toHaveBeenCalledWith('Removed Sam Lee.');
  });

  test('cancelling the remove dialog changes nothing', async () => {
    const user = userEvent.setup();
    renderPeople();

    await user.click(await screen.findByRole('button', { name: 'Remove Sam Lee' }));
    await user.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Cancel' }));

    expect(h.client.removeMember).not.toHaveBeenCalled();
    expect(screen.getByText('Sam Lee')).toBeInTheDocument();
  });

  test('a failed load shows an error and can be retried', async () => {
    const user = userEvent.setup();
    h.client.listMembers
      .mockRejectedValueOnce(new ServiceError('offline'))
      .mockResolvedValueOnce(members());

    renderPeople();

    expect(await screen.findByText('You are offline.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Try again' }));

    expect(await screen.findByText('Sam Lee')).toBeInTheDocument();
  });

  test('a local site explains that it is not on Sparktype Cloud', async () => {
    h.record.current = null;

    renderPeople();

    expect(await screen.findByText("This site isn't on Sparktype Cloud")).toBeInTheDocument();
    expect(h.client.listMembers).not.toHaveBeenCalled();
  });
});

describe('PeopleSettings for an editor', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    h.record.current = syncRecord('editor');
    h.client.leaveSite.mockResolvedValue(undefined);
    h.refreshRemoteSites.mockResolvedValue(undefined);
    h.purgeCloudSite.mockResolvedValue(undefined);
  });

  test('offers leaving the site and never asks for the member list', async () => {
    renderPeople();

    expect(await screen.findByRole('button', { name: 'Leave site' })).toBeInTheDocument();
    expect(h.client.listMembers).not.toHaveBeenCalled();
    expect(screen.queryByLabelText('Email address')).not.toBeInTheDocument();
  });

  test('leaving asks for confirmation, then removes the share and purges the local copy', async () => {
    const user = userEvent.setup();
    renderPeople();

    await user.click(await screen.findByRole('button', { name: 'Leave site' }));

    const dialog = screen.getByRole('alertdialog');
    expect(within(dialog).getByText('Leave Harbour Cafe?')).toBeInTheDocument();
    expect(
      within(dialog).getByText(/copy on this device, including changes that haven't synced, will be removed/i),
    ).toBeInTheDocument();
    expect(h.client.leaveSite).not.toHaveBeenCalled();

    await user.click(within(dialog).getByRole('button', { name: 'Leave site' }));

    await waitFor(() => expect(h.client.leaveSite).toHaveBeenCalledWith('remote-1'));
    await waitFor(() => expect(h.purgeCloudSite).toHaveBeenCalledWith('local-1'));
    expect(h.refreshRemoteSites).toHaveBeenCalled();
    expect(await screen.findByText('sites page')).toBeInTheDocument();
    expect(h.toast.success).toHaveBeenCalledWith('You left Harbour Cafe.');
  });

  test('cancelling the leave dialog changes nothing', async () => {
    const user = userEvent.setup();
    renderPeople();

    await user.click(await screen.findByRole('button', { name: 'Leave site' }));
    await user.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Cancel' }));

    expect(h.client.leaveSite).not.toHaveBeenCalled();
    expect(h.purgeCloudSite).not.toHaveBeenCalled();
  });

  test('a failed leave says so and keeps the local copy', async () => {
    const user = userEvent.setup();
    h.client.leaveSite.mockRejectedValue(new ServiceError('offline'));

    renderPeople();
    await user.click(await screen.findByRole('button', { name: 'Leave site' }));
    await user.click(
      within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Leave site' }),
    );

    expect(await screen.findByText('You are offline.')).toBeInTheDocument();
    expect(h.purgeCloudSite).not.toHaveBeenCalled();
    expect(screen.queryByText('sites page')).not.toBeInTheDocument();
  });

  test('a leave the service already forgot still purges the local copy', async () => {
    const user = userEvent.setup();
    h.client.leaveSite.mockRejectedValue(new ServiceError('not_found', 404));

    renderPeople();
    await user.click(await screen.findByRole('button', { name: 'Leave site' }));
    await user.click(
      within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Leave site' }),
    );

    await waitFor(() => expect(h.purgeCloudSite).toHaveBeenCalledWith('local-1'));
    expect(await screen.findByText('sites page')).toBeInTheDocument();
  });
});
