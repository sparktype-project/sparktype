import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { initialAccountState, useAccountStore } from '@/core/services/sync/accountStore';
import type { RemoteSite, ServiceClient } from '@/core/services/sync/serviceClient';
import { ServiceError } from '@/core/services/sync/serviceClient';

const h = vi.hoisted(() => ({
  client: {
    acceptInvite: vi.fn(),
  },
  refresh: vi.fn(),
  refreshRemoteSites: vi.fn(),
}));

vi.mock('@/features/sync/engineInstance', () => ({
  getServiceClient: () => h.client as unknown as ServiceClient,
}));

vi.mock('@/features/sync/SignInDialog', () => ({
  SignInDialog: (props: {
    open: boolean;
    allowSignUp?: boolean;
    initialScreen?: 'sign-in' | 'create-account';
    returnTo?: string;
    onSignedIn?: () => void;
  }) =>
    props.open ? (
      <div
        data-testid="signin-dialog"
        data-allow-sign-up={String(props.allowSignUp)}
        data-initial-screen={props.initialScreen ?? ''}
        data-return-to={props.returnTo ?? ''}
      >
        <button
          type="button"
          onClick={() => {
            useAccountStore.setState({ status: 'signed-in', email: 'person@example.com' });
            props.onSignedIn?.();
          }}
        >
          Complete sign in
        </button>
      </div>
    ) : null,
}));

import InvitePage from '../InvitePage';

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

function renderPage(id = 'invite-1') {
  return render(
    <MemoryRouter initialEntries={[`/invite/${id}`]}>
      <Routes>
        <Route path="/invite/:id" element={<InvitePage />} />
        <Route path="/" element={<div>sites page</div>} />
      </Routes>
    </MemoryRouter>,
  );
}

function setAccount(over: Partial<typeof initialAccountState> = {}) {
  useAccountStore.setState({
    ...initialAccountState,
    refresh: h.refresh,
    refreshRemoteSites: h.refreshRemoteSites,
    ...over,
  });
}

describe('InvitePage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    h.refresh.mockResolvedValue(undefined);
    h.refreshRemoteSites.mockResolvedValue(undefined);
    window.history.replaceState({}, '', '/');
  });

  test('shows a loading state while the account is being checked', () => {
    setAccount({ status: 'unknown' });
    renderPage();

    expect(screen.getByText('Checking your invitation')).toBeInTheDocument();
    expect(h.refresh).toHaveBeenCalledTimes(1);
  });

  test('signed out, it offers signing in or creating an account, and opens the sign-in dialog for the invitation', async () => {
    const user = userEvent.setup();
    setAccount({ status: 'signed-out' });
    renderPage();

    expect(screen.getByRole('heading', { name: "You've been invited to edit a site" })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Sign in' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Create account' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Sign in' }));
    let dialog = screen.getByTestId('signin-dialog');
    expect(dialog).toHaveAttribute('data-allow-sign-up', 'true');
    expect(dialog).toHaveAttribute('data-initial-screen', 'sign-in');
    expect(dialog).toHaveAttribute(
      'data-return-to',
      `${window.location.origin}/#/invite/invite-1`,
    );

    await user.click(screen.getByRole('button', { name: 'Create account' }));
    dialog = screen.getByTestId('signin-dialog');
    expect(dialog).toHaveAttribute('data-allow-sign-up', 'true');
    expect(dialog).toHaveAttribute('data-initial-screen', 'create-account');
  });

  test('after signing in it asks before accepting, and accepting adds the shared site', async () => {
    const user = userEvent.setup();
    setAccount({ status: 'signed-out' });
    h.client.acceptInvite.mockResolvedValue(acceptedSite);
    renderPage();

    await user.click(screen.getByRole('button', { name: 'Sign in' }));
    await user.click(screen.getByRole('button', { name: 'Complete sign in' }));

    expect(await screen.findByRole('button', { name: 'Accept invitation' })).toBeInTheDocument();
    expect(screen.getByText('Signed in as person@example.com')).toBeInTheDocument();
    expect(h.client.acceptInvite).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: 'Accept invitation' }));

    await waitFor(() => expect(h.client.acceptInvite).toHaveBeenCalledWith('invite-1'));
    expect(
      await screen.findByText("You're now an editor of Harbour Cafe"),
    ).toBeInTheDocument();
    expect(h.refreshRemoteSites).toHaveBeenCalled();
    expect(screen.getByRole('link', { name: 'Go to sites' })).toHaveAttribute('href', '/');
  });

  test('an expired invitation says so', async () => {
    const user = userEvent.setup();
    setAccount({ status: 'signed-in', email: 'person@example.com', userId: 'user-1' });
    h.client.acceptInvite.mockRejectedValue(new ServiceError('invite_expired', 410));
    renderPage();
    await user.click(await screen.findByRole('button', { name: 'Accept invitation' }));

    expect(await screen.findByText('This invitation has expired')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Accept invitation' })).not.toBeInTheDocument();
  });

  test('an invitation for another address says so', async () => {
    const user = userEvent.setup();
    setAccount({ status: 'signed-in', email: 'other@example.com', userId: 'user-1' });
    h.client.acceptInvite.mockRejectedValue(new ServiceError('not_found', 404));
    renderPage();
    await user.click(await screen.findByRole('button', { name: 'Accept invitation' }));

    expect(
      await screen.findByText('This invitation is for another email address'),
    ).toBeInTheDocument();
    expect(screen.getByText(/other@example\.com/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Accept invitation' })).not.toBeInTheDocument();
  });

  test('an unverified account is told to verify its email', async () => {
    const user = userEvent.setup();
    setAccount({ status: 'signed-in', email: 'person@example.com', userId: 'user-1' });
    h.client.acceptInvite.mockRejectedValue(new ServiceError('email_not_verified', 403));
    renderPage();
    await user.click(await screen.findByRole('button', { name: 'Accept invitation' }));

    expect(
      await screen.findByText('Verify your email address to accept this invitation'),
    ).toBeInTheDocument();
  });

  test('a connection failure can be retried', async () => {
    const user = userEvent.setup();
    setAccount({ status: 'signed-in', email: 'person@example.com', userId: 'user-1' });
    h.client.acceptInvite
      .mockRejectedValueOnce(new ServiceError('offline'))
      .mockResolvedValueOnce(acceptedSite);
    renderPage();
    await user.click(await screen.findByRole('button', { name: 'Accept invitation' }));

    expect(await screen.findByText('You are offline.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Accept invitation' }));

    expect(await screen.findByText("You're now an editor of Harbour Cafe")).toBeInTheDocument();
  });

  test('an unreachable account check explains the problem and can be retried', async () => {
    const user = userEvent.setup();
    setAccount({ status: 'unreachable' });
    renderPage();

    expect(
      screen.getByText("We couldn't check your invitation. Check your connection and try again."),
    ).toBeInTheDocument();
    const before = h.refresh.mock.calls.length;
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(h.refresh.mock.calls.length).toBeGreaterThan(before);
  });

  test('a declined or vanished invitation through the page says it is no longer available', async () => {
    const user = userEvent.setup();
    setAccount({ status: 'signed-in', email: 'person@example.com', userId: 'user-1' });
    h.client.acceptInvite.mockRejectedValue(new ServiceError('not_found', 404));
    renderPage();
    await user.click(await screen.findByRole('button', { name: 'Accept invitation' }));

    expect(screen.getByRole('alert')).toBeInTheDocument();
  });
});
