import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { AuthError, setAuthClient, type AccountExport, type AuthClient } from '@/core/services/sync/authClient';
import { formatAccountDate } from '../accountDates';
import { EXPORT_POLL_MS, ExportSection } from '../ExportSection';
import { MAGIC_LINK_SENT } from '../ReauthPrompt';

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
    requestExport: vi.fn(async () => requested()),
    getExport: vi.fn(async () => null),
    deleteAccount: vi.fn(async () => ({ status: 'locked' as const, purgeAt: null })),
    restoreAccount: vi.fn(async () => {}),
    ...overrides,
  };
}

function requested(overrides: Partial<AccountExport> = {}): AccountExport {
  return {
    id: 'export-1',
    state: 'requested',
    readyAt: null,
    expiresAt: null,
    failureReason: null,
    ...overrides,
  };
}

function ready(overrides: Partial<AccountExport> = {}): AccountExport {
  return requested({
    state: 'ready',
    readyAt: '2026-12-14T00:00:00.000Z',
    expiresAt: '2026-12-21T00:00:00.000Z',
    ...overrides,
  });
}

function failed(failureReason: 'too_large' | 'error'): AccountExport {
  return requested({ state: 'failed', failureReason });
}

function renderSection() {
  return render(<ExportSection email="alex@example.com" />);
}

/** The render waits for the first `getExport` answer before asserting on the state. */
async function loaded() {
  const view = renderSection();
  await waitFor(() => expect(screen.queryByText('Checking your exports')).not.toBeInTheDocument());
  return view;
}

describe('ExportSection', () => {
  let auth: AuthClient;

  beforeEach(() => {
    auth = createAuthClient();
    setAuthClient(auth);
  });

  afterEach(() => {
    setAuthClient(null);
    vi.useRealTimers();
  });

  test('offers an export when there is none, and says one is being prepared after a request', async () => {
    const user = userEvent.setup();
    await loaded();

    expect(screen.getByRole('heading', { name: 'Your data' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Export my data' }));

    await waitFor(() => expect(auth.requestExport).toHaveBeenCalledTimes(1));
    expect(await screen.findByText('Preparing your export')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Export my data' })).not.toBeInTheDocument();
  });

  test('a ready export shows the download link and the expiry date', async () => {
    auth.getExport = vi.fn(async () => ready());
    await loaded();

    expect(screen.getByText('Your export is ready')).toBeInTheDocument();
    const link = screen.getByRole('link', { name: 'Download your export' });
    expect(link.getAttribute('href')).toContain('/v1/account/export/export-1/download');
    expect(link).toHaveAttribute('target', '_blank');
    expect(
      screen.getByText(`Download it before ${formatAccountDate('2026-12-21T00:00:00.000Z')}`),
    ).toBeInTheDocument();
    // Only a ready export offers the download.
    expect(screen.queryByRole('button', { name: 'Export my data' })).not.toBeInTheDocument();
  });

  test('an export that failed offers a retry, but one that is too large does not', async () => {
    const user = userEvent.setup();

    auth.getExport = vi.fn(async () => failed('error'));
    const first = await loaded();
    expect(screen.getByText('Export failed')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(auth.requestExport).toHaveBeenCalledTimes(1));
    first.unmount();

    auth.requestExport = vi.fn(async () => requested());
    auth.getExport = vi.fn(async () => failed('too_large'));
    await loaded();
    expect(screen.getByText('Export failed')).toBeInTheDocument();
    expect(
      screen.getByText('Your data is too large to export here. Contact support by email'),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Try again' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Export my data' })).not.toBeInTheDocument();
  });

  test('an expired export offers a fresh one', async () => {
    auth.getExport = vi.fn(async () => requested({ state: 'expired' }));
    await loaded();

    expect(screen.getByText('Export expired')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Export my data' })).toBeInTheDocument();
  });

  test('polls only while an export is requested, and stops on unmount', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const getExport = vi.fn(async () => requested());
    auth.getExport = getExport;
    const view = renderSection();
    await waitFor(() => expect(getExport).toHaveBeenCalledTimes(1));

    await act(async () => {
      await vi.advanceTimersByTimeAsync(EXPORT_POLL_MS * 2);
    });
    expect(getExport).toHaveBeenCalledTimes(3);

    const readyExport = vi.fn(async () => ready());
    auth.getExport = readyExport;
    await act(async () => {
      await vi.advanceTimersByTimeAsync(EXPORT_POLL_MS);
    });
    await waitFor(() => expect(screen.getByText('Your export is ready')).toBeInTheDocument());
    const callsWhenReady = readyExport.mock.calls.length;

    // Ready is final: nothing keeps asking the service.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(EXPORT_POLL_MS * 3);
    });
    expect(readyExport).toHaveBeenCalledTimes(callsWhenReady);

    // And a requested export stops polling when the section is gone.
    const secondGetExport = vi.fn(async () => requested());
    auth.getExport = secondGetExport;
    const second = renderSection();
    await waitFor(() => expect(secondGetExport).toHaveBeenCalledTimes(1));
    second.unmount();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(EXPORT_POLL_MS * 2);
    });
    expect(secondGetExport).toHaveBeenCalledTimes(1);

    view.unmount();
  });

  test('never asks for the next state while the previous request is still running', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const pending: Array<(value: AccountExport | null) => void> = [];
    const getExport = vi.fn(
      () =>
        new Promise<AccountExport | null>((resolve) => {
          pending.push(resolve);
        }),
    );
    auth.getExport = getExport;
    renderSection();

    await act(async () => {
      pending.shift()?.(requested());
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(screen.getByText('Preparing your export')).toBeInTheDocument();

    // The first poll starts and is still in flight when the next interval would have fired.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(EXPORT_POLL_MS);
    });
    expect(getExport).toHaveBeenCalledTimes(2);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(EXPORT_POLL_MS * 3);
    });
    expect(getExport).toHaveBeenCalledTimes(2);

    // Answering schedules the next poll from the answer, not from a fixed interval.
    await act(async () => {
      pending.shift()?.(requested());
      await vi.advanceTimersByTimeAsync(0);
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(EXPORT_POLL_MS);
    });
    expect(getExport).toHaveBeenCalledTimes(3);
  });

  test('stops polling when the session is gone instead of collecting 401s', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const getExport = vi
      .fn<() => Promise<AccountExport | null>>()
      .mockResolvedValueOnce(requested())
      .mockRejectedValue(new AuthError('unauthorized', 401));
    auth.getExport = getExport;
    renderSection();

    // Let the first answer land and the poll timer be scheduled before advancing to it.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(screen.getByText('Preparing your export')).toBeInTheDocument();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(EXPORT_POLL_MS);
    });
    expect(await screen.findByText('Sign in again to see your exports')).toBeInTheDocument();
    const callsAfterRefusal = getExport.mock.calls.length;

    await act(async () => {
      await vi.advanceTimersByTimeAsync(EXPORT_POLL_MS * 5);
    });
    expect(getExport).toHaveBeenCalledTimes(callsAfterRefusal);
  });

  test('an old session shows the sign-in-again prompt, which emails a link', async () => {
    const user = userEvent.setup();
    auth.requestExport = vi.fn(async () => {
      throw new AuthError('reauth_required');
    });
    auth.sendMagicLink = vi.fn(async () => {});
    await loaded();

    await user.click(screen.getByRole('button', { name: 'Export my data' }));

    expect(await screen.findByText('Sign in again to export your data')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Turnstile test token' }));
    await user.click(screen.getByRole('button', { name: 'Email me a sign-in link' }));

    await waitFor(() =>
      expect(auth.sendMagicLink).toHaveBeenCalledWith(
        expect.objectContaining({ email: 'alex@example.com', captchaToken: 'captcha-token' }),
      ),
    );
    expect(await screen.findByText(MAGIC_LINK_SENT)).toBeInTheDocument();
  });

  test('the daily limit says when another export is possible', async () => {
    const user = userEvent.setup();
    auth.requestExport = vi.fn(async () => {
      throw new AuthError('rate_limited');
    });
    await loaded();

    await user.click(screen.getByRole('button', { name: 'Export my data' }));

    expect(
      await screen.findByText('You can request another export in 24 hours'),
    ).toBeInTheDocument();
  });

  test('a load failure can be retried', async () => {
    const user = userEvent.setup();
    auth.getExport = vi
      .fn()
      .mockRejectedValueOnce(new AuthError('server'))
      .mockResolvedValueOnce(null);
    renderSection();

    expect(
      await screen.findByText('Sparktype had a problem. Try again.'),
    ).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Try again' }));

    expect(await screen.findByRole('button', { name: 'Export my data' })).toBeInTheDocument();
  });
});
