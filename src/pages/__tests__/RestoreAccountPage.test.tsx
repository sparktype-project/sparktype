import { StrictMode } from 'react';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { AuthError, setAuthClient, type AuthClient } from '@/core/services/sync/authClient';
import RestoreAccountPage from '../RestoreAccountPage';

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
    deleteAccount: vi.fn(async () => ({ status: 'locked' as const, purgeAt: null })),
    restoreAccount: vi.fn(async () => {}),
    ...overrides,
  };
}

function renderPage(entry = '/restore?token=abc123') {
  return render(
    <MemoryRouter initialEntries={[entry]}>
      <RestoreAccountPage />
    </MemoryRouter>,
  );
}

describe('RestoreAccountPage', () => {
  let auth: AuthClient;

  beforeEach(() => {
    auth = createAuthClient();
    setAuthClient(auth);
    window.history.replaceState({}, '', '/');
  });

  afterEach(() => {
    setAuthClient(null);
    window.history.replaceState({}, '', '/');
  });

  test('posts the token once and says the account is restored', async () => {
    renderPage();

    await waitFor(() => expect(auth.restoreAccount).toHaveBeenCalledWith('abc123'));
    expect(await screen.findByText('Your account is restored')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Sign in' })).toHaveAttribute('href', '/account');
    expect(auth.restoreAccount).toHaveBeenCalledTimes(1);
  });

  test('posts the token once under StrictMode, which mounts effects twice', async () => {
    render(
      <StrictMode>
        <MemoryRouter initialEntries={['/restore?token=abc123']}>
          <RestoreAccountPage />
        </MemoryRouter>
      </StrictMode>,
    );

    await waitFor(() => expect(screen.getByText('Your account is restored')).toBeInTheDocument());
    expect(auth.restoreAccount).toHaveBeenCalledTimes(1);
  });

  test('shows the restoring state while the request is in flight', async () => {
    let finish!: () => void;
    auth.restoreAccount = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          finish = resolve;
        }),
    );
    renderPage();

    expect(screen.getByText('Restoring your account')).toBeInTheDocument();

    await act(async () => {
      finish();
    });
    expect(await screen.findByText('Your account is restored')).toBeInTheDocument();
  });

  test('takes the token out of the address bar and history as soon as it has it', async () => {
    window.history.replaceState({}, '', '/#/restore?token=secret-token');
    renderPage('/restore?token=secret-token');

    await waitFor(() => expect(auth.restoreAccount).toHaveBeenCalledWith('secret-token'));
    expect(await screen.findByText('Your account is restored')).toBeInTheDocument();

    // The token is a credential: it must not stay somewhere a screenshot, history entry or
    // forwarded address can leak it.
    expect(window.location.href).not.toContain('secret-token');
    expect(window.location.hash).toBe('#/restore');
  });

  test('a remount with the cleaned address does not post the token again', async () => {
    window.history.replaceState({}, '', '/#/restore?token=secret-token');
    const first = renderPage('/restore?token=secret-token');
    await waitFor(() => expect(screen.getByText('Your account is restored')).toBeInTheDocument());
    first.unmount();

    renderPage('/restore');

    expect(await screen.findByText('This link has no restore token')).toBeInTheDocument();
    expect(auth.restoreAccount).toHaveBeenCalledTimes(1);
  });

  test('a throttled restore says when to try again, not to check the connection', async () => {
    auth.restoreAccount = vi.fn(async () => {
      throw new AuthError('rate_limited', 429, { retryAfter: 60 });
    });
    renderPage();

    expect(
      await screen.findByText('Too many attempts. Try again in a minute'),
    ).toBeInTheDocument();
    expect(
      screen.queryByText("We couldn't restore your account. Check your connection and try again."),
    ).not.toBeInTheDocument();
  });

  test('the restored message is announced as a status', async () => {
    renderPage();

    const restored = await screen.findByText('Your account is restored');
    expect(restored.closest('[role="status"]')).not.toBeNull();
  });

  test('a used or expired link says so and offers nothing else', async () => {
    auth.restoreAccount = vi.fn(async () => {
      throw new AuthError('restore_gone');
    });
    renderPage();

    expect(
      await screen.findByText('This link has expired or was already used'),
    ).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Sign in' })).not.toBeInTheDocument();
  });

  test('a network failure can be tried again', async () => {
    const user = userEvent.setup();
    auth.restoreAccount = vi
      .fn()
      .mockRejectedValueOnce(new AuthError('offline'))
      .mockResolvedValueOnce(undefined);
    renderPage();

    expect(
      await screen.findByText("We couldn't restore your account. Check your connection and try again."),
    ).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Try again' }));

    expect(await screen.findByText('Your account is restored')).toBeInTheDocument();
  });

  test('a link without a token says the link is incomplete', async () => {
    renderPage('/restore');

    expect(await screen.findByText('This link has no restore token')).toBeInTheDocument();
    expect(auth.restoreAccount).not.toHaveBeenCalled();
  });

  test('reads a token from before the hash, before restoreLink moves it', async () => {
    window.history.replaceState({}, '', '/restore?token=from-search');
    render(
      <MemoryRouter initialEntries={['/']}>
        <RestoreAccountPage />
      </MemoryRouter>,
    );

    await waitFor(() => expect(auth.restoreAccount).toHaveBeenCalledWith('from-search'));
  });
});
