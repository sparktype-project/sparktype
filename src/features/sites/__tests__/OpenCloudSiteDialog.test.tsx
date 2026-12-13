import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { ServiceError } from '@/core/services/sync/serviceClient';
import { LocalSiteExistsError } from '@/core/services/sync/syncEngine';
import { OpenCloudSiteDialog } from '../OpenCloudSiteDialog';

vi.mock('@/features/sync/TurnstileWidget', () => ({
  TurnstileWidget: ({ onToken }: { onToken: (token: string | null) => void }) => (
    <button type="button" onClick={() => onToken('captcha-token')}>
      Turnstile test token
    </button>
  ),
}));

const { openRemoteMock } = vi.hoisted(() => ({ openRemoteMock: vi.fn() }));

vi.mock('@/features/sync/engineInstance', () => ({
  getSyncEngine: () => ({ openRemote: openRemoteMock }),
  getServiceBaseUrl: () => 'http://service.test',
}));

const remoteSite = { id: 'remote-1', name: 'Harbour Cafe' };

interface Deferred {
  resolve(value: { siteId: string }): void;
  reject(error: unknown): void;
  options: { onProgress?(progress: { done: number; total: number }): void };
}

/** A download held open so the test can drive progress and completion. */
function holdDownload(): Deferred {
  let resolve!: Deferred['resolve'];
  let reject!: Deferred['reject'];
  let options!: Deferred['options'];

  openRemoteMock.mockImplementation(
    (_id: string, nextOptions: Deferred['options']) => {
      options = nextOptions;
      return new Promise<{ siteId: string }>((res, rej) => {
        resolve = res;
        reject = rej;
      });

    },
  );

  return {
    resolve: (value) => resolve(value),
    reject: (error) => reject(error),
    get options() {
      return options;
    },
  };
}

function renderDialog(onOpenChange = vi.fn(), onOpened = vi.fn()) {
  return render(
    <OpenCloudSiteDialog
      open
      onOpenChange={onOpenChange}
      remoteSite={remoteSite}
      onOpened={onOpened}
    />,
  );
}

describe('OpenCloudSiteDialog', () => {
  beforeEach(() => {
    openRemoteMock.mockReset();
    localStorage.clear();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  test('starts the download and shows a real progress bar with file counts', async () => {
    const download = holdDownload();
    renderDialog();

    await waitFor(() => expect(openRemoteMock).toHaveBeenCalledWith('remote-1', expect.anything()));
    expect(screen.getByText('Downloading Harbour Cafe')).toBeInTheDocument();
    expect(screen.getByText(/This only happens the first time you open it here/)).toBeInTheDocument();

    const progress = screen.getByRole('progressbar');
    expect(progress).toHaveAttribute('aria-valuenow', '0');

    act(() => download.options.onProgress?.({ done: 2, total: 5 }));

    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '2');
    expect(screen.getByText('So you can edit it on this device. 2 of 5 files.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeInTheDocument();
  });

  test('calls onOpened and closes when the download completes', async () => {
    const download = holdDownload();
    const onOpenChange = vi.fn();
    const onOpened = vi.fn();
    renderDialog(onOpenChange, onOpened);

    await waitFor(() => expect(openRemoteMock).toHaveBeenCalled());
    act(() => download.resolve({ siteId: 'local-1' }));

    await waitFor(() => expect(onOpened).toHaveBeenCalledWith('local-1'));
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  test('shows the sign-in state when the service says unauthorized', async () => {
    openRemoteMock.mockRejectedValue(new ServiceError('unauthorized'));
    renderDialog();

    expect(await screen.findByText('Sign in to open this site')).toBeInTheDocument();

    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Sign in' }));

    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeInTheDocument();
  });

  test('treats LocalSiteExistsError as success with the existing local id', async () => {
    openRemoteMock.mockRejectedValue(new LocalSiteExistsError('local-9'));
    const onOpenChange = vi.fn();
    const onOpened = vi.fn();
    renderDialog(onOpenChange, onOpened);

    await waitFor(() => expect(onOpened).toHaveBeenCalledWith('local-9'));
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  test('explains an offline failure and retries the download', async () => {
    openRemoteMock
      .mockRejectedValueOnce(new ServiceError('offline'))
      .mockResolvedValueOnce({ siteId: 'local-2' });
    const onOpened = vi.fn();
    renderDialog(vi.fn(), onOpened);

    expect(
      await screen.findByText(
        "We couldn't download Harbour Cafe. Check your connection and try again.",
      ),
    ).toBeInTheDocument();

    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Try again' }));

    await waitFor(() => expect(openRemoteMock).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(onOpened).toHaveBeenCalledWith('local-2'));
  });

  test('uses the same failure message for any other error', async () => {
    openRemoteMock.mockRejectedValue(new ServiceError('server'));
    renderDialog();

    expect(
      await screen.findByText(
        "We couldn't download Harbour Cafe. Check your connection and try again.",
      ),
    ).toBeInTheDocument();
  });

  test('Cancel closes and ignores a download that finishes afterwards', async () => {
    const download = holdDownload();
    const onOpenChange = vi.fn();
    const onOpened = vi.fn();
    renderDialog(onOpenChange, onOpened);

    await waitFor(() => expect(openRemoteMock).toHaveBeenCalled());
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Cancel' }));

    expect(onOpenChange).toHaveBeenCalledWith(false);

    act(() => download.resolve({ siteId: 'local-late' }));
    await waitFor(() => expect(openRemoteMock).toHaveBeenCalled());
    expect(onOpened).not.toHaveBeenCalled();
    expect(screen.queryByText(/couldn't download/i)).not.toBeInTheDocument();
  });

  test('does nothing without a remote site', () => {
    render(
      <OpenCloudSiteDialog
        open
        onOpenChange={vi.fn()}
        remoteSite={null}
        onOpened={vi.fn()}
      />,
    );

    expect(openRemoteMock).not.toHaveBeenCalled();
  });

  test('remembers the email a link was sent to', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('', { status: 200 })));
    openRemoteMock.mockRejectedValue(new ServiceError('unauthorized'));
    renderDialog();

    expect(await screen.findByText('Sign in to open this site')).toBeInTheDocument();

    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Sign in' }));
    await user.type(screen.getByLabelText('Email'), 'alex@example.com');
    await user.click(screen.getByRole('button', { name: 'Turnstile test token' }));
    // The first click switches to the email-only form; the second sends the link.
    await user.click(screen.getByRole('button', { name: 'Email me a sign-in link' }));
    await user.click(screen.getByRole('button', { name: 'Email me a sign-in link' }));

    expect(await screen.findByText('Check your email')).toBeInTheDocument();
    expect(localStorage.getItem('sparktype:last-signin-email')).toBe('alex@example.com');
  });
});
