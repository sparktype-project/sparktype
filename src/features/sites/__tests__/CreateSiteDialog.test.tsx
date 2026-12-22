import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ComponentProps } from 'react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { ServiceError } from '@/core/services/sync/serviceClient';
import type { BillingSummary, RemoteSite } from '@/core/services/sync/serviceClient';
import { initialAccountState, useAccountStore } from '@/core/services/sync/accountStore';
import {
  SIGN_IN_INTENT_STORAGE_KEY,
  rememberIntent,
} from '@/features/sync/signInIntent';
import { defaultBillingSummary } from '@/core/services/sync/__tests__/fakeServiceClient';
import { CreateSiteDialog } from '../CreateSiteDialog';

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
    online: false,
    onlineAt: null,
    createdAt: '2026-12-01T10:00:00Z',
    updatedAt: '2026-12-01T10:00:00Z',
    url: `https://site-${index}.sparktype.site`,
    role: 'owner',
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

function spyAccountStore() {
  return {
    refresh: vi.spyOn(useAccountStore.getState(), 'refresh').mockResolvedValue(undefined),
    refreshRemoteSites: vi
      .spyOn(useAccountStore.getState(), 'refreshRemoteSites')
      .mockResolvedValue(undefined),
  };
}

const cloudInitial = {
  step: 2 as const,
  kind: 'cloud' as const,
  name: 'Harbour café',
  slug: 'harbour-cafe',
};

describe('CreateSiteDialog', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });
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
    publicConfig.signUp = 'open';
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

    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeInTheDocument();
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

  test('creates a cloud site with the chosen address and opens the pages list', async () => {
    const user = await openCloudReady();

    await user.click(screen.getByRole('button', { name: 'Create site' }));

    await waitFor(() => expect(createLocalSiteMock).toHaveBeenCalledWith({ title: 'Harbour café' }));
    expect(connectMock).toHaveBeenCalledWith('site-1', { slug: 'harbour-cafe' });
    await waitFor(() => expect(navigateMock).toHaveBeenCalledWith('/sites/site-1/pages'));
    expect(onOpenChangeMock).toHaveBeenCalledWith(false);
    expect(screen.queryByText('Your site is ready')).not.toBeInTheDocument();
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
    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeInTheDocument();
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

    await waitFor(() => expect(navigateMock).toHaveBeenCalledWith('/sites/site-1/pages'));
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

      expect(navigateMock).toHaveBeenCalledWith('/sites/site-1/pages');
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

    await waitFor(() => expect(navigateMock).toHaveBeenCalledWith('/sites/site-1/pages'));
  });

  test('closing the sign-in dialog without a link leaves no intent behind', async () => {
    useAccountStore.setState({
      ...initialAccountState,
      status: 'signed-out',
      billing: null,
      remoteSites: null,
    });
    const user = userEvent.setup();
    renderDialog({ initial: cloudInitial });

    await user.click(screen.getByRole('button', { name: 'Create site' }));

    expect(
      await screen.findByRole('heading', { name: 'Sign in' }),
    ).toBeInTheDocument();
    expect(storedIntent()).not.toBeNull();

    fireEvent.keyDown(document, { key: 'Escape', code: 'Escape' });

    await waitFor(() => expect(storedIntent()).toBeNull());
    // The create dialog itself is still there with everything the person typed.
    expect(screen.getByText('Set up your cloud site')).toBeInTheDocument();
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
    renderDialog({ initial: cloudInitial });

    try {
      await user.click(screen.getByRole('button', { name: 'Create site' }));
      await screen.findByRole('heading', { name: 'Sign in' });

      await user.type(screen.getByLabelText('Email'), 'alex@example.com');
      await user.click(screen.getByRole('button', { name: 'Turnstile test token' }));
      await user.click(screen.getByRole('button', { name: 'Email me a sign-in link' }));

      expect(await screen.findByText('Check your email')).toBeInTheDocument();
      expect(localStorage.getItem('sparktype:last-signin-email')).toBe('alex@example.com');
      expect(JSON.parse(localStorage.getItem('sparktype:sign-in-intent') ?? '{}')).toMatchObject({
        intent: { type: 'create-cloud', name: 'Harbour café', slug: 'harbour-cafe' },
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
    renderDialog({ initial: cloudInitial });

    try {
      await user.click(screen.getByRole('button', { name: 'Create site' }));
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
        type: 'create-cloud',
        name: 'Harbour café',
        slug: 'harbour-cafe',
      });
      // The link goes to /account, not back into this flow.
      expect(stored.awaiting).toBeUndefined();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  test('closing the dialog clears an intent it was holding', async () => {
    rememberIntent({ type: 'create-cloud', name: 'Harbour café', slug: 'harbour-cafe' });
    const user = userEvent.setup();
    renderDialog({ initial: cloudInitial });

    expect(await screen.findByText(/is available/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Cancel' }));

    expect(onOpenChangeMock).toHaveBeenCalledWith(false);
    expect(storedIntent()).toBeNull();
  });

  test('an unchecked account waits instead of opening sign-in', async () => {
    useAccountStore.setState({
      ...initialAccountState,
      status: 'unknown',
      billing: null,
      remoteSites: null,
    });
    renderDialog({ initial: cloudInitial });

    const primary = screen.getByRole('button', { name: 'Checking your account' });
    expect(primary).toBeDisabled();

    fireEvent.click(primary);

    expect(
      screen.queryByRole('heading', { name: 'Sign in' }),
    ).not.toBeInTheDocument();
    expect(storedIntent()).toBeNull();
    expect(onOpenChangeMock).not.toHaveBeenCalledWith(false);
    expect(screen.getByLabelText('Site name')).toHaveValue('Harbour café');
  });

  test('an unreachable service explains itself and keeps the entries', async () => {
    useAccountStore.setState({
      ...initialAccountState,
      status: 'unreachable',
      billing: null,
      remoteSites: null,
    });
    const user = userEvent.setup();
    renderDialog({ initial: cloudInitial });

    await user.click(screen.getByRole('button', { name: 'Create site' }));

    expect(
      await screen.findByText(
        "We couldn't reach Sparktype Cloud. Check your connection and try again.",
      ),
    ).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Sign in' })).not.toBeInTheDocument();
    expect(storedIntent()).toBeNull();
    expect(screen.getByLabelText('Site name')).toHaveValue('Harbour café');
    expect(screen.getByLabelText('Address')).toHaveValue('harbour-cafe');
    expect(createLocalSiteMock).not.toHaveBeenCalled();
  });

  test('slug_invalid shows the service message on the address and deletes the local copy', async () => {
    connectMock.mockRejectedValue(
      new ServiceError('slug_invalid', 422, { message: 'That address is reserved.' }),
    );
    const user = await openCloudReady();

    await user.click(screen.getByRole('button', { name: 'Create site' }));

    expect(await screen.findByText('That address is reserved.')).toBeInTheDocument();
    await waitFor(() => expect(deleteSiteAndStateMock).toHaveBeenCalledWith('site-1'));
    expect(screen.getByText('Set up your cloud site')).toBeInTheDocument();
    expect(
      screen.queryByText("We couldn't create your site. Check your connection and try again."),
    ).not.toBeInTheDocument();
  });

  test('forbidden is explained as a permission problem, not a connection one', async () => {
    connectMock.mockRejectedValue(new ServiceError('forbidden', 403));
    const user = await openCloudReady();

    await user.click(screen.getByRole('button', { name: 'Create site' }));

    expect(
      await screen.findByText("You don't have permission to do that with this account."),
    ).toBeInTheDocument();
    expect(deleteSiteAndStateMock).toHaveBeenCalledWith('site-1');
    expect(screen.getByLabelText('Site name')).toHaveValue('Harbour café');
    expect(
      screen.queryByText("We couldn't create your site. Check your connection and try again."),
    ).not.toBeInTheDocument();
  });

  test('cloud_sites_not_allowed explains the block and still offers a site on this device', async () => {
    connectMock.mockRejectedValue(new ServiceError('cloud_sites_not_allowed', 403));
    const user = await openCloudReady();

    await user.click(screen.getByRole('button', { name: 'Create site' }));

    expect(
      await screen.findByText("Cloud sites aren't available on this account yet."),
    ).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: /On this device/ })).toHaveAttribute(
      'aria-checked',
      'true',
    );
    expect(screen.getByRole('radio', { name: /On Sparktype Cloud/ })).toHaveAttribute(
      'aria-disabled',
      'true',
    );
    expect(deleteSiteAndStateMock).toHaveBeenCalledWith('site-1');

    await user.click(screen.getByRole('button', { name: 'Continue' }));
    expect(screen.getByText('Name your site')).toBeInTheDocument();
    expect(screen.getByLabelText('Site name')).toHaveValue('Harbour café');
    await user.click(screen.getByRole('button', { name: 'Create site' }));
    await waitFor(() => expect(createLocalSiteMock).toHaveBeenCalledWith({ title: 'Harbour café' }));
  });

  test('email_not_verified opens the verify dialog instead of a generic error', async () => {
    useAccountStore.setState({ email: 'alex@example.com' });
    connectMock.mockRejectedValue(new ServiceError('email_not_verified', 403));
    const user = await openCloudReady();

    await user.click(screen.getByRole('button', { name: 'Create site' }));

    expect(
      await screen.findByRole('heading', { name: 'Verify your email to continue' }),
    ).toBeInTheDocument();
    expect(
      screen.getByText('We sent a link to alex@example.com when you created your account.'),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Not now' })).toBeInTheDocument();
    expect(
      screen.queryByText("We couldn't create your site. Check your connection and try again."),
    ).not.toBeInTheDocument();
  });

  test('the cloud site list is refreshed after a create', async () => {
    const { refreshRemoteSites } = spyAccountStore();
    const user = await openCloudReady();

    await user.click(screen.getByRole('button', { name: 'Create site' }));

    await waitFor(() => expect(navigateMock).toHaveBeenCalledWith('/sites/site-1/pages'));
    expect(refreshRemoteSites).toHaveBeenCalledTimes(1);
  });

  test('the account is refreshed before the site is created after payment', async () => {
    const { refresh } = spyAccountStore();
    getBillingMock.mockResolvedValue(billing({ enforced: true, state: 'active' }));

    renderDialog({
      initial: {
        name: 'Harbour café',
        slug: 'harbour-cafe',
        resumeCheckout: true,
      },
    });

    await waitFor(() => expect(navigateMock).toHaveBeenCalledWith('/sites/site-1/pages'));
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(refresh.mock.invocationCallOrder[0]).toBeLessThan(
      createLocalSiteMock.mock.invocationCallOrder[0],
    );
  });

  test('a return where every billing check failed asks the person to try again', async () => {
    vi.useFakeTimers();
    getBillingMock.mockRejectedValue(new Error('offline'));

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

  test('invite mode signed out shows coming soon on the cloud option and opens sign-in', async () => {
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
    expect(screen.getByRole('radio', { name: /On this device/ })).toBeInTheDocument();
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'I have an invite' }));

    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeInTheDocument();
    expect(screen.getByText('Use the email address your invite was sent to')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Create an account' })).not.toBeInTheDocument();
  });

  test('invite mode signed out shows coming soon instead of the cloud site form', async () => {
    publicConfig.signUp = 'invite';
    useAccountStore.setState({
      ...initialAccountState,
      status: 'signed-out',
      billing: null,
      remoteSites: null,
    });
    const user = userEvent.setup();
    renderDialog({ initial: cloudInitial });

    expect(
      screen.getByRole('heading', { name: 'Sparktype Cloud is coming soon' }),
    ).toBeInTheDocument();
    expect(screen.getByText(/Cloud hosting and sync are invite only/)).toBeInTheDocument();
    expect(screen.queryByLabelText('Site name')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Address')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Create site' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'I have an invite' }));
    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Create an account' })).not.toBeInTheDocument();
  });

  test('invite mode leaves signed-in people on the cloud form', async () => {
    publicConfig.signUp = 'invite';
    renderDialog({ initial: cloudInitial });

    expect(await screen.findByText(/is available/)).toBeInTheDocument();
    expect(screen.queryByText(/Sparktype Cloud is coming soon/i)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Create site' })).toBeInTheDocument();
  });
});
