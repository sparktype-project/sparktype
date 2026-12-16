import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { ServiceError } from '@/core/services/sync/serviceClient';
import { onTermsNotAccepted } from '@/core/services/sync/termsGate';
import { BillingBanner, FIX_BILLING_FAILED, useFixBilling } from '../BillingBanner';

const { openPortalMock, startCheckoutMock, toastErrorMock } = vi.hoisted(() => ({
  openPortalMock: vi.fn(),
  startCheckoutMock: vi.fn(),
  toastErrorMock: vi.fn(),
}));

vi.mock('@/features/sync/engineInstance', () => ({
  getServiceClient: () => ({
    openPortal: openPortalMock,
    startCheckout: startCheckoutMock,
  }),
}));

vi.mock('sonner', () => ({
  toast: { error: toastErrorMock },
}));

function Probe({ navigate }: { navigate: (url: string) => void }) {
  const fixBilling = useFixBilling(navigate);

  return (
    <button type="button" onClick={() => void fixBilling()}>
      Fix billing
    </button>
  );
}

describe('BillingBanner', () => {
  test('renders nothing without a billing problem', () => {
    const { container } = render(<BillingBanner billing={null} onFixBilling={vi.fn()} />);
    expect(container).toBeEmptyDOMElement();
  });

  test('past due is a status with the grace date and a Fix billing button', async () => {
    const onFixBilling = vi.fn();
    const user = userEvent.setup();
    render(
      <BillingBanner
        billing={{ kind: 'past-due', graceUntil: '2026-12-14T12:00:00.000Z' }}
        onFixBilling={onFixBilling}
      />,
    );

    const banner = screen.getByRole('status');
    expect(banner).toHaveTextContent(
      'Your last payment failed. Update your card by 14 Dec to keep your sites online.',
    );

    await user.click(screen.getByRole('button', { name: 'Fix billing' }));
    expect(onFixBilling).toHaveBeenCalledTimes(1);
  });

  test('past due without a date still explains the problem', () => {
    render(<BillingBanner billing={{ kind: 'past-due', graceUntil: null }} onFixBilling={vi.fn()} />);

    expect(screen.getByRole('status')).toHaveTextContent(
      'Your last payment failed. Update your card to keep your sites online.',
    );
  });

  test('suspended is an alert that says what still works', async () => {
    const onFixBilling = vi.fn();
    const user = userEvent.setup();
    render(<BillingBanner billing={{ kind: 'suspended' }} onFixBilling={onFixBilling} />);

    const banner = screen.getByRole('alert');
    expect(banner).toHaveTextContent('Your sites are offline.');
    expect(banner).toHaveTextContent(
      'Fix your billing to bring them back. You can still open them to read and download.',
    );

    await user.click(screen.getByRole('button', { name: 'Fix billing' }));
    expect(onFixBilling).toHaveBeenCalledTimes(1);
  });
});

describe('useFixBilling', () => {
  beforeEach(() => {
    openPortalMock.mockReset();
    startCheckoutMock.mockReset();
    toastErrorMock.mockReset();
  });

  test('opens the billing portal when there is a customer', async () => {
    openPortalMock.mockResolvedValue({ url: 'https://billing.test/portal' });
    const navigate = vi.fn();
    const user = userEvent.setup();
    render(<Probe navigate={navigate} />);

    await user.click(screen.getByRole('button', { name: 'Fix billing' }));

    expect(openPortalMock).toHaveBeenCalledTimes(1);
    expect(startCheckoutMock).not.toHaveBeenCalled();
    expect(navigate).toHaveBeenCalledWith('https://billing.test/portal');
    expect(toastErrorMock).not.toHaveBeenCalled();
  });

  test('starts checkout when the service has no customer yet', async () => {
    openPortalMock.mockRejectedValue(new ServiceError('not_found'));
    startCheckoutMock.mockResolvedValue({ url: 'https://checkout.test/session' });
    const navigate = vi.fn();
    const user = userEvent.setup();
    render(<Probe navigate={navigate} />);

    await user.click(screen.getByRole('button', { name: 'Fix billing' }));

    expect(startCheckoutMock).toHaveBeenCalledWith({
      returnTo: expect.stringContaining('sparktype_checkout=return'),
    });
    expect(navigate).toHaveBeenCalledWith('https://checkout.test/session');
  });

  test('reports any other portal failure without navigating', async () => {
    openPortalMock.mockRejectedValue(new ServiceError('server'));
    const navigate = vi.fn();
    const user = userEvent.setup();
    render(<Probe navigate={navigate} />);

    await user.click(screen.getByRole('button', { name: 'Fix billing' }));

    expect(toastErrorMock).toHaveBeenCalledWith(FIX_BILLING_FAILED);
    expect(navigate).not.toHaveBeenCalled();
    expect(startCheckoutMock).not.toHaveBeenCalled();
  });

  test('reports a failed checkout too', async () => {
    openPortalMock.mockRejectedValue(new ServiceError('not_found'));
    startCheckoutMock.mockRejectedValue(new ServiceError('offline'));
    const navigate = vi.fn();
    const user = userEvent.setup();
    render(<Probe navigate={navigate} />);

    await user.click(screen.getByRole('button', { name: 'Fix billing' }));

    expect(toastErrorMock).toHaveBeenCalledWith(FIX_BILLING_FAILED);
    expect(navigate).not.toHaveBeenCalled();
  });
});

describe('useFixBilling', () => {
  beforeEach(() => {
    openPortalMock.mockReset();
    startCheckoutMock.mockReset();
    toastErrorMock.mockReset();
  });

  test('a terms refusal opens the terms dialog instead of a billing error', async () => {
    openPortalMock.mockRejectedValueOnce(new ServiceError('terms_not_accepted', 403));
    const heard = vi.fn();
    const stop = onTermsNotAccepted(heard);
    const user = userEvent.setup();
    render(<Probe navigate={vi.fn()} />);

    await user.click(screen.getByRole('button', { name: 'Fix billing' }));

    await waitFor(() => expect(heard).toHaveBeenCalledWith('user'));
    expect(toastErrorMock).not.toHaveBeenCalled();
    // The portal refusal is not an invitation to start a checkout.
    expect(startCheckoutMock).not.toHaveBeenCalled();
    stop();
  });
});
