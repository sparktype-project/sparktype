import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import {
  AuthError,
  CAPTCHA_FAILED_MESSAGE,
  setAuthClient,
  type AuthAccount,
} from '@/core/services/sync/authClient';
import { formatAccountDate } from '@/features/sync/accountDates';
import { DELETE_PURGE_WARNING } from '@/features/sync/accountCopy';
import { buildAccountCallbackUrl } from '@/features/sync/signInReturn';
import AccountPage from '../AccountPage';

const { toastSuccess, toastWarning, forgetDeletedAccount } = vi.hoisted(() => ({
  toastSuccess: vi.fn(),
  toastWarning: vi.fn(),
  forgetDeletedAccount: vi.fn(async () => ({ ok: true, purgeFailed: [] as string[] })),
}));

vi.mock('sonner', () => ({
  toast: { success: toastSuccess, error: vi.fn(), warning: toastWarning },
}));

vi.mock('@/core/services/sync/accountStore', () => ({
  findUnsyncedCloudSites: vi.fn(async () => []),
  useAccountStore: { getState: () => ({ forgetDeletedAccount }) },
}));

vi.mock('@/features/sync/TurnstileWidget', () => ({
  TurnstileWidget: ({ onToken }: { onToken: (token: string | null) => void }) => (
    <button type="button" onClick={() => onToken('captcha-token')}>
      Turnstile test token
    </button>
  ),
}));

const auth = {
  signUp: vi.fn(),
  signIn: vi.fn(),
  sendMagicLink: vi.fn(),
  resendVerification: vi.fn(),
  changePassword: vi.fn(),
  addPassword: vi.fn(),
  revokeOtherSessions: vi.fn(),
  updateName: vi.fn(),
  getAccount: vi.fn(),
  acceptTerms: vi.fn(),
  setMarketing: vi.fn(),
  requestExport: vi.fn(),
  getExport: vi.fn(),
  deleteAccount: vi.fn(),
  restoreAccount: vi.fn(),
};

const BASE_ACCOUNT: AuthAccount = {
  email: 'alex@example.com',
  name: 'Alex',
  emailVerified: true,
  hasPassword: true,
  recentSignIn: true,
  termsAccepted: true,
  termsVersion: '2026-12-13',
  marketingSubscribed: false,
};

function renderPage() {
  render(
    <MemoryRouter>
      <AccountPage />
    </MemoryRouter>,
  );
}

async function loaded() {
  renderPage();
  expect(await screen.findByText('alex@example.com')).toBeInTheDocument();
  await waitFor(() =>
    expect(screen.getByRole('textbox', { name: 'Name' })).toHaveValue('Alex'),
  );
}

describe('AccountPage', () => {
  beforeEach(() => {
    for (const fn of Object.values(auth)) fn.mockReset();
    for (const fn of Object.values(auth)) fn.mockResolvedValue(undefined);
    auth.getAccount.mockResolvedValue(BASE_ACCOUNT);
    auth.getExport.mockResolvedValue(null);
    setAuthClient(auth);
    toastSuccess.mockClear();
    toastWarning.mockClear();
    forgetDeletedAccount.mockClear();
    forgetDeletedAccount.mockResolvedValue({ ok: true, purgeFailed: [] });
    auth.deleteAccount.mockResolvedValue({
      status: 'locked',
      purgeAt: '2026-12-28T10:00:00.000Z',
    });
  });

  afterEach(() => {
    setAuthClient(null);
    vi.useRealTimers();
    window.history.replaceState({}, '', '/');
  });

  test('shows the name, the verified email, the password action and this device', async () => {
    await loaded();

    expect(screen.getByRole('heading', { level: 1, name: 'Account' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 2, name: 'Name' })).toBeInTheDocument();
    await waitFor(() =>
      expect(screen.getByRole('textbox', { name: 'Name' })).toHaveValue('Alex'),
    );
    expect(screen.getByRole('button', { name: 'Save name' })).toBeDisabled();
    expect(screen.getByText('Verified')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Change password' })).toBeInTheDocument();
    expect(screen.getByText("You're signed in on this device")).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Sites' })).toHaveAttribute('href', '/');
  });

  test('saves a changed display name', async () => {
    auth.updateName.mockResolvedValue(undefined);
    const user = userEvent.setup();
    await loaded();

    const input = screen.getByRole('textbox', { name: 'Name' });
    await user.clear(input);
    await user.type(input, 'Alexandra');
    await user.click(screen.getByRole('button', { name: 'Save name' }));

    await waitFor(() => expect(auth.updateName).toHaveBeenCalledWith('Alexandra'));
    expect(toastSuccess).toHaveBeenCalledWith('Name saved');
  });

  test('an unverified email shows the tag and resends verification', async () => {
    auth.getAccount.mockResolvedValue({ ...BASE_ACCOUNT, emailVerified: false });
    auth.resendVerification.mockResolvedValue(undefined);
    const user = userEvent.setup();
    await loaded();

    expect(screen.getByText('Not verified')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Resend verification email' }));

    await waitFor(() =>
      expect(auth.resendVerification).toHaveBeenCalledWith({
        email: 'alex@example.com',
        callbackURL: window.location.origin,
      }),
    );
    expect(await screen.findByText('Verification email sent')).toBeInTheDocument();
  });

  test('the resend verification button counts down and is gated', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    auth.getAccount.mockResolvedValue({ ...BASE_ACCOUNT, emailVerified: false });
    auth.resendVerification.mockResolvedValue(undefined);
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime.bind(vi) });
    await loaded();

    await user.click(screen.getByRole('button', { name: 'Resend verification email' }));
    await waitFor(() => expect(auth.resendVerification).toHaveBeenCalledTimes(1));

    const cooling = screen.getByRole('button', { name: 'Resend verification email (60)' });
    expect(cooling).toBeDisabled();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(60_000);
    });
    expect(
      screen.getByRole('button', { name: 'Resend verification email' }),
    ).not.toBeDisabled();
  });

  test('changes a password with the current one', async () => {
    auth.changePassword.mockResolvedValue(undefined);
    const user = userEvent.setup();
    await loaded();

    await user.click(screen.getByRole('button', { name: 'Change password' }));
    expect(screen.getByLabelText('Current password')).toBeInTheDocument();
    expect(screen.getByText(/You'll be signed out on your other devices/)).toBeInTheDocument();

    await user.type(screen.getByLabelText('Current password'), 'old-password');
    await user.type(screen.getByLabelText('New password'), 'new-password');
    await user.click(screen.getByRole('button', { name: 'Save password' }));

    await waitFor(() =>
      expect(auth.changePassword).toHaveBeenCalledWith({
        currentPassword: 'old-password',
        newPassword: 'new-password',
      }),
    );
    expect(toastSuccess).toHaveBeenCalledWith('Password changed');
    expect(screen.getByRole('button', { name: 'Change password' })).toBeInTheDocument();
  });

  test('an account without a password adds one', async () => {
    auth.getAccount.mockResolvedValue({ ...BASE_ACCOUNT, hasPassword: false });
    auth.addPassword.mockResolvedValue(undefined);
    const user = userEvent.setup();
    await loaded();

    expect(screen.getByRole('button', { name: 'Add a password' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Add a password' }));

    expect(screen.queryByLabelText('Current password')).not.toBeInTheDocument();
    await user.type(screen.getByLabelText('New password'), 'longenough');
    await user.click(screen.getByRole('button', { name: 'Add password' }));

    await waitFor(() =>
      expect(auth.addPassword).toHaveBeenCalledWith({ newPassword: 'longenough' }),
    );
    expect(toastSuccess).toHaveBeenCalledWith('Password added');
    expect(await screen.findByRole('button', { name: 'Change password' })).toBeInTheDocument();
  });

  test('a weak new password is refused before the request', async () => {
    const user = userEvent.setup();
    await loaded();

    await user.click(screen.getByRole('button', { name: 'Change password' }));
    await user.type(screen.getByLabelText('Current password'), 'old-password');
    await user.type(screen.getByLabelText('New password'), 'short');
    await user.click(screen.getByRole('button', { name: 'Save password' }));

    expect(await screen.findByText('Use at least 10 characters')).toBeInTheDocument();
    expect(auth.changePassword).not.toHaveBeenCalled();
  });

  test('shows the captcha message when the password save is rejected by Turnstile', async () => {
    auth.changePassword.mockRejectedValue(new AuthError('captcha'));
    const user = userEvent.setup();
    await loaded();

    await user.click(screen.getByRole('button', { name: 'Change password' }));
    await user.type(screen.getByLabelText('Current password'), 'old-password');
    await user.type(screen.getByLabelText('New password'), 'new-password');
    await user.click(screen.getByRole('button', { name: 'Save password' }));

    expect(await screen.findByText(CAPTCHA_FAILED_MESSAGE)).toBeInTheDocument();
    // A captcha failure is not evidence of different server state, so it must not reload.
    expect(auth.getAccount).toHaveBeenCalledTimes(1);
  });

  test('an old session shows the reauth notice and offers an emailed link', async () => {
    auth.changePassword.mockRejectedValue(new AuthError('reauth_required'));
    auth.sendMagicLink.mockResolvedValue(undefined);
    const user = userEvent.setup();
    await loaded();

    await user.click(screen.getByRole('button', { name: 'Change password' }));
    await user.type(screen.getByLabelText('Current password'), 'old-password');
    await user.type(screen.getByLabelText('New password'), 'new-password');
    await user.click(screen.getByRole('button', { name: 'Save password' }));

    expect(await screen.findByText('Sign in again to change your password')).toBeInTheDocument();
    const link = screen.getByRole('button', { name: 'Email me a sign-in link' });
    expect(link).toHaveClass('bg-primary');

    await user.click(screen.getByRole('button', { name: 'Turnstile test token' }));
    await user.click(link);

    await waitFor(() =>
      expect(auth.sendMagicLink).toHaveBeenCalledWith(
        expect.objectContaining({
          email: 'alex@example.com',
          callbackURL: buildAccountCallbackUrl(window.location.origin),
          captchaToken: 'captcha-token',
        }),
      ),
    );
    expect(await screen.findByText(/We sent a sign-in link/)).toBeInTheDocument();
  });

  test('Forgot your current password? sets a new one without the current password when recent', async () => {
    const user = userEvent.setup();
    await loaded();

    await user.click(screen.getByRole('button', { name: 'Forgot your current password?' }));

    expect(screen.queryByLabelText('Current password')).not.toBeInTheDocument();
    await user.type(screen.getByLabelText('New password'), 'new-password-long');
    await user.click(screen.getByRole('button', { name: 'Save password' }));

    await waitFor(() =>
      expect(auth.addPassword).toHaveBeenCalledWith({ newPassword: 'new-password-long' }),
    );
    expect(auth.changePassword).not.toHaveBeenCalled();
    expect(toastSuccess).toHaveBeenCalledWith('Password changed');
  });

  test('an old session offers the reauth notice and keeps the forgot marker in its link', async () => {
    auth.getAccount.mockResolvedValue({ ...BASE_ACCOUNT, recentSignIn: false });
    auth.sendMagicLink.mockResolvedValue(undefined);
    const user = userEvent.setup();
    await loaded();

    await user.click(screen.getByRole('button', { name: 'Forgot your current password?' }));

    expect(await screen.findByText('Sign in again to change your password')).toBeInTheDocument();
    expect(screen.queryByLabelText('New password')).not.toBeInTheDocument();

    // The link waits for Turnstile, like the dialog's own buttons.
    const link = screen.getByRole('button', { name: 'Email me a sign-in link' });
    expect(link).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'Turnstile test token' }));
    expect(link).not.toBeDisabled();

    await user.click(link);
    await waitFor(() =>
      expect(auth.sendMagicLink).toHaveBeenCalledWith(
        expect.objectContaining({
          callbackURL: buildAccountCallbackUrl(window.location.origin, { forgot: true }),
        }),
      ),
    );
  });

  test('a missing recentSignIn is not treated as an old session', async () => {
    auth.getAccount.mockResolvedValue({ ...BASE_ACCOUNT, recentSignIn: undefined });
    const user = userEvent.setup();
    await loaded();

    await user.click(screen.getByRole('button', { name: 'Forgot your current password?' }));

    expect(await screen.findByLabelText('New password')).toBeInTheDocument();
    expect(screen.queryByText('Sign in again to change your password')).not.toBeInTheDocument();
  });

  test('a forgot-password marker reveals the new-password form once and is removed', async () => {
    window.history.replaceState({}, '', '/#/account?forgot=1');
    await loaded();

    expect(await screen.findByLabelText('New password')).toBeInTheDocument();
    expect(screen.queryByLabelText('Current password')).not.toBeInTheDocument();
    expect(window.location.hash).not.toContain('forgot=1');
  });

  test('a password save keeps an unsaved name edit', async () => {
    const user = userEvent.setup();
    await loaded();

    const nameInput = screen.getByRole('textbox', { name: 'Name' });
    await user.clear(nameInput);
    await user.type(nameInput, 'Alexandra');

    await user.click(screen.getByRole('button', { name: 'Change password' }));
    await user.type(screen.getByLabelText('Current password'), 'old-password');
    await user.type(screen.getByLabelText('New password'), 'new-password');
    await user.click(screen.getByRole('button', { name: 'Save password' }));

    await waitFor(() => expect(toastSuccess).toHaveBeenCalledWith('Password changed'));
    expect(nameInput).toHaveValue('Alexandra');
  });

  test('a failed password save reloads the account so the section matches the server', async () => {
    auth.changePassword.mockRejectedValue(new AuthError('server'));
    const user = userEvent.setup();
    await loaded();

    expect(auth.getAccount).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole('button', { name: 'Change password' }));
    await user.type(screen.getByLabelText('Current password'), 'old-password');
    await user.type(screen.getByLabelText('New password'), 'new-password');
    await user.click(screen.getByRole('button', { name: 'Save password' }));

    await waitFor(() => expect(auth.getAccount).toHaveBeenCalledTimes(2));
  });

  test('signs out the other devices and says so', async () => {
    auth.revokeOtherSessions.mockResolvedValue(undefined);
    const user = userEvent.setup();
    await loaded();

    await user.click(screen.getByRole('button', { name: 'Sign out other devices' }));

    await waitFor(() => expect(auth.revokeOtherSessions).toHaveBeenCalledTimes(1));
    expect(toastSuccess).toHaveBeenCalledWith('Signed out of your other devices');
  });

  test('offers a sign-in when the account request is unauthorized', async () => {
    auth.getAccount.mockRejectedValue(new AuthError('unauthorized'));
    renderPage();

    expect(await screen.findByText('Sign in to see your account.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Sign in' })).toBeInTheDocument();
  });

  test('the marketing switch saves a new choice and says so', async () => {
    auth.setMarketing.mockResolvedValue(undefined);
    const user = userEvent.setup();
    await loaded();

    expect(screen.getByRole('heading', { level: 2, name: 'Marketing' })).toBeInTheDocument();
    expect(screen.getByText(/Account and billing emails are separate and always sent/)).toBeInTheDocument();
    const toggle = screen.getByRole('switch', { name: 'Email me product news and tips' });
    expect(toggle).toHaveAttribute('aria-checked', 'false');

    await user.click(toggle);

    await waitFor(() => expect(auth.setMarketing).toHaveBeenCalledWith(true));
    expect(toggle).toHaveAttribute('aria-checked', 'true');
    expect(await screen.findByText('Saved')).toBeInTheDocument();
  });

  test('a failed marketing save puts the switch back and says so', async () => {
    auth.setMarketing.mockRejectedValue(new AuthError('server'));
    const user = userEvent.setup();
    await loaded();

    const toggle = screen.getByRole('switch', { name: 'Email me product news and tips' });
    await user.click(toggle);

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Sparktype had a problem. Try again.',
    );
    expect(toggle).toHaveAttribute('aria-checked', 'false');
  });

  test('offers the data export and the delete section under the account details', async () => {
    await loaded();

    expect(screen.getByRole('heading', { level: 2, name: 'Your data' })).toBeInTheDocument();
    expect(
      await screen.findByRole('button', { name: 'Export my data' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 2, name: 'Delete account' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Delete account' })).toBeInTheDocument();
  });

  test('deleting the account clears this device and names the purge date', async () => {
    const user = userEvent.setup();
    await loaded();

    await user.click(screen.getByRole('button', { name: 'Delete account' }));
    const dialog = await screen.findByRole('dialog');
    await user.type(
      within(dialog).getByLabelText('Type alex@example.com to confirm'),
      'alex@example.com',
    );
    await user.click(within(dialog).getByRole('button', { name: 'Delete my account' }));

    await waitFor(() => expect(auth.deleteAccount).toHaveBeenCalledWith('alex@example.com'));
    await waitFor(() => expect(forgetDeletedAccount).toHaveBeenCalledTimes(1));
    expect(
      await screen.findByText(
        `Your account is scheduled for deletion on ${formatAccountDate('2026-12-28T10:00:00.000Z')}`,
      ),
    ).toBeInTheDocument();
    expect(screen.getByText(/We sent a restore link to alex@example\.com/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Go to sites' })).toBeInTheDocument();
    expect(toastWarning).not.toHaveBeenCalled();
  });

  test('a second deletion request says where the earlier restore link went', async () => {
    const user = userEvent.setup();
    auth.deleteAccount.mockResolvedValue({
      status: 'already_pending',
      purgeAt: '2026-12-20T10:00:00.000Z',
    });
    await loaded();

    await user.click(screen.getByRole('button', { name: 'Delete account' }));
    const dialog = await screen.findByRole('dialog');
    await user.type(
      within(dialog).getByLabelText('Type alex@example.com to confirm'),
      'alex@example.com',
    );
    await user.click(within(dialog).getByRole('button', { name: 'Delete my account' }));

    expect(
      await screen.findByText(
        `Your account is scheduled for deletion on ${formatAccountDate('2026-12-20T10:00:00.000Z')}`,
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/Check your email for the restore link we sent earlier\./),
    ).toBeInTheDocument();
  });

  test('a cloud site that could not be removed is not hidden after deletion', async () => {
    const user = userEvent.setup();
    forgetDeletedAccount.mockResolvedValue({ ok: true, purgeFailed: ['site-1'] });
    await loaded();

    await user.click(screen.getByRole('button', { name: 'Delete account' }));
    const dialog = await screen.findByRole('dialog');
    await user.type(
      within(dialog).getByLabelText('Type alex@example.com to confirm'),
      'alex@example.com',
    );
    await user.click(within(dialog).getByRole('button', { name: 'Delete my account' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(DELETE_PURGE_WARNING);
    expect(toastWarning).toHaveBeenCalledWith(DELETE_PURGE_WARNING);
  });

  test('a failed load can be retried', async () => {
    auth.getAccount
      .mockRejectedValueOnce(new AuthError('server'))
      .mockResolvedValueOnce(BASE_ACCOUNT);
    const user = userEvent.setup();
    renderPage();

    expect(
      await screen.findByText('Sparktype had a problem. Try again.'),
    ).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Try again' }));

    expect(await screen.findByText('alex@example.com')).toBeInTheDocument();
  });
});
