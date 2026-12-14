import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { initialAccountState, useAccountStore } from '@/core/services/sync/accountStore';
import { useServicesSyncStore } from '@/core/services/sync/servicesSyncStore';
import { ServicesSyncIndicator } from '../ServicesSyncIndicator';

vi.mock('../engineInstance', () => ({
  getSyncEngine: () => ({
    resolveConflicts: vi.fn(),
  }),
  getServiceClient: () => ({ me: vi.fn(), listSites: vi.fn() }),
  getServiceBaseUrl: () => 'http://service.test',
}));

vi.mock('../ConflictDialog', () => ({
  ConflictDialog: ({ open }: { open: boolean }) =>
    open ? <div>Resolve conflicts</div> : null,
}));

vi.mock('../SignInDialog', () => ({
  SignInDialog: ({ open }: { open: boolean }) => (open ? <div>Sign in</div> : null),
}));

type Status = 'synced' | 'syncing' | 'offline' | 'conflict' | 'signed-out' | 'disconnected' | 'blocked' | 'error';

function renderIndicator(status: Status) {
  useServicesSyncStore.setState({
    statuses: { 'site-a': { status } },
  });

  return render(
    <MemoryRouter>
      <ServicesSyncIndicator siteId="site-a" />
    </MemoryRouter>,
  );
}

describe('ServicesSyncIndicator', () => {
  beforeEach(() => {
    useServicesSyncStore.setState({ statuses: {} });
    useAccountStore.setState({
      ...initialAccountState,
      status: 'signed-in',
      termsAccepted: false,
    });
  });

  test('renders the label for each status', () => {
    const cases: Array<[Status, string]> = [
      ['synced', 'Synced'],
      ['syncing', 'Syncing'],
      ['offline', 'Offline'],
      ['conflict', 'Conflict'],
      ['signed-out', 'Signed out'],
      ['disconnected', 'Disconnected'],
      ['blocked', 'Accept the terms'],
      ['error', 'Sync failed'],
    ];

    for (const [status, label] of cases) {
      const { unmount } = renderIndicator(status);
      expect(screen.getByText(label)).toBeInTheDocument();
      unmount();
    }
  });

  test('a blocked sync offers to accept the terms, as the person asked for it', async () => {
    const user = userEvent.setup();
    renderIndicator('blocked');

    await user.click(screen.getByRole('button', { name: 'Accept the terms' }));

    expect(useAccountStore.getState().termsBlockedCount).toBe(1);
  });

  test('renders nothing for a site that is not connected', () => {
    const { container } = render(
      <MemoryRouter>
        <ServicesSyncIndicator siteId="site-a" />
      </MemoryRouter>,
    );

    expect(container).toBeEmptyDOMElement();
  });

  test('opens ConflictDialog on conflict and SignInDialog on signed-out', async () => {
    const user = userEvent.setup();

    const conflict = renderIndicator('conflict');
    await user.click(screen.getByRole('button', { name: /Conflict/ }));
    expect(screen.getByText('Resolve conflicts')).toBeInTheDocument();
    conflict.unmount();

    renderIndicator('signed-out');
    await user.click(screen.getByRole('button', { name: /Signed out/ }));
    expect(screen.getByText('Sign in')).toBeInTheDocument();
  });

  test('keeps the conflict dialog open while a cycle flips the status', async () => {
    const user = userEvent.setup();

    renderIndicator('conflict');
    await user.click(screen.getByRole('button', { name: /Conflict/ }));
    expect(screen.getByText('Resolve conflicts')).toBeInTheDocument();

    act(() => {
      useServicesSyncStore.getState().setStatus('site-a', { status: 'syncing' });
    });
    expect(screen.getByText('Resolve conflicts')).toBeInTheDocument();

    act(() => {
      useServicesSyncStore.getState().setStatus('site-a', { status: 'conflict' });
    });
    expect(screen.getByText('Resolve conflicts')).toBeInTheDocument();
  });
});
