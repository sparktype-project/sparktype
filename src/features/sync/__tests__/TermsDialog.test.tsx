import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import {
  AuthError,
  setAuthClient,
  type AuthAccount,
  type AuthClient,
} from '@/core/services/sync/authClient';
import {
  initialAccountState,
  setAccountClientGetter,
  useAccountStore,
} from '@/core/services/sync/accountStore';
import { reportTermsNotAccepted } from '@/core/services/sync/termsGate';
import { TermsDialog, TermsDialogHost } from '../TermsDialog';

const ACCOUNT: AuthAccount = {
  email: 'alex@example.com',
  name: 'Alex',
  emailVerified: true,
  hasPassword: true,
  recentSignIn: true,
  termsAccepted: false,
  termsVersion: '2026-12-13',
  marketingSubscribed: false,
};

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
    getAccount: vi.fn(async () => ACCOUNT),
    acceptTerms: vi.fn(async () => {}),
    setMarketing: vi.fn(async () => {}),
    requestExport: vi.fn(async () => ({
      id: 'export-1',
      state: 'requested' as const,
      readyAt: null,
      expiresAt: null,
      failureReason: null,
    })),
    getExport: vi.fn(async () => null),
    deleteAccount: vi.fn(async () => ({ status: 'locked' as const, purgeAt: null })),
    restoreAccount: vi.fn(async () => {}),
    ...overrides,
  };
}

/** The store as a signed-in account that has not accepted the terms. */
function needTerms(overrides: Partial<typeof initialAccountState> = {}) {
  useAccountStore.setState({
    ...initialAccountState,
    status: 'signed-in',
    email: ACCOUNT.email,
    userId: 'user-1',
    termsAccepted: false,
    termsVersion: '2026-12-13',
    ...overrides,
  });
}

/** The account store's refresh reads this instead of the network. */
function useFakeAccountClient(getAccount: () => Promise<AuthAccount>) {
  setAccountClientGetter(() => ({
    me: vi.fn(async () => ({ id: 'user-1', email: ACCOUNT.email })),
    listSites: vi.fn(async () => []),
    getSite: vi.fn(async () => {
      throw new Error('getSite is not read by the terms dialog');
    }),
    getBilling: vi.fn(async () => {
      throw new Error('billing is not read by the terms dialog');
    }),
    signOut: vi.fn(async () => {}),
    getAccount: vi.fn(getAccount),
  }));
}

describe('TermsDialog', () => {
  let auth: AuthClient;

  beforeEach(() => {
    auth = createAuthClient();
    setAuthClient(auth);
    useAccountStore.setState({ ...initialAccountState });
    useFakeAccountClient(async () => ACCOUNT);
  });

  afterEach(() => {
    setAuthClient(null);
    setAccountClientGetter(null);
  });

  test('moves focus to Accept when it opens, not to the external link', () => {
    render(
      <TermsDialog open termsVersion="2026-12-13" onAccepted={vi.fn()} onDismiss={vi.fn()} />,
    );

    expect(screen.getByRole('button', { name: 'Accept and continue' })).toHaveFocus();
  });

  test('names the dialog, links the terms and accepts the version', async () => {
    const onAccepted = vi.fn();
    const user = userEvent.setup();
    render(
      <TermsDialog
        open
        termsVersion="2026-12-13"
        onAccepted={onAccepted}
        onDismiss={vi.fn()}
      />,
    );

    expect(screen.getByRole('heading', { name: 'Accept the updated terms' })).toBeInTheDocument();
    const terms = screen.getByRole('link', { name: 'terms' });
    expect(terms).toHaveAttribute('href', 'https://sparktype.org/terms');
    expect(terms).toHaveAttribute('target', '_blank');
    expect(terms).toHaveAttribute('rel', 'noopener noreferrer');
    expect(screen.getByRole('link', { name: 'privacy policy' })).toHaveAttribute(
      'href',
      'https://sparktype.org/privacy',
    );

    await user.click(screen.getByRole('button', { name: 'Accept and continue' }));

    await waitFor(() => expect(auth.acceptTerms).toHaveBeenCalledWith('2026-12-13'));
    expect(onAccepted).toHaveBeenCalledTimes(1);
  });

  test('a failed acceptance says so and stays open', async () => {
    vi.mocked(auth.acceptTerms).mockRejectedValueOnce(undefined);
    const onAccepted = vi.fn();
    const user = userEvent.setup();
    render(
      <TermsDialog
        open
        termsVersion="2026-12-13"
        onAccepted={onAccepted}
        onDismiss={vi.fn()}
      />,
    );

    await user.click(screen.getByRole('button', { name: 'Accept and continue' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      "We couldn't save your acceptance. Check your connection and try again.",
    );
    expect(onAccepted).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Accept and continue' })).not.toBeDisabled();
  });

  test('Not now dismisses without accepting anything', async () => {
    const onDismiss = vi.fn();
    const user = userEvent.setup();
    render(
      <TermsDialog
        open
        termsVersion="2026-12-13"
        onAccepted={vi.fn()}
        onDismiss={onDismiss}
      />,
    );

    await user.click(screen.getByRole('button', { name: 'Not now' }));

    expect(onDismiss).toHaveBeenCalledTimes(1);
    expect(auth.acceptTerms).not.toHaveBeenCalled();
  });
});

describe('TermsDialogHost', () => {
  let auth: AuthClient;

  beforeEach(() => {
    auth = createAuthClient();
    setAuthClient(auth);
    useAccountStore.setState({ ...initialAccountState });
    useFakeAccountClient(async () => ACCOUNT);
  });

  afterEach(() => {
    setAuthClient(null);
    setAccountClientGetter(null);
    vi.unstubAllGlobals();
  });

  test('refreshes the account summary when it opens, so Accept uses the current version', async () => {
    needTerms({ termsVersion: null });
    useFakeAccountClient(async () => ({ ...ACCOUNT, termsVersion: '2027-01-01' }));
    const user = userEvent.setup();
    render(<TermsDialogHost />);

    await waitFor(() =>
      expect(useAccountStore.getState().termsVersion).toBe('2027-01-01'),
    );
    await user.click(screen.getByRole('button', { name: 'Accept and continue' }));

    await waitFor(() => expect(auth.acceptTerms).toHaveBeenCalledWith('2027-01-01'));
  });

  test('keeps Accept disabled until the version to accept is known', async () => {
    // Let any refresh an earlier test started settle before this test replaces the client.
    await useAccountStore.getState().refresh();
    needTerms({ termsVersion: null });
    // The refresh has not answered yet: the dialog must not offer to accept an unknown version.
    let release!: (summary: AuthAccount) => void;
    useFakeAccountClient(
      () =>
        new Promise<AuthAccount>((resolve) => {
          release = resolve;
        }),
    );
    render(<TermsDialogHost />);

    await waitFor(() => expect(typeof release).toBe('function'));
    expect(screen.getByRole('button', { name: 'Accept and continue' })).toBeDisabled();

    // Let the request finish so it cannot outlive the test and hold the next refresh.
    await act(async () => {
      release(ACCOUNT);
    });
  });

  test('a stale version shows the service message, refreshes, then accepts the current one', async () => {
    // Let any refresh an earlier test started settle before this test replaces the client.
    await useAccountStore.getState().refresh();
    needTerms({ termsVersion: '2026-12-13', marketingSubscribed: null });
    const stale = { ...ACCOUNT, termsVersion: '2027-01-01' };
    const getAccount = vi
      .fn<() => Promise<AuthAccount>>()
      .mockResolvedValueOnce({ ...ACCOUNT, termsVersion: '2026-12-13' })
      .mockResolvedValue(stale);
    useFakeAccountClient(getAccount);
    vi.mocked(auth.acceptTerms)
      .mockRejectedValueOnce(
        new AuthError('invalid', 422, {
          message: 'The current terms version is 2027-01-01.',
        }),
      )
      .mockResolvedValue(undefined);

    const user = userEvent.setup();
    render(<TermsDialogHost />);

    // Wait for the refresh that the open started to land, so the failure's refresh is its own.
    await waitFor(() => expect(getAccount).toHaveBeenCalledTimes(1));
    await waitFor(() =>
      expect(useAccountStore.getState().marketingSubscribed).toBe(false),
    );

    await user.click(screen.getByRole('button', { name: 'Accept and continue' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'The current terms version is 2027-01-01.',
    );
    await waitFor(() => expect(useAccountStore.getState().termsVersion).toBe('2027-01-01'));

    await user.click(screen.getByRole('button', { name: 'Accept and continue' }));

    await waitFor(() => expect(auth.acceptTerms).toHaveBeenLastCalledWith('2027-01-01'));
    expect(useAccountStore.getState().termsAccepted).toBe(true);
  });

  test('shows when the account has not accepted the terms', () => {
    needTerms();
    render(<TermsDialogHost />);

    expect(screen.getByRole('heading', { name: 'Accept the updated terms' })).toBeInTheDocument();
  });

  test('stays closed when the terms are accepted or the person is signed out', () => {
    useAccountStore.setState({
      ...initialAccountState,
      status: 'signed-in',
      termsAccepted: true,
      termsVersion: '2026-12-13',
    });
    const { rerender } = render(<TermsDialogHost />);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    useAccountStore.setState({ ...initialAccountState, status: 'signed-out' });
    rerender(<TermsDialogHost />);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  test('accepting records it and closes the dialog', async () => {
    needTerms();
    const user = userEvent.setup();
    render(<TermsDialogHost />);

    await user.click(screen.getByRole('button', { name: 'Accept and continue' }));

    await waitFor(() =>
      expect(screen.queryByRole('heading', { name: 'Accept the updated terms' })).toBeNull(),
    );
    expect(auth.acceptTerms).toHaveBeenCalledWith('2026-12-13');
    expect(useAccountStore.getState().termsAccepted).toBe(true);
  });

  test('a refusal from a cloud action the person started opens the dialog', async () => {
    // Signed in with the terms accepted: only the refusal can open the dialog.
    useAccountStore.setState({
      ...initialAccountState,
      status: 'signed-in',
      termsAccepted: true,
      termsVersion: '2026-12-13',
    });
    render(<TermsDialogHost />);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    act(() => {
      reportTermsNotAccepted();
    });

    expect(
      await screen.findByRole('heading', { name: 'Accept the updated terms' }),
    ).toBeInTheDocument();
    expect(useAccountStore.getState().termsAccepted).toBe(false);
  });

  test('a background refusal leaves a dismissed dialog closed', async () => {
    needTerms();
    const user = userEvent.setup();
    render(<TermsDialogHost />);

    await user.click(screen.getByRole('button', { name: 'Not now' }));
    await waitFor(() =>
      expect(screen.queryByRole('heading', { name: 'Accept the updated terms' })).toBeNull(),
    );

    // The sync engine retries a local edit's push and is refused: no dialog, no interruption.
    act(() => {
      reportTermsNotAccepted('background');
    });

    await waitFor(() => expect(useAccountStore.getState().termsAccepted).toBe(false));
    expect(screen.queryByRole('heading', { name: 'Accept the updated terms' })).toBeNull();
  });

  test('a refusal during a cloud action the person started opens a dismissed dialog again', async () => {
    needTerms();
    const user = userEvent.setup();
    render(<TermsDialogHost />);

    await user.click(screen.getByRole('button', { name: 'Not now' }));
    await waitFor(() =>
      expect(screen.queryByRole('heading', { name: 'Accept the updated terms' })).toBeNull(),
    );

    act(() => {
      reportTermsNotAccepted();
    });

    expect(
      await screen.findByRole('heading', { name: 'Accept the updated terms' }),
    ).toBeInTheDocument();
  });

  test('a dismissed dialog opens again on the next refused cloud call', async () => {
    needTerms();
    const user = userEvent.setup();
    render(<TermsDialogHost />);

    await user.click(screen.getByRole('button', { name: 'Not now' }));
    await waitFor(() =>
      expect(screen.queryByRole('heading', { name: 'Accept the updated terms' })).toBeNull(),
    );

    act(() => {
      useAccountStore.getState().markTermsRequired();
    });

    expect(
      await screen.findByRole('heading', { name: 'Accept the updated terms' }),
    ).toBeInTheDocument();
  });

  test('dismissing leaves a local site usable', async () => {
    needTerms();

    function Harness() {
      return (
        <>
          <TermsDialogHost />
          <label>
            Local site
            <input aria-label="Local site name" />
          </label>
        </>
      );
    }

    const user = userEvent.setup();
    render(<Harness />);

    await user.click(screen.getByRole('button', { name: 'Not now' }));
    await waitFor(() =>
      expect(screen.queryByRole('heading', { name: 'Accept the updated terms' })).toBeNull(),
    );

    // The local site is still there and editable: the terms gate is not a route block.
    const localName = screen.getByRole('textbox', { name: 'Local site name' });
    await user.type(localName, 'Harbour cafe');
    expect(localName).toHaveValue('Harbour cafe');
  });
});
