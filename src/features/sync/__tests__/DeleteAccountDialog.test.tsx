import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { AuthError, setAuthClient, type AuthClient } from '@/core/services/sync/authClient';
import type { UnsyncedSite } from '@/core/services/sync/accountStore';
import { DeleteAccountDialog, RETENTION_NOTICE } from '../DeleteAccountDialog';

const { findUnsyncedMock, syncNowMock } = vi.hoisted(() => ({
  findUnsyncedMock: vi.fn(async (): Promise<UnsyncedSite[]> => []),
  syncNowMock: vi.fn(async () => {}),
}));

vi.mock('@/core/services/sync/accountStore', () => ({
  findUnsyncedCloudSites: findUnsyncedMock,
}));

vi.mock('../engineInstance', () => ({
  getSyncEngine: () => ({ syncNow: syncNowMock }),
  getServiceBaseUrl: () => 'http://service.test',
}));

vi.mock('../TurnstileWidget', () => ({
  TurnstileWidget: ({ onToken }: { onToken: (token: string | null) => void }) => (
    <button type="button" onClick={() => onToken('captcha-token')}>
      Turnstile test token
    </button>
  ),
}));

function createAuthClient(overrides: Partial<AuthClient> = {}): AuthClient {
  return {
    signUp: vi.fn(async () => {}),
    signIn: vi.fn(async () => {}),
    sendMagicLink: vi.fn(async () => {}),
    resendVerification: vi.fn(async () => {}),
    changePassword: vi.fn(async () => {}),
    addPassword: vi.fn(async () => {}),
    revokeOtherSessions: vi.fn(async () => {}),
    updateName: vi.fn(async () => {}),
    getAccount: vi.fn(async () => {
      throw new Error('not used');
    }),
    acceptTerms: vi.fn(async () => {}),
    setMarketing: vi.fn(async () => {}),
    requestExport: vi.fn(async () => {
      throw new Error('not used');
    }),
    getExport: vi.fn(async () => null),
    deleteAccount: vi.fn(async () => ({ status: 'locked' as const, purgeAt: '2026-12-28T00:00:00.000Z' })),
    restoreAccount: vi.fn(async () => {}),
    ...overrides,
  };
}

const EMAIL = 'alex@example.com';

function renderDialog(onDeleted = vi.fn()) {
  render(
    <DeleteAccountDialog
      open
      onOpenChange={vi.fn()}
      email={EMAIL}
      onDeleted={onDeleted}
    />,
  );
  return { onDeleted };
}

function confirmButton() {
  return screen.getByRole('button', { name: 'Delete my account' });
}

async function typeEmail(value: string, user = userEvent.setup()) {
  await user.type(screen.getByLabelText(`Type ${EMAIL} to confirm`), value);
  return user;
}

describe('DeleteAccountDialog', () => {
  let auth: AuthClient;

  beforeEach(() => {
    auth = createAuthClient();
    setAuthClient(auth);
    findUnsyncedMock.mockReset();
    findUnsyncedMock.mockResolvedValue([]);
    syncNowMock.mockReset();
    syncNowMock.mockResolvedValue(undefined);
  });

  afterEach(() => {
    setAuthClient(null);
  });

  test('states what deletion does and keeps the button disabled until the address is typed', async () => {
    const user = userEvent.setup();
    renderDialog();

    expect(screen.getByRole('heading', { name: 'Delete account' })).toBeInTheDocument();
    expect(screen.getByText(RETENTION_NOTICE)).toBeInTheDocument();
    expect(confirmButton()).toBeDisabled();

    await typeEmail('alex@example', user);
    expect(confirmButton()).toBeDisabled();

    await user.clear(screen.getByLabelText(`Type ${EMAIL} to confirm`));
    await typeEmail('  ALEX@Example.com  ', user);
    expect(confirmButton()).not.toBeDisabled();

    // Nothing was sent while the address did not match.
    expect(auth.deleteAccount).not.toHaveBeenCalled();
  });

  test('deletes the account with the typed address and hands the page the local cleanup', async () => {
    const user = userEvent.setup();
    const { onDeleted } = renderDialog();
    await typeEmail(EMAIL, user);

    await user.click(confirmButton());

    await waitFor(() => expect(auth.deleteAccount).toHaveBeenCalledWith(EMAIL));
    await waitFor(() => expect(onDeleted).toHaveBeenCalledTimes(1));
  });

  test('an old session asks the person to sign in again instead of deleting', async () => {
    const user = userEvent.setup();
    auth.deleteAccount = vi.fn(async () => {
      throw new AuthError('reauth_required');
    });
    auth.sendMagicLink = vi.fn(async () => {});
    const { onDeleted } = renderDialog();
    await typeEmail(EMAIL, user);

    await user.click(confirmButton());

    expect(await screen.findByText('Sign in again to delete your account')).toBeInTheDocument();
    expect(onDeleted).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: 'Turnstile test token' }));
    await user.click(screen.getByRole('button', { name: 'Email me a sign-in link' }));
    await waitFor(() => expect(auth.sendMagicLink).toHaveBeenCalledTimes(1));
  });

  test('a staff account is told deletion is not available here', async () => {
    const user = userEvent.setup();
    auth.deleteAccount = vi.fn(async () => {
      throw new AuthError('staff_cannot_delete');
    });
    const { onDeleted } = renderDialog();
    await typeEmail(EMAIL, user);

    await user.click(confirmButton());

    expect(
      await screen.findByText('Staff accounts cannot be deleted from here'),
    ).toBeInTheDocument();
    expect(onDeleted).not.toHaveBeenCalled();
  });

  test('unsynced sites stop the deletion and open the sign-out dialog', async () => {
    const user = userEvent.setup();
    findUnsyncedMock.mockResolvedValue([{ siteId: 'site-1', name: 'Harbour cafe' }]);
    const { onDeleted } = renderDialog();
    await typeEmail(EMAIL, user);

    await user.click(confirmButton());

    expect(
      await screen.findByText(/1 site has changes that haven't synced\./),
    ).toBeInTheDocument();
    expect(screen.getByText('Harbour cafe')).toBeInTheDocument();
    expect(auth.deleteAccount).not.toHaveBeenCalled();
    expect(onDeleted).not.toHaveBeenCalled();
  });

  test('syncing first lets the deletion continue with no work lost', async () => {
    const user = userEvent.setup();
    findUnsyncedMock
      .mockResolvedValueOnce([{ siteId: 'site-1', name: 'Harbour cafe' }])
      .mockResolvedValueOnce([]);
    const { onDeleted } = renderDialog();
    await typeEmail(EMAIL, user);
    await user.click(confirmButton());

    await user.click(await screen.findByRole('button', { name: 'Sync now' }));

    await waitFor(() => expect(syncNowMock).toHaveBeenCalledWith('site-1'));
    await waitFor(() => expect(auth.deleteAccount).toHaveBeenCalledWith(EMAIL));
    await waitFor(() => expect(onDeleted).toHaveBeenCalledTimes(1));
  });

  test('cancelling the unsynced dialog goes back without deleting', async () => {
    const user = userEvent.setup();
    findUnsyncedMock.mockResolvedValue([{ siteId: 'site-1', name: 'Harbour cafe' }]);
    renderDialog();
    await typeEmail(EMAIL, user);
    await user.click(confirmButton());

    await user.click(await screen.findByRole('button', { name: 'Cancel' }));

    expect(await screen.findByRole('heading', { name: 'Delete account' })).toBeInTheDocument();
    expect(auth.deleteAccount).not.toHaveBeenCalled();
  });
});
