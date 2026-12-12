import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, test, vi } from 'vitest';

const h = vi.hoisted(() => ({
  setSiteOnline: vi.fn(),
  refreshRemoteSites: vi.fn(),
  toastSuccess: vi.fn(),
  onOpenChange: vi.fn(),
}));

vi.mock('@/features/sync/engineInstance', () => ({
  getServiceClient: () => ({ setSiteOnline: h.setSiteOnline }),
}));

vi.mock('@/core/services/sync/accountStore', () => ({
  useAccountStore: { getState: () => ({ refreshRemoteSites: h.refreshRemoteSites }) },
}));

vi.mock('sonner', () => ({ toast: { success: h.toastSuccess, error: vi.fn() } }));

import { TAKE_OFFLINE_FAILED, TakeSiteOfflineDialog } from '../TakeSiteOfflineDialog';

function renderDialog() {
  return render(
    <TakeSiteOfflineDialog siteId="remote-1" open onOpenChange={h.onOpenChange} />,
  );
}

describe('TakeSiteOfflineDialog', () => {
  beforeEach(() => {
    h.setSiteOnline.mockReset();
    h.refreshRemoteSites.mockReset();
    h.toastSuccess.mockReset();
    h.onOpenChange.mockReset();
    h.setSiteOnline.mockResolvedValue({ id: 'remote-1', online: false });
    h.refreshRemoteSites.mockResolvedValue(undefined);
  });

  test('asks before taking the site offline', () => {
    renderDialog();
    expect(screen.getByText('Take your site offline?')).toBeInTheDocument();
    expect(
      screen.getByText(
        'Visitors will see an offline page until you take the site online again. Your pages stay saved and you can keep editing.',
      ),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Take site offline' })).toBeInTheDocument();
  });

  test('cancel closes without calling the service', async () => {
    const user = userEvent.setup();
    renderDialog();

    await user.click(screen.getByRole('button', { name: 'Cancel' }));

    expect(h.onOpenChange).toHaveBeenCalledWith(false);
    expect(h.setSiteOnline).not.toHaveBeenCalled();
  });

  test('confirm takes the site offline, refreshes the sites and toasts', async () => {
    const user = userEvent.setup();
    renderDialog();

    await user.click(screen.getByRole('button', { name: 'Take site offline' }));

    await waitFor(() => expect(h.setSiteOnline).toHaveBeenCalledWith('remote-1', false));
    expect(h.refreshRemoteSites).toHaveBeenCalledTimes(1);
    expect(h.toastSuccess).toHaveBeenCalledWith('Your site is offline');
    expect(h.onOpenChange).toHaveBeenCalledWith(false);
  });

  test('a failure keeps the dialog open with an inline error', async () => {
    h.setSiteOnline.mockRejectedValue(new Error('offline'));
    const user = userEvent.setup();
    renderDialog();

    await user.click(screen.getByRole('button', { name: 'Take site offline' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(TAKE_OFFLINE_FAILED);
    expect(h.onOpenChange).not.toHaveBeenCalled();
    expect(h.toastSuccess).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Take site offline' })).toBeEnabled();
  });
});
