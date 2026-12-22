import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { ServiceError } from '@/core/services/sync/serviceClient';
import { useServicesSyncStore } from '@/core/services/sync/servicesSyncStore';
import type { ServicesSyncState } from '@/core/services/sync/syncState';

const { meMock, deleteSiteMock, disconnectMock, syncNowMock, getSyncStateMock, duplicateMock, toasts } =
  vi.hoisted(() => ({
    meMock: vi.fn(),
    deleteSiteMock: vi.fn(),
    disconnectMock: vi.fn(),
    syncNowMock: vi.fn(),
    getSyncStateMock: vi.fn(),
    duplicateMock: vi.fn(),
    toasts: { ready: vi.fn(), error: vi.fn() },
  }));

vi.mock('@/features/sync/engineInstance', () => ({
  getServiceClient: () => ({ me: meMock, deleteSite: deleteSiteMock }),
  getSyncEngine: () => ({ disconnect: disconnectMock, syncNow: syncNowMock }),
}));
vi.mock('@/core/services/sync/syncState', () => ({ servicesSyncState: { get: getSyncStateMock } }));
vi.mock('@/features/sites/duplicateSiteAsLocal', () => ({ duplicateSiteAsLocal: duplicateMock }));
vi.mock('@/features/sites/siteToasts', () => ({ toastLocalCopyReady: toasts.ready }));
vi.mock('sonner', () => ({ toast: { error: toasts.error, success: vi.fn() } }));

import CloudPublishing from '../publishing/CloudPublishing';

const connectedState: ServicesSyncState = {
  siteId: 'site-1',
  remoteSiteId: 'remote-1',
  lastSyncedRevision: 4,
  baseIndex: {},
  lastBuiltHash: null,
  pending: false,
  status: 'synced',
  lastError: null,
  lastSyncedAt: Date.parse('2026-12-07T10:00:00Z'),
};

function renderSection(address: string | null = 'https://notebook.sparktype.site') {
  return render(
    <MemoryRouter>
      <CloudPublishing siteId="site-1" siteName="My notebook" address={address} />
    </MemoryRouter>,
  );
}

describe('CloudPublishing', () => {
  beforeEach(() => {
    [meMock, deleteSiteMock, disconnectMock, syncNowMock, getSyncStateMock, duplicateMock, toasts.ready, toasts.error]
      .forEach((mock) => mock.mockReset());
    meMock.mockResolvedValue({ id: 'user-1', email: 'person@example.com' });
    deleteSiteMock.mockResolvedValue(undefined);
    disconnectMock.mockResolvedValue(undefined);
    syncNowMock.mockResolvedValue(undefined);
    getSyncStateMock.mockResolvedValue(connectedState);
    duplicateMock.mockResolvedValue({ siteId: 'copy-1', name: 'My notebook (copy)' });
    useServicesSyncStore.setState({ statuses: {} });
  });

  test('an editor sees no address, local copy or remove section', async () => {
    getSyncStateMock.mockResolvedValue({ ...connectedState, role: 'editor' });
    renderSection();
    expect(await screen.findByText('person@example.com')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Address' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'notebook.sparktype.site' })).not.toBeInTheDocument();
    expect(screen.queryByText('No address yet.')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Download a local copy' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Remove from Sparktype Cloud' })).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Local copy' })).not.toBeInTheDocument();
  });

  test('an owner sees the address, local copy and remove section', async () => {
    renderSection();
    expect(await screen.findByRole('heading', { name: 'Address' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Download a local copy' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Remove from Sparktype Cloud' })).toBeInTheDocument();
  });

  test('owner_unavailable shows the exact plain message on Sync now', async () => {
    syncNowMock.mockRejectedValue(new ServiceError('owner_unavailable', 403));
    renderSection();
    await userEvent.click(await screen.findByRole('button', { name: 'Sync now' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      "Changes can't be published right now. Contact the site owner",
    );
  });

  test('upload_limit shows the exact plain message on Sync now', async () => {
    syncNowMock.mockRejectedValue(new ServiceError('upload_limit', 413));
    renderSection();
    await userEvent.click(await screen.findByRole('button', { name: 'Sync now' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'These changes are too large to upload at once. Editors can upload up to 500 MB of new files at a time.',
    );
  });

  test('shows the address as a link that opens the live site', async () => {
    renderSection();
    const link = await screen.findByRole('link', { name: 'notebook.sparktype.site' });
    expect(link).toHaveAttribute('href', 'https://notebook.sparktype.site');
    expect(link).toHaveAttribute('target', '_blank');
  });

  test('says there is no address yet when the site has none', async () => {
    renderSection(null);
    expect(await screen.findByText('No address yet.')).toBeInTheDocument();
  });

  test('shows "Not signed in" and a sign-in button when me() is unauthorized', async () => {
    meMock.mockRejectedValue(new ServiceError('unauthorized'));
    renderSection();
    expect(await screen.findByText('Not signed in')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Sign in' })).toBeInTheDocument();
  });

  test('shows the signed-in email', async () => {
    renderSection();
    expect(await screen.findByText('person@example.com')).toBeInTheDocument();
  });

  test('Sync now calls the engine for this site', async () => {
    renderSection();
    await userEvent.click(await screen.findByRole('button', { name: 'Sync now' }));
    await waitFor(() => expect(syncNowMock).toHaveBeenCalledWith('site-1'));
  });

  test('has no development token field, even in development builds', async () => {
    vi.stubEnv('DEV', true);
    renderSection();
    await screen.findByText('person@example.com');
    expect(screen.queryByLabelText('Development token')).not.toBeInTheDocument();
    vi.unstubAllEnvs();
  });

  test('shows a long detail as truncated plain text with the full text in the title', async () => {
    const detail = `<b>Build failed</b> ${'the builder message goes on. '.repeat(8)}`.trim();
    useServicesSyncStore.setState({ statuses: { 'site-1': { status: 'error', detail } } });
    renderSection();

    const line = await screen.findByTitle(detail);
    expect(line.textContent).toContain('<b>Build failed</b>');
    expect(line.textContent?.endsWith('…')).toBe(true);
    expect(document.querySelector('b')).toBeNull();
  });

  test('skipped files and a detail message are listed', async () => {
    useServicesSyncStore.setState({
      statuses: {
        'site-1': {
          status: 'offline',
          detail: 'You are offline.',
          skipped: [{ path: 'content/huge-video.md', reason: 'too_large', size: 30 * 1024 * 1024 }],
        },
      },
    });
    renderSection();

    expect(await screen.findByText('1 file is too large to sync')).toBeInTheDocument();
    expect(screen.getByText('content/huge-video.md')).toBeInTheDocument();
    expect(screen.getByText('You are offline.')).toBeInTheDocument();
  });

  test('Download a local copy makes a copy and offers to open it', async () => {
    renderSection();
    await userEvent.click(await screen.findByRole('button', { name: 'Download a local copy' }));
    await waitFor(() => expect(duplicateMock).toHaveBeenCalledWith('site-1'));
    expect(toasts.ready).toHaveBeenCalledWith(expect.objectContaining({ name: 'My notebook (copy)' }));
  });

  test('a failed local copy says so', async () => {
    duplicateMock.mockRejectedValue(new Error('disk full'));
    renderSection();
    await userEvent.click(await screen.findByRole('button', { name: 'Download a local copy' }));
    await waitFor(() => expect(toasts.error).toHaveBeenCalledWith("Couldn't download a local copy of My notebook. Try again."));
  });

  test('Remove from Sparktype Cloud asks first, and cancelling removes nothing', async () => {
    renderSection();
    await userEvent.click(await screen.findByRole('button', { name: 'Remove from Sparktype Cloud' }));
    const dialog = await screen.findByRole('alertdialog');
    expect(dialog).toHaveTextContent('Remove My notebook from Sparktype Cloud?');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(deleteSiteMock).not.toHaveBeenCalled();
  });

  test('confirming deletes the cloud site, then stops syncing; the local site is untouched', async () => {
    renderSection();
    await userEvent.click(await screen.findByRole('button', { name: 'Remove from Sparktype Cloud' }));
    await userEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Remove from Sparktype Cloud' }));

    await waitFor(() => expect(deleteSiteMock).toHaveBeenCalledWith('remote-1'));
    await waitFor(() => expect(disconnectMock).toHaveBeenCalledWith('site-1'));
    expect(deleteSiteMock.mock.invocationCallOrder[0]).toBeLessThan(disconnectMock.mock.invocationCallOrder[0]);
  });

  test('if the service refuses, nothing is disconnected and the page says so', async () => {
    deleteSiteMock.mockRejectedValue(new Error('offline'));
    renderSection();
    await userEvent.click(await screen.findByRole('button', { name: 'Remove from Sparktype Cloud' }));
    await userEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Remove from Sparktype Cloud' }));

    expect(await screen.findByRole('alert')).toHaveTextContent("Couldn't remove My notebook from Sparktype Cloud. Nothing was changed.");
    expect(disconnectMock).not.toHaveBeenCalled();
  });
});
