import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, test, vi } from 'vitest';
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

function renderIndicator(status: 'synced' | 'syncing' | 'offline' | 'conflict' | 'signed-out' | 'disconnected' | 'error') {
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
  });

  test('renders the label for each status', () => {
    const cases: Array<['synced' | 'syncing' | 'offline' | 'conflict' | 'signed-out' | 'disconnected' | 'error', string]> = [
      ['synced', 'Synced'],
      ['syncing', 'Syncing'],
      ['offline', 'Offline'],
      ['conflict', 'Conflict'],
      ['signed-out', 'Signed out'],
      ['disconnected', 'Disconnected'],
      ['error', 'Sync failed'],
    ];

    for (const [status, label] of cases) {
      const { unmount } = renderIndicator(status);
      expect(screen.getByText(label)).toBeInTheDocument();
      unmount();
    }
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
