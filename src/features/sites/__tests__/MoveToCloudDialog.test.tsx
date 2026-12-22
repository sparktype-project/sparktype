import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ComponentProps } from 'react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { ServiceError } from '@/core/services/sync/serviceClient';
import type { BillingSummary } from '@/core/services/sync/serviceClient';
import { initialAccountState, useAccountStore } from '@/core/services/sync/accountStore';
import { defaultBillingSummary } from '@/core/services/sync/__tests__/fakeServiceClient';
import { rememberIntent, SIGN_IN_INTENT_STORAGE_KEY } from '@/features/sync/signInIntent';
import { MoveToCloudDialog } from '../MoveToCloudDialog';

vi.mock('@/features/sync/TurnstileWidget', () => ({
  TurnstileWidget: ({ onToken }: { onToken: (token: string | null) => void }) => (
    <button type="button" onClick={() => onToken('captcha-token')}>
      Turnstile test token
    </button>
  ),
}));

const publicConfig = vi.hoisted(() => ({ signUp: 'open' as 'open' | 'invite' }));
vi.mock('@/core/services/sync/usePublicConfig', () => ({
  usePublicConfig: () => ({ signUp: publicConfig.signUp }),
}));

const {
  checkSlugMock,
  startCheckoutMock,
  getBillingMock,
  connectMock,
  onOpenChangeMock,
  onOpenSiteMock,
  onTakeOnlineMock,
  onFixBillingMock,
  onNavigateMock,
} = vi.hoisted(() => ({
  checkSlugMock: vi.fn(),
  startCheckoutMock: vi.fn(),
  getBillingMock: vi.fn(),
  connectMock: vi.fn(),
  onOpenChangeMock: vi.fn(),
  onOpenSiteMock: vi.fn(),
  onTakeOnlineMock: vi.fn(),
  onFixBillingMock: vi.fn(),
  onNavigateMock: vi.fn(),
}));

vi.mock('@/features/sync/engineInstance', () => ({
  getServiceClient: () => ({
    checkSlug: checkSlugMock,
    startCheckout: startCheckoutMock,
    getBilling: getBillingMock,
  }),
  getSyncEngine: () => ({ connect: connectMock }),
  getServiceBaseUrl: () => 'http://service.test',
  setDevToken: vi.fn(),
}));

function billing(overrides: Partial<BillingSummary> = {}): BillingSummary {
  return { ...defaultBillingSummary(), ...overrides };
}

const site = { id: 'local-1', name: 'Harbour café' };

function renderDialog(props: Partial<ComponentProps<typeof MoveToCloudDialog>> = {}) {
  return render(
    <MoveToCloudDialog
      open
      onOpenChange={onOpenChangeMock}
      site={site}
      onOpenSite={onOpenSiteMock}
      onTakeOnline={onTakeOnlineMock}
      onFixBilling={onFixBillingMock}
      onNavigate={onNavigateMock}
      {...props}
    />,
  );
}

function signedIn(overrides: Partial<BillingSummary> = {}) {
  useAccountStore.setState({
    ...initialAccountState,
    status: 'signed-in',
    billing: billing(overrides),
    remoteSites: [],
  });

}

function storedIntent() {
  const raw = localStorage.getItem(SIGN_IN_INTENT_STORAGE_KEY);
  return raw ? JSON.parse(raw).intent : null;
}

function spyAccountStore() {
  return {
    refresh: vi.spyOn(useAccountStore.getState(), 'refresh').mockResolvedValue(undefined),
    refreshRemoteSites: vi
      .spyOn(useAccountStore.getState(), 'refreshRemoteSites')
      .mockResolvedValue(undefined),
  };
}

async function moveWithMockedProgress(
  progress: Array<{ done: number; total: number }> = [],
): Promise<{
  user: ReturnType<typeof userEvent.setup>;
  report: (next: { done: number; total: number }) => void;
  finish: () => void;
  fail: (error: unknown) => void;
}> {
  let report: (next: { done: number; total: number }) => void = () => {};
  let finish: () => void = () => {};
  let fail: (error: unknown) => void = () => {};

  connectMock.mockImplementation(
    (
      _siteId: string,
      options: { onProgress?: (next: { done: number; total: number }) => void },
    ) =>
      new Promise<void>((resolve, reject) => {
        report = (next) => options.onProgress?.(next);
        finish = resolve;
        fail = reject;
      }),
  );

  const user = userEvent.setup();
  renderDialog();
  expect(await screen.findByText(/is available/)).toBeInTheDocument();

  await user.click(screen.getByRole('button', { name: 'Move to Sparktype Cloud' }));
  expect(screen.getByRole('progressbar')).toBeInTheDocument();
  progress.length = 0;

  return { user, report, finish, fail };
}

describe('MoveToCloudDialog', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  beforeEach(() => {
    checkSlugMock.mockReset();
    startCheckoutMock.mockReset();
    getBillingMock.mockReset();
    connectMock.mockReset();
    onOpenChangeMock.mockReset();
    onOpenSiteMock.mockReset();
    onTakeOnlineMock.mockReset();
    onFixBillingMock.mockReset();
    onNavigateMock.mockReset();

    checkSlugMock.mockResolvedValue({ available: true });
    startCheckoutMock.mockResolvedValue({ url: 'https://checkout.test/session' });
    getBillingMock.mockResolvedValue(billing());
    connectMock.mockResolvedValue(undefined);

    signedIn();
    publicConfig.signUp = 'open';
    localStorage.clear();
  });

  test('asks for an address, prefilled from the name', async () => {
    renderDialog();

    expect(
      screen.getByRole('heading', { name: 'Move Harbour café to Sparktype Cloud' }),
    ).toBeInTheDocument();
    expect(screen.getByText('It stays on this device and starts syncing.')).toBeInTheDocument();
    expect(screen.getByLabelText('Address')).toHaveValue('harbour-cafe');

    const primary = screen.getByRole('button', { name: 'Move to Sparktype Cloud' });
    expect(primary).toBeDisabled();

    expect(await screen.findByText(/harbour-cafe\.sparktype\.site is available/)).toBeInTheDocument();
    expect(primary).toBeEnabled();
  });

  test('the address is editable before moving', async () => {
    const user = userEvent.setup();
    renderDialog();

    const address = screen.getByLabelText('Address');
    await user.clear(address);
    await user.type(address, 'harbour');

    expect(address).toHaveValue('harbour');
    expect(await screen.findByText(/harbour\.sparktype\.site is available/)).toBeInTheDocument();
  });

  test('signed out asks to sign in and keeps the intent', async () => {
    useAccountStore.setState({
      ...initialAccountState,
      status: 'signed-out',
      billing: null,
      remoteSites: null,
    });
    const user = userEvent.setup();
    renderDialog();

    await user.click(screen.getByRole('button', { name: 'Move to Sparktype Cloud' }));

    expect(
      await screen.findByRole('heading', { name: 'Sign in' }),
    ).toBeInTheDocument();
    expect(storedIntent()).toEqual({
      type: 'move-to-cloud',
      localSiteId: 'local-1',
      slug: 'harbour-cafe',
    });
    expect(connectMock).not.toHaveBeenCalled();
  });

  test('a person who never subscribed is sent to payment first', async () => {
    signedIn({ enforced: true, state: 'none' });
    const user = userEvent.setup();
    renderDialog();

    expect(await screen.findByText(/is available/)).toBeInTheDocument();
    expect(screen.getByText(/You'll pay on the next screen/)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Continue to payment' }));

    await waitFor(() =>
      expect(startCheckoutMock).toHaveBeenCalledWith({
        returnTo: `${window.location.origin}/#/?sparktype_checkout=return`,
      }),
    );
    expect(onNavigateMock).toHaveBeenCalledWith('https://checkout.test/session');
    expect(storedIntent()).toEqual({
      type: 'move-to-cloud',
      localSiteId: 'local-1',
      slug: 'harbour-cafe',
    });
    expect(connectMock).not.toHaveBeenCalled();
  });

  test('the site limit replaces the address with a notice', () => {
    useAccountStore.setState({
      ...initialAccountState,
      status: 'signed-in',
      billing: billing({ limits: { ...billing().limits, maxSites: 10 } }),
      remoteSites: Array.from({ length: 10 }, (_, index) => ({
        id: `remote-${index}`,
        name: `Site ${index}`,
        slug: `site-${index}`,
        currentRevision: 1,
        liveRevision: 1,
        online: false,
        onlineAt: null,
        createdAt: '2026-12-01T10:00:00Z',
        updatedAt: '2026-12-01T10:00:00Z',
        url: `https://site-${index}.sparktype.site`,
        role: 'owner' as const,
      })),
    });

    renderDialog();

    expect(screen.getByText('All 10 cloud sites used.')).toBeInTheDocument();
    expect(
      screen.getByText('Delete a cloud site you no longer need to make room for a new one.'),
    ).toBeInTheDocument();
    expect(screen.queryByLabelText('Address')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Close' })).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Move to Sparktype Cloud' }),
    ).not.toBeInTheDocument();
  });

  test('a suspended account offers fixing billing', async () => {
    signedIn({ enforced: true, state: 'suspended' });
    const user = userEvent.setup();
    renderDialog();

    expect(screen.getByRole('heading', { name: 'Payment needed' })).toBeInTheDocument();
    expect(
      screen.getByText('Your sites are offline. Fix your billing to create or move cloud sites.'),
    ).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Fix billing' }));
    expect(onFixBillingMock).toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: 'Close' }));
    expect(onOpenChangeMock).toHaveBeenCalledWith(false);
  });

  test('uploads with real progress and cannot be dismissed meanwhile', async () => {
    const { report, finish } = await moveWithMockedProgress();

    expect(screen.getByRole('heading', { name: 'Moving Harbour café' })).toBeInTheDocument();
    expect(
      screen.getByText("Uploading your site. Keep this tab open until it's done."),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Close' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Cancel' })).not.toBeInTheDocument();

    act(() => {
      report({ done: 2, total: 5 });
    });

    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuetext', '2 of 5 files');
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '2');
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuemax', '5');

    fireEvent.keyDown(document, { key: 'Escape', code: 'Escape' });
    fireEvent.pointerDown(document.body);

    expect(screen.getByRole('heading', { name: 'Moving Harbour café' })).toBeInTheDocument();
    expect(onOpenChangeMock).not.toHaveBeenCalledWith(false);

    await act(async () => {
      finish();
    });

    expect(
      await screen.findByRole('heading', { name: 'Harbour café is on Sparktype Cloud' }),
    ).toBeInTheDocument();
    expect(connectMock).toHaveBeenCalledWith(
      'local-1',
      expect.objectContaining({ slug: 'harbour-cafe' }),
    );
  });

  test('done shows the address and offers Done and Open', async () => {
    connectMock.mockResolvedValue(undefined);
    const user = userEvent.setup();
    renderDialog();

    expect(await screen.findByText(/is available/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Move to Sparktype Cloud' }));

    expect(
      await screen.findByRole('heading', { name: 'Harbour café is on Sparktype Cloud' }),
    ).toBeInTheDocument();
    expect(screen.queryByText(/stays offline/)).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Edit site' }));
    expect(onOpenSiteMock).toHaveBeenCalledWith('local-1');
    expect(onOpenChangeMock).toHaveBeenCalledWith(false);
  });

  test('Done closes the dialog', async () => {
    connectMock.mockResolvedValue(undefined);
    const user = userEvent.setup();
    renderDialog();

    expect(await screen.findByText(/is available/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Move to Sparktype Cloud' }));
    await screen.findByRole('heading', { name: 'Harbour café is on Sparktype Cloud' });

    await user.click(screen.getByRole('button', { name: 'Go live' }));
    expect(onTakeOnlineMock).toHaveBeenCalledWith('local-1');
    expect(onOpenChangeMock).toHaveBeenCalledWith(false);
  });

  test('the finished state has no description, only what to do next', async () => {
    connectMock.mockResolvedValue(undefined);
    const user = userEvent.setup();
    renderDialog();

    expect(await screen.findByText(/is available/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Move to Sparktype Cloud' }));
    await screen.findByRole('heading', { name: 'Harbour café is on Sparktype Cloud' });

    expect(screen.getByRole('button', { name: 'Edit site' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Go live' })).toBeInTheDocument();
    expect(screen.queryByText(/syncs across/)).not.toBeInTheDocument();
  });

  test('a failed upload says how far it got and can be retried', async () => {
    connectMock
      .mockImplementationOnce(
        async (
          _siteId: string,
          options: { onProgress?: (next: { done: number; total: number }) => void },
        ) => {
          options.onProgress?.({ done: 3, total: 7 });
          throw new ServiceError('server', 500);
        },
      )
      .mockResolvedValueOnce(undefined);
    const user = userEvent.setup();
    renderDialog();

    expect(await screen.findByText(/is available/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Move to Sparktype Cloud' }));

    expect(
      await screen.findByRole('heading', { name: "Couldn't move Harbour café" }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        'The upload stopped at 3 of 7 files. Harbour café is still on this device and nothing was lost. Check your connection and try again.',
      ),
    ).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Try again' }));

    expect(
      await screen.findByRole('heading', { name: 'Harbour café is on Sparktype Cloud' }),
    ).toBeInTheDocument();
    expect(connectMock).toHaveBeenCalledTimes(2);
  });

  test('a taken address returns to the field with the suggestion', async () => {
    connectMock.mockRejectedValue(
      new ServiceError('slug_taken', 409, { suggestion: 'harbour-cafe-2' }),
    );
    const user = userEvent.setup();
    renderDialog();

    expect(await screen.findByText(/is available/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Move to Sparktype Cloud' }));

    expect(
      await screen.findByRole('heading', { name: 'Move Harbour café to Sparktype Cloud' }),
    ).toBeInTheDocument();
    expect(await screen.findByText(/is taken/)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'harbour-cafe-2' }));
    expect(screen.getByLabelText('Address')).toHaveValue('harbour-cafe-2');
  });

  test('site_limit_reached shows the site limit notice', async () => {
    connectMock.mockRejectedValue(new ServiceError('site_limit_reached', 402));
    const user = userEvent.setup();
    renderDialog();

    expect(await screen.findByText(/is available/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Move to Sparktype Cloud' }));

    expect(await screen.findByText('All 10 cloud sites used.')).toBeInTheDocument();
  });

  test('payment_required returns to the address step as a payment first move', async () => {
    connectMock.mockRejectedValue(new ServiceError('payment_required', 402));
    const user = userEvent.setup();
    renderDialog();

    expect(await screen.findByText(/is available/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Move to Sparktype Cloud' }));

    expect(
      await screen.findByRole('button', { name: 'Continue to payment' }),
    ).toBeInTheDocument();
    expect(screen.getByText(/You'll pay on the next screen/)).toBeInTheDocument();
    expect(screen.getByLabelText('Address')).toHaveValue('harbour-cafe');
  });

  test('suspended shows the payment notice', async () => {
    connectMock.mockRejectedValue(new ServiceError('suspended', 403));
    const user = userEvent.setup();
    renderDialog();

    expect(await screen.findByText(/is available/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Move to Sparktype Cloud' }));

    expect(await screen.findByRole('heading', { name: 'Payment needed' })).toBeInTheDocument();
  });

  test('cloud_sites_not_allowed explains the block and leaves the site on this device', async () => {
    connectMock.mockRejectedValue(new ServiceError('cloud_sites_not_allowed', 403));
    const user = userEvent.setup();
    renderDialog();

    expect(await screen.findByText(/is available/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Move to Sparktype Cloud' }));

    expect(
      await screen.findByRole('heading', {
        name: "Cloud sites aren't available on this account yet",
      }),
    ).toBeInTheDocument();
    expect(
      screen.getByText('This site stays on this device. You can keep working on it here.'),
    ).toBeInTheDocument();
    expect(screen.queryByLabelText('Address')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Move to Sparktype Cloud' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Close' }));
    expect(onOpenChangeMock).toHaveBeenCalledWith(false);
  });

  test('unauthorized asks to sign in again and keeps the intent', async () => {
    connectMock.mockRejectedValue(new ServiceError('unauthorized', 401));
    const user = userEvent.setup();
    renderDialog();

    expect(await screen.findByText(/is available/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Move to Sparktype Cloud' }));

    expect(
      await screen.findByRole('heading', { name: 'Sign in' }),
    ).toBeInTheDocument();
    expect(storedIntent()).toEqual({
      type: 'move-to-cloud',
      localSiteId: 'local-1',
      slug: 'harbour-cafe',
    });
  });

  test('an already connected site counts as done', async () => {
    connectMock.mockRejectedValue(new Error('Site is already connected'));
    const user = userEvent.setup();
    renderDialog();

    expect(await screen.findByText(/is available/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Move to Sparktype Cloud' }));

    expect(
      await screen.findByRole('heading', { name: 'Harbour café is on Sparktype Cloud' }),
    ).toBeInTheDocument();
  });

  test('the return from a successful checkout starts the upload', async () => {
    vi.useFakeTimers();
    getBillingMock
      .mockResolvedValueOnce(billing({ enforced: true, state: 'none' }))
      .mockResolvedValue(billing({ enforced: true, state: 'active' }));

    try {
      renderDialog({ initial: { slug: 'harbour-cafe', resumeCheckout: true } });

      expect(screen.getByText('Confirming your payment')).toBeInTheDocument();

      await act(async () => {
        await vi.advanceTimersByTimeAsync(2_000);
      });

      expect(connectMock).toHaveBeenCalledWith(
        'local-1',
        expect.objectContaining({ slug: 'harbour-cafe' }),
      );

      await act(async () => {
        await Promise.resolve();
      });

      expect(
        screen.getByRole('heading', { name: 'Harbour café is on Sparktype Cloud' }),
      ).toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  test('a cancelled checkout says nothing was charged and can be checked again', async () => {
    vi.useFakeTimers();
    getBillingMock.mockResolvedValue(billing({ enforced: true, state: 'none' }));

    try {
      renderDialog({ initial: { slug: 'harbour-cafe', resumeCheckout: true } });

      await act(async () => {
        await vi.advanceTimersByTimeAsync(16_000);
      });

      expect(screen.getByText("Payment cancelled. You weren't charged.")).toBeInTheDocument();

      getBillingMock.mockResolvedValue(billing({ enforced: true, state: 'active' }));
      fireEvent.click(screen.getByRole('button', { name: 'Already paid? Check again' }));

      await act(async () => {
        await vi.advanceTimersByTimeAsync(10);
      });

      expect(connectMock).toHaveBeenCalledWith(
        'local-1',
        expect.objectContaining({ slug: 'harbour-cafe' }),
      );
    } finally {
      vi.useRealTimers();
    }
  });

  test('renders nothing without a site', () => {
    const { container } = renderDialog({ site: null });
    expect(container).toBeEmptyDOMElement();
  });

  test('closing the sign-in dialog without a link leaves no intent behind', async () => {
    useAccountStore.setState({
      ...initialAccountState,
      status: 'signed-out',
      billing: null,
      remoteSites: null,
    });
    const user = userEvent.setup();
    renderDialog();

    await user.click(screen.getByRole('button', { name: 'Move to Sparktype Cloud' }));

    expect(
      await screen.findByRole('heading', { name: 'Sign in' }),
    ).toBeInTheDocument();
    expect(storedIntent()).not.toBeNull();

    fireEvent.keyDown(document, { key: 'Escape', code: 'Escape' });

    await waitFor(() => expect(storedIntent()).toBeNull());
    expect(screen.getByRole('heading', { name: 'Move Harbour café to Sparktype Cloud' })).toBeInTheDocument();
    expect(onOpenChangeMock).not.toHaveBeenCalledWith(false);
  });

  test('a sent link marks the intent as waiting on the magic link', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('', { status: 200 })));
    useAccountStore.setState({
      ...initialAccountState,
      status: 'signed-out',
      billing: null,
      remoteSites: null,
    });
    const user = userEvent.setup();
    renderDialog();

    try {
      await user.click(screen.getByRole('button', { name: 'Move to Sparktype Cloud' }));
      await screen.findByRole('heading', { name: 'Sign in' });

      await user.type(screen.getByLabelText('Email'), 'alex@example.com');
      await user.click(screen.getByRole('button', { name: 'Turnstile test token' }));
      await user.click(screen.getByRole('button', { name: 'Email me a sign-in link' }));

      expect(await screen.findByText('Check your email')).toBeInTheDocument();
      expect(localStorage.getItem('sparktype:last-signin-email')).toBe('alex@example.com');
      expect(JSON.parse(localStorage.getItem('sparktype:sign-in-intent') ?? '{}')).toMatchObject({
        intent: { type: 'move-to-cloud', localSiteId: 'local-1', slug: 'harbour-cafe' },
        awaiting: 'magic-link',
      });
    } finally {
      vi.unstubAllGlobals();
    }
  });

  test('a forgot-password link does not mark the intent as waiting on a magic link', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('', { status: 200 })));
    useAccountStore.setState({
      ...initialAccountState,
      status: 'signed-out',
      billing: null,
      remoteSites: null,
    });
    const user = userEvent.setup();
    renderDialog();

    try {
      await user.click(screen.getByRole('button', { name: 'Move to Sparktype Cloud' }));
      await screen.findByRole('heading', { name: 'Sign in' });
      await user.click(screen.getByRole('button', { name: 'Sign in with a password' }));

      await user.type(screen.getByLabelText('Email'), 'alex@example.com');
      await user.click(screen.getByRole('button', { name: 'Turnstile test token' }));
      await user.click(screen.getByRole('button', { name: 'Forgot password?' }));

      expect(await screen.findByText('Check your email')).toBeInTheDocument();
      const stored = JSON.parse(
        localStorage.getItem(SIGN_IN_INTENT_STORAGE_KEY) ?? '{}',
      ) as { intent?: unknown; awaiting?: string };
      expect(stored.intent).toMatchObject({
        type: 'move-to-cloud',
        localSiteId: 'local-1',
        slug: 'harbour-cafe',
      });
      // The link goes to /account, not back into this flow.
      expect(stored.awaiting).toBeUndefined();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  test('closing the dialog clears an intent it was holding', async () => {
    rememberIntent({ type: 'move-to-cloud', localSiteId: 'local-1', slug: 'harbour-cafe' });
    const user = userEvent.setup();
    renderDialog();

    expect(await screen.findByText(/is available/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Cancel' }));

    expect(onOpenChangeMock).toHaveBeenCalledWith(false);
    expect(storedIntent()).toBeNull();
  });

  test('an unchecked account waits instead of opening sign-in', () => {
    useAccountStore.setState({
      ...initialAccountState,
      status: 'unknown',
      billing: null,
      remoteSites: null,
    });
    renderDialog();

    const primary = screen.getByRole('button', { name: 'Checking your account' });
    expect(primary).toBeDisabled();

    fireEvent.click(primary);

    expect(
      screen.queryByRole('heading', { name: 'Sign in' }),
    ).not.toBeInTheDocument();
    expect(storedIntent()).toBeNull();
    expect(connectMock).not.toHaveBeenCalled();
  });

  test('an unreachable service explains itself and keeps the entries', async () => {
    useAccountStore.setState({
      ...initialAccountState,
      status: 'unreachable',
      billing: null,
      remoteSites: null,
    });
    const user = userEvent.setup();
    renderDialog();

    await user.click(screen.getByRole('button', { name: 'Move to Sparktype Cloud' }));

    expect(
      await screen.findByText(
        "We couldn't reach Sparktype Cloud. Check your connection and try again.",
      ),
    ).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Sign in' })).not.toBeInTheDocument();
    expect(storedIntent()).toBeNull();
    expect(connectMock).not.toHaveBeenCalled();
    expect(screen.getByLabelText('Address')).toHaveValue('harbour-cafe');
  });

  test('slug_invalid returns to the address with the service message, not the upload failure', async () => {
    connectMock.mockRejectedValue(
      new ServiceError('slug_invalid', 422, { message: 'That address is reserved.' }),
    );
    const user = userEvent.setup();
    renderDialog();

    expect(await screen.findByText(/is available/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Move to Sparktype Cloud' }));

    expect(await screen.findByText('That address is reserved.')).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { name: 'Move Harbour café to Sparktype Cloud' }),
    ).toBeInTheDocument();
    expect(screen.queryByText(/The upload stopped at/)).not.toBeInTheDocument();
  });

  test('forbidden is explained as a permission problem, not an upload failure', async () => {
    connectMock.mockRejectedValue(new ServiceError('forbidden', 403));
    const user = userEvent.setup();
    renderDialog();

    expect(await screen.findByText(/is available/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Move to Sparktype Cloud' }));

    expect(
      await screen.findByText("You don't have permission to do that with this account."),
    ).toBeInTheDocument();
    expect(screen.queryByText(/The upload stopped at/)).not.toBeInTheDocument();
    expect(
      screen.queryByRole('heading', { name: "Couldn't move Harbour café" }),
    ).not.toBeInTheDocument();
  });

  test('email_not_verified opens the verify dialog instead of an upload failure', async () => {
    useAccountStore.setState({ email: 'alex@example.com' });
    connectMock.mockRejectedValue(new ServiceError('email_not_verified', 403));
    const user = userEvent.setup();
    renderDialog();

    expect(await screen.findByText(/is available/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Move to Sparktype Cloud' }));

    expect(
      await screen.findByRole('heading', { name: 'Verify your email to continue' }),
    ).toBeInTheDocument();
    expect(
      screen.getByText('We sent a link to alex@example.com when you created your account.'),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Not now' })).toBeInTheDocument();
    expect(
      screen.queryByRole('heading', { name: "Couldn't move Harbour café" }),
    ).not.toBeInTheDocument();
  });

  test('the cloud site list is refreshed after a move', async () => {
    const { refreshRemoteSites } = spyAccountStore();
    const user = userEvent.setup();
    renderDialog();

    expect(await screen.findByText(/is available/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Move to Sparktype Cloud' }));

    await screen.findByRole('heading', { name: 'Harbour café is on Sparktype Cloud' });
    expect(refreshRemoteSites).toHaveBeenCalledTimes(1);
  });

  test('the account is refreshed before the upload after payment', async () => {
    const { refresh } = spyAccountStore();
    getBillingMock.mockResolvedValue(billing({ enforced: true, state: 'active' }));
    renderDialog({ initial: { slug: 'harbour-cafe', resumeCheckout: true } });

    await waitFor(() =>
      expect(
        screen.getByRole('heading', { name: 'Harbour café is on Sparktype Cloud' }),
      ).toBeInTheDocument(),
    );
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(refresh.mock.invocationCallOrder[0]).toBeLessThan(
      connectMock.mock.invocationCallOrder[0],
    );
  });

  test('a return where every billing check failed asks the person to try again', async () => {
    vi.useFakeTimers();
    getBillingMock.mockRejectedValue(new Error('offline'));

    try {
      renderDialog({ initial: { slug: 'harbour-cafe', resumeCheckout: true } });

      await act(async () => {
        await vi.advanceTimersByTimeAsync(16_000);
      });

      expect(
        screen.getByText(
          "We couldn't confirm your payment. If you paid, try again in a moment.",
        ),
      ).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Check again' })).toBeInTheDocument();
      expect(
        screen.queryByText("Payment cancelled. You weren't charged."),
      ).not.toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  test('invite mode signed out shows coming soon and I have an invite opens sign-in', async () => {
    publicConfig.signUp = 'invite';
    useAccountStore.setState({
      ...initialAccountState,
      status: 'signed-out',
      billing: null,
      remoteSites: null,
    });
    const user = userEvent.setup();
    renderDialog();

    expect(
      screen.getByRole('heading', { name: 'Sparktype Cloud is coming soon' }),
    ).toBeInTheDocument();
    expect(screen.getByText(/Cloud hosting and sync are invite only/)).toBeInTheDocument();
    expect(screen.queryByLabelText('Address')).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Move to Sparktype Cloud' }),
    ).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'I have an invite' }));

    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeInTheDocument();
    expect(screen.getByText('Use the email address your invite was sent to')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Create an account' })).not.toBeInTheDocument();
    expect(storedIntent()).toMatchObject({
      type: 'move-to-cloud',
      localSiteId: 'local-1',
      slug: 'harbour-cafe',
    });
  });

  test('invite mode leaves signed-in people on the move flow', async () => {
    publicConfig.signUp = 'invite';
    renderDialog();

    expect(
      screen.getByRole('heading', { name: 'Move Harbour café to Sparktype Cloud' }),
    ).toBeInTheDocument();
    expect(screen.queryByText('Sparktype Cloud is coming soon')).not.toBeInTheDocument();
    expect(await screen.findByText(/is available/)).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Move to Sparktype Cloud' }),
    ).toBeInTheDocument();
  });
});
