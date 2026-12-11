import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ComponentProps } from 'react';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { ServiceError } from '@/core/services/sync/serviceClient';
import type { BillingSummary, RemoteSite } from '@/core/services/sync/serviceClient';
import { initialAccountState, useAccountStore } from '@/core/services/sync/accountStore';
import {
  SIGN_IN_INTENT_STORAGE_KEY,
  rememberIntent,
} from '@/features/sync/signInIntent';
import { defaultBillingSummary } from '@/core/services/sync/__tests__/fakeServiceClient';
import { CreateSiteDialog } from '../CreateSiteDialog';

const {
  checkSlugMock,
  startCheckoutMock,
  getBillingMock,
  connectMock,
  createLocalSiteMock,
  navigateMock,
  onOpenChangeMock,
  onNavigateMock,
  deleteSiteAndStateMock,
  onManageCloudSitesMock,
  onFixBillingMock,
  toastErrorMock,
} = vi.hoisted(() => ({
  checkSlugMock: vi.fn(),
  startCheckoutMock: vi.fn(),
  getBillingMock: vi.fn(),
  connectMock: vi.fn(),
  createLocalSiteMock: vi.fn(),
  navigateMock: vi.fn(),
  onOpenChangeMock: vi.fn(),
  onNavigateMock: vi.fn(),
  deleteSiteAndStateMock: vi.fn(),
  onManageCloudSitesMock: vi.fn(),
  onFixBillingMock: vi.fn(),
  toastErrorMock: vi.fn(),
}));

vi.mock('react-router-dom', async (importOriginal) => {
  const actual = await importOriginal<typeof import('react-router-dom')>();
  return { ...actual, useNavigate: () => navigateMock };
});

vi.mock('sonner', () => ({
  toast: { error: toastErrorMock, success: vi.fn(), warning: vi.fn() },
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

vi.mock('@/core/state/useAppStore', () => ({
  useAppStore: Object.assign(
    (selector: (state: { deleteSiteAndState: typeof deleteSiteAndStateMock }) => unknown) =>
      selector({ deleteSiteAndState: deleteSiteAndStateMock }),
    { getState: () => ({ deleteSiteAndState: deleteSiteAndStateMock }) },
  ),
}));

vi.mock('../createLocalSite', () => ({
  createLocalSite: createLocalSiteMock,
}));

function billing(overrides: Partial<BillingSummary> = {}): BillingSummary {
  return { ...defaultBillingSummary(), ...overrides };
}

function remoteSite(index: number): RemoteSite {
  return {
    id: `remote-${index}`,
    name: `Site ${index}`,
    slug: `site-${index}`,
    currentRevision: 1,
    liveRevision: 1,
    createdAt: '2026-12-01T10:00:00Z',
    updatedAt: '2026-12-01T10:00:00Z',
    url: `https://site-${index}.sparktype.site`,
  };
}

function renderDialog(props: Partial<ComponentProps<typeof CreateSiteDialog>> = {}) {
  return render(
    <CreateSiteDialog
      open
      onOpenChange={onOpenChangeMock}
      onNavigate={onNavigateMock}
      onManageCloudSites={onManageCloudSitesMock}
      onFixBilling={onFixBillingMock}
      {...props}
    />,
  );
}

async function openCloudReady(
  initial: ComponentProps<typeof CreateSiteDialog>['initial'] = {
    step: 2,
    kind: 'cloud',
    name: 'Harbour café',
    slug: 'harbour-cafe',
  },
) {
  const user = userEvent.setup();
  renderDialog({ initial });
  expect(await screen.findByText(/is available/)).toBeInTheDocument();
  return user;
}

function storedIntent() {
  const raw = localStorage.getItem(SIGN_IN_INTENT_STORAGE_KEY);
  return raw ? JSON.parse(raw).intent : null;
}

describe('CreateSiteDialog', () => {
  beforeEach(() => {
    checkSlugMock.mockReset();
    startCheckoutMock.mockReset();
    getBillingMock.mockReset();
    connectMock.mockReset();
    createLocalSiteMock.mockReset();
    navigateMock.mockReset();
    onOpenChangeMock.mockReset();
    onNavigateMock.mockReset();
    deleteSiteAndStateMock.mockReset();
    onManageCloudSitesMock.mockReset();
    onFixBillingMock.mockReset();
    toastErrorMock.mockReset();

    checkSlugMock.mockResolvedValue({ available: true });
    startCheckoutMock.mockResolvedValue({ url: 'https://checkout.test/session' });
    getBillingMock.mockResolvedValue(billing());
    connectMock.mockResolvedValue(undefined);
    createLocalSiteMock.mockResolvedValue({ siteId: 'site-1' });
    deleteSiteAndStateMock.mockResolvedValue(undefined);

    useAccountStore.setState({
      ...initialAccountState,
      status: 'signed-in',
      billing: billing(),
      remoteSites: [],
    });
    localStorage.clear();
  });

  test('starts on where the site should live, with this device selected', async () => {
    const user = userEvent.setup();
    renderDialog();

    expect(screen.getByRole('radio', { name: /On this device/ })).toHaveAttribute(
      'aria-checked',
      'true',
    );
    expect(screen.getByText('Free')).toBeInTheDocument();
    expect(screen.getByText('$8 a month')).toBeInTheDocument();
    expect(screen.getByText(/Stays in this browser/)).toBeInTheDocument();
    expect(screen.getByText(/Syncs across your devices/)).toBeInTheDocument();
    expect(screen.getByText('Step 1 of 2')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Continue' }));

    expect(screen.getByText('Name your site')).toBeInTheDocument();
    expect(screen.getByLabelText('Site name')).toHaveFocus();
  });

  test('arrow keys move the selection between the two choices', async () => {
    const user = userEvent.setup();
    renderDialog();

    screen.getByRole('radio', { name: /On this device/ }).focus();
    await user.keyboard('{ArrowRight}');

    expect(screen.getByRole('radio', { name: /On Sparktype Cloud/ })).toHaveAttribute(
      'aria-checked',
      'true',
    );
  });

  test('site limit disables cloud and offers the manage action', async () => {
    const user = userEvent.setup();
    useAccountStore.setState({
      ...initialAccountState,
      status: 'signed-in',
      billing: billing({ limits: { ...billing().limits, maxSites: 10 } }),
      remoteSites: Array.from({ length: 10 }, (_, index) => remoteSite(index)),
    });

    renderDialog();

    expect(screen.getByText('All 10 cloud sites used')).toBeInTheDocument();
    expect(
      screen.getByText('Delete a cloud site you no longer need to make room for a new one.'),
    ).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: /On Sparktype Cloud/ })).toHaveAttribute(
      'aria-disabled',
      'true',
    );

    await user.click(screen.getByRole('button', { name: 'Manage cloud sites' }));

    expect(onManageCloudSitesMock).toHaveBeenCalled();
    expect(onOpenChangeMock).toHaveBeenCalledWith(false);
  });

  test('a lapsed account disables cloud and offers fix billing', async () => {
    const user = userEvent.setup();
    useAccountStore.setState({
      ...initialAccountState,
      status: 'signed-in',
      billing: billing({ enforced: true, state: 'suspended' }),
      remoteSites: [],
    });

    renderDialog();

    expect(screen.getByText('Payment needed')).toBeInTheDocument();
    expect(
      screen.getByText('Your sites are offline. Fix your billing to create or move cloud sites.'),
    ).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: /On Sparktype Cloud/ })).toHaveAttribute(
      'aria-disabled',
      'true',
    );

    await user.click(screen.getByRole('button', { name: 'Fix billing' }));

    expect(onFixBillingMock).toHaveBeenCalled();
  });

  test('signed out still allows choosing cloud and asks to sign in with the intent kept', async () => {
    const user = userEvent.setup();
    useAccountStore.setState({
      ...initialAccountState,
      status: 'signed-out',
      billing: null,
      remoteSites: null,
    });

    renderDialog();

    const cloudCard = screen.getByRole('radio', { name: /On Sparktype Cloud/ });
    expect(cloudCard).not.toHaveAttribute('aria-disabled');

    await user.click(cloudCard);
    await user.click(screen.getByRole('button', { name: 'Continue' }));

    expect(screen.getByText('Set up your cloud site')).toBeInTheDocument();

    await user.type(screen.getByLabelText('Site name'), 'Harbour café');
    await user.click(screen.getByRole('button', { name: 'Create site' }));

    expect(await screen.findByText('Sign in to create a cloud site')).toBeInTheDocument();
    expect(storedIntent()).toEqual({
      type: 'create-cloud',
      name: 'Harbour café',
      slug: 'harbour-cafe',
    });
  });

  test('a person who never subscribed can choose cloud and is sent to payment', async () => {
    const user = userEvent.setup();
    useAccountStore.setState({
      ...initialAccountState,
      status: 'signed-in',
      billing: billing({ enforced: true, state: 'none' }),
      remoteSites: [],
    });

    renderDialog();

    const cloudCard = screen.getByRole('radio', { name: /On Sparktype Cloud/ });
    expect(cloudCard).not.toHaveAttribute('aria-disabled');

    await user.click(cloudCard);
    await user.click(screen.getByRole('button', { name: 'Continue' }));
    await user.type(screen.getByLabelText('Site name'), 'Harbour café');

    expect(await screen.findByText(/is available/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Continue to payment' })).toBeInTheDocument();
    expect(screen.getByText(/You'll pay on the next screen/)).toBeInTheDocument();
  });

  test('creates a local site and opens it', async () => {
    const user = userEvent.setup();
    renderDialog();

    await user.click(screen.getByRole('button', { name: 'Continue' }));

    const createButton = screen.getByRole('button', { name: 'Create site' });
    expect(createButton).toBeDisabled();

    await user.type(screen.getByLabelText('Site name'), 'Garden log');
    expect(createButton).toBeEnabled();

    await user.click(createButton);

    await waitFor(() => expect(createLocalSiteMock).toHaveBeenCalledWith({ title: 'Garden log' }));
    expect(onOpenChangeMock).toHaveBeenCalledWith(false);
    expect(navigateMock).toHaveBeenCalledWith('/sites/site-1/edit');
  });

  test('a local creation failure keeps the dialog and shows a toast', async () => {
    const user = userEvent.setup();
    createLocalSiteMock.mockRejectedValue(new Error('storage full'));

    renderDialog();
    await user.click(screen.getByRole('button', { name: 'Continue' }));
    await user.type(screen.getByLabelText('Site name'), 'Garden log');
    await user.click(screen.getByRole('button', { name: 'Create site' }));

    await waitFor(() =>
      expect(toastErrorMock).toHaveBeenCalledWith("We couldn't create your site. Try again."),
    );
    expect(screen.getByText('Name your site')).toBeInTheDocument();
    expect(onOpenChangeMock).not.toHaveBeenCalledWith(false);
  });

  test('creates a cloud site with the chosen address and opens it', async () => {
    const user = await openCloudReady();

    await user.click(screen.getByRole('button', { name: 'Create site' }));

    await waitFor(() => expect(createLocalSiteMock).toHaveBeenCalledWith({ title: 'Harbour café' }));
    expect(connectMock).toHaveBeenCalledWith('site-1', { slug: 'harbour-cafe' });
    expect(onOpenChangeMock).toHaveBeenCalledWith(false);
    expect(navigateMock).toHaveBeenCalledWith('/sites/site-1/edit');
  });

  test('the address follows the name until the person edits it', async () => {
    const user = userEvent.setup();
    useAccountStore.setState({
      ...initialAccountState,
      status: 'signed-in',
      billing: billing({ enforced: true, state: 'none' }),
      remoteSites: [],
    });
    renderDialog({ initial: { step: 2, kind: 'cloud' } });

    const nameInput = screen.getByLabelText('Site name');
    await user.type(nameInput, 'Garden log');
    expect(screen.getByLabelText('Address')).toHaveValue('garden-log');

    const address = screen.getByLabelText('Address');
    await user.clear(address);
    await user.type(address, 'my-garden');

    await user.type(nameInput, ' two');
    expect(screen.getByLabelText('Address')).toHaveValue('my-garden');
  });

  test('a taken address offers a suggestion that fills the field', async () => {
    const user = userEvent.setup();
    checkSlugMock.mockImplementation((slug: string) =>
      slug === 'harbour-cafe'
        ? { available: false, reason: 'taken', suggestion: 'harbour-cafe-2' }
        : { available: true },
    );

    renderDialog({
      initial: { step: 2, kind: 'cloud', name: 'Harbour café', slug: 'harbour-cafe' },
    });

    expect(await screen.findByText(/is taken/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Create site' })).toBeDisabled();

    await user.click(screen.getByRole('button', { name: 'harbour-cafe-2' }));

    expect(screen.getByLabelText('Address')).toHaveValue('harbour-cafe-2');
    expect(await screen.findByText(/is available/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Create site' })).toBeEnabled();
  });

  test('slug_taken from creation shows the service suggestion and deletes the local copy', async () => {
    connectMock.mockRejectedValue(
      new ServiceError('slug_taken', 409, { suggestion: 'harbour-cafe-2' }),
    );
    const user = await openCloudReady();

    await user.click(screen.getByRole('button', { name: 'Create site' }));

    await waitFor(() => expect(deleteSiteAndStateMock).toHaveBeenCalledWith('site-1'));
    expect(await screen.findByText(/is taken/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'harbour-cafe-2' })).toBeInTheDocument();
    expect(screen.getByText('Set up your cloud site')).toBeInTheDocument();
  });

  test('site_limit_reached returns to step 1 in the limit state', async () => {
    connectMock.mockRejectedValue(new ServiceError('site_limit_reached', 402));
    const user = await openCloudReady();

    await user.click(screen.getByRole('button', { name: 'Create site' }));

    await waitFor(() => expect(deleteSiteAndStateMock).toHaveBeenCalledWith('site-1'));
    expect(await screen.findByText('All 10 cloud sites used')).toBeInTheDocument();
    expect(screen.getByText('Step 1 of 2')).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: /On this device/ })).toHaveAttribute(
      'aria-checked',
      'true',
    );
  });

  test('payment_required switches the primary action to payment', async () => {
    connectMock.mockRejectedValue(new ServiceError('payment_required', 402));
    const user = await openCloudReady();

    await user.click(screen.getByRole('button', { name: 'Create site' }));

    await waitFor(() => expect(deleteSiteAndStateMock).toHaveBeenCalledWith('site-1'));
    expect(
      await screen.findByRole('button', { name: 'Continue to payment' }),
    ).toBeInTheDocument();
  });

  test('suspended returns to step 1 in the lapsed state', async () => {
    connectMock.mockRejectedValue(new ServiceError('suspended', 403));
    const user = await openCloudReady();

    await user.click(screen.getByRole('button', { name: 'Create site' }));

    await waitFor(() => expect(deleteSiteAndStateMock).toHaveBeenCalledWith('site-1'));
    expect(await screen.findByText('Payment needed')).toBeInTheDocument();
    expect(screen.getByText('Step 1 of 2')).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: /On this device/ })).toHaveAttribute(
      'aria-checked',
      'true',
    );
  });

  test('unauthorized asks the person to sign in and keeps the intent', async () => {
    connectMock.mockRejectedValue(new ServiceError('unauthorized', 401));
    const user = await openCloudReady();

    await user.click(screen.getByRole('button', { name: 'Create site' }));

    await waitFor(() => expect(deleteSiteAndStateMock).toHaveBeenCalledWith('site-1'));
    expect(await screen.findByText('Sign in to create a cloud site')).toBeInTheDocument();
    expect(storedIntent()).toEqual({
      type: 'create-cloud',
      name: 'Harbour café',
      slug: 'harbour-cafe',
    });
  });

  test('any other creation failure keeps every entry and shows an inline error', async () => {
    connectMock.mockRejectedValue(new ServiceError('server', 500));
    const user = await openCloudReady();

    await user.click(screen.getByRole('button', { name: 'Create site' }));

    expect(
      await screen.findByText(
        "We couldn't create your site. Check your connection and try again.",
      ),
    ).toBeInTheDocument();
    expect(deleteSiteAndStateMock).toHaveBeenCalledWith('site-1');
    expect(screen.getByLabelText('Site name')).toHaveValue('Harbour café');
    expect(screen.getByLabelText('Address')).toHaveValue('harbour-cafe');
  });

  test('continue to payment stores the intent and sends the browser to checkout', async () => {
    useAccountStore.setState({
      ...initialAccountState,
      status: 'signed-in',
      billing: billing({ enforced: true, state: 'none' }),
      remoteSites: [],
    });
    const user = await openCloudReady();

    await user.click(screen.getByRole('button', { name: 'Continue to payment' }));

    await waitFor(() =>
      expect(startCheckoutMock).toHaveBeenCalledWith({
        returnTo: `${window.location.origin}/#/?sparktype_checkout=return`,
      }),
    );
    expect(onNavigateMock).toHaveBeenCalledWith('https://checkout.test/session');
    expect(storedIntent()).toEqual({
      type: 'create-cloud',
      name: 'Harbour café',
      slug: 'harbour-cafe',
    });
  });

  test('the return from checkout confirms payment, creates the site and clears the intent', async () => {
    rememberIntent({ type: 'create-cloud', name: 'Harbour café', slug: 'harbour-cafe' });
    let confirmPayment: (summary: BillingSummary) => void = () => {};
    getBillingMock.mockReturnValue(
      new Promise<BillingSummary>((resolve) => {
        confirmPayment = resolve;
      }),
    );

    renderDialog({
      initial: {
        name: 'Harbour café',
        slug: 'harbour-cafe',
        resumeCheckout: true,
      },
    });

    expect(screen.getByText('Set up your cloud site')).toBeInTheDocument();
    expect(await screen.findByText('Confirming your payment')).toBeInTheDocument();

    await act(async () => {
      confirmPayment(billing({ enforced: true, state: 'active' }));
      await Promise.resolve();
    });

    await waitFor(() => expect(navigateMock).toHaveBeenCalledWith('/sites/site-1/edit'));
    expect(connectMock).toHaveBeenCalledWith('site-1', { slug: 'harbour-cafe' });
    expect(localStorage.getItem(SIGN_IN_INTENT_STORAGE_KEY)).toBeNull();
  });

  test('a cancelled checkout says nothing was charged and can be checked again', async () => {
    vi.useFakeTimers();
    getBillingMock.mockResolvedValue(billing({ enforced: true, state: 'none' }));

    try {
      renderDialog({
        initial: {
          name: 'Harbour café',
          slug: 'harbour-cafe',
          resumeCheckout: true,
        },
      });

      await act(async () => {
        await vi.advanceTimersByTimeAsync(16_000);
      });

      expect(screen.getByText("Payment cancelled. You weren't charged.")).toBeInTheDocument();

      getBillingMock.mockResolvedValue(billing({ enforced: true, state: 'active' }));
      fireEvent.click(screen.getByRole('button', { name: 'Already paid? Check again' }));

      await act(async () => {
        await vi.advanceTimersByTimeAsync(10);
      });

      expect(navigateMock).toHaveBeenCalledWith('/sites/site-1/edit');
    } finally {
      vi.useRealTimers();
    }
  });

  test('the dialog cannot be dismissed while the site is being created', async () => {
    let resolveConnect: () => void = () => {};
    connectMock.mockReturnValue(
      new Promise<void>((resolve) => {
        resolveConnect = resolve;
      }),
    );
    const user = await openCloudReady();

    await user.click(screen.getByRole('button', { name: 'Create site' }));

    expect(screen.getByRole('button', { name: /Creating/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Close' })).not.toBeInTheDocument();

    fireEvent.keyDown(document, { key: 'Escape', code: 'Escape' });

    expect(screen.getByText('Set up your cloud site')).toBeInTheDocument();

    await act(async () => {
      resolveConnect();
    });

    await waitFor(() => expect(navigateMock).toHaveBeenCalledWith('/sites/site-1/edit'));
  });
});
