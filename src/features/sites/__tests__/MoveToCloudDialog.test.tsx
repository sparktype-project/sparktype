import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ComponentProps } from 'react';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { ServiceError } from '@/core/services/sync/serviceClient';
import type { BillingSummary } from '@/core/services/sync/serviceClient';
import { initialAccountState, useAccountStore } from '@/core/services/sync/accountStore';
import { defaultBillingSummary } from '@/core/services/sync/__tests__/fakeServiceClient';
import { SIGN_IN_INTENT_STORAGE_KEY } from '@/features/sync/signInIntent';
import { MoveToCloudDialog } from '../MoveToCloudDialog';

const {
  checkSlugMock,
  startCheckoutMock,
  getBillingMock,
  connectMock,
  onOpenChangeMock,
  onOpenSiteMock,
  onFixBillingMock,
  onNavigateMock,
} = vi.hoisted(() => ({
  checkSlugMock: vi.fn(),
  startCheckoutMock: vi.fn(),
  getBillingMock: vi.fn(),
  connectMock: vi.fn(),
  onOpenChangeMock: vi.fn(),
  onOpenSiteMock: vi.fn(),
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
  beforeEach(() => {
    checkSlugMock.mockReset();
    startCheckoutMock.mockReset();
    getBillingMock.mockReset();
    connectMock.mockReset();
    onOpenChangeMock.mockReset();
    onOpenSiteMock.mockReset();
    onFixBillingMock.mockReset();
    onNavigateMock.mockReset();

    checkSlugMock.mockResolvedValue({ available: true });
    startCheckoutMock.mockResolvedValue({ url: 'https://checkout.test/session' });
    getBillingMock.mockResolvedValue(billing());
    connectMock.mockResolvedValue(undefined);

    signedIn();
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
      await screen.findByText('Sign in to move your site to Sparktype Cloud'),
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
        createdAt: '2026-12-01T10:00:00Z',
        updatedAt: '2026-12-01T10:00:00Z',
        url: `https://site-${index}.sparktype.site`,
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
    expect(screen.getByText('Uploading your site. 0 of 0 files.')).toBeInTheDocument();
    expect(screen.getByText("Keep this tab open until it's done.")).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Close' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Cancel' })).not.toBeInTheDocument();

    act(() => {
      report({ done: 2, total: 5 });
    });

    expect(screen.getByText('Uploading your site. 2 of 5 files.')).toBeInTheDocument();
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
    expect(
      screen.getByText(
        'It now syncs across your devices. It can take a minute for the address to start working.',
      ),
    ).toBeInTheDocument();

    const link = screen.getByRole('link', { name: 'harbour-cafe.sparktype.site' });
    expect(link).toHaveAttribute('href', 'https://harbour-cafe.sparktype.site');

    await user.click(screen.getByRole('button', { name: 'Open Harbour café' }));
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

    await user.click(screen.getByRole('button', { name: 'Done' }));
    expect(onOpenChangeMock).toHaveBeenCalledWith(false);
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

  test('unauthorized asks to sign in again and keeps the intent', async () => {
    connectMock.mockRejectedValue(new ServiceError('unauthorized', 401));
    const user = userEvent.setup();
    renderDialog();

    expect(await screen.findByText(/is available/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Move to Sparktype Cloud' }));

    expect(
      await screen.findByText('Sign in to move your site to Sparktype Cloud'),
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
});
