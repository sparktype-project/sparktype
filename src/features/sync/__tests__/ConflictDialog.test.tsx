import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { useServicesSyncStore } from '@/core/services/sync/servicesSyncStore';
import { ConflictDialog } from '../ConflictDialog';
import { ServicesSyncIndicator } from '../ServicesSyncIndicator';

const { resolveConflictsMock, listRevisionsMock, getSyncStateMock } = vi.hoisted(() => ({
  resolveConflictsMock: vi.fn(),
  listRevisionsMock: vi.fn(),
  getSyncStateMock: vi.fn(),
}));

vi.mock('../engineInstance', () => ({
  getSyncEngine: () => ({ resolveConflicts: resolveConflictsMock }),
  getServiceClient: () => ({ listRevisions: listRevisionsMock }),
  getServiceBaseUrl: () => 'http://service.test',
}));

vi.mock('@/core/services/sync/syncState', () => ({
  servicesSyncState: { get: getSyncStateMock },
}));

describe('ConflictDialog', () => {
  beforeEach(() => {
    resolveConflictsMock.mockReset();
    resolveConflictsMock.mockResolvedValue(undefined);
    listRevisionsMock.mockReset();
    listRevisionsMock.mockResolvedValue([]);
    getSyncStateMock.mockReset();
    getSyncStateMock.mockResolvedValue({ remoteSiteId: 'remote-1' });
    useServicesSyncStore.setState({
      statuses: {
        'site-a': { status: 'conflict', conflicts: ['content/a.md', 'content/b.md'] },
      },
    });
  });

  test('names the author of the remote revision', async () => {
    listRevisionsMock.mockResolvedValue([
      { number: 4, author: { name: 'Alex Rivera', isYou: false } },
      { number: 3, author: { name: 'Sam Taylor', isYou: true } },
    ]);
    render(<ConflictDialog siteId="site-a" open onOpenChange={vi.fn()} />);

    expect(await screen.findAllByText('Use the version from Alex Rivera')).toHaveLength(2);
    expect(screen.queryByText('Use the version from Sparktype Services')).not.toBeInTheDocument();
  });

  test('falls back to the current wording when the author is not known', async () => {
    listRevisionsMock.mockResolvedValue([{ number: 4, author: null }]);
    render(<ConflictDialog siteId="site-a" open onOpenChange={vi.fn()} />);

    expect(await screen.findAllByText('Use the version from Sparktype Services')).toHaveLength(2);
    expect(screen.queryByText(/Use the version from Alex/)).not.toBeInTheDocument();
  });

  test('falls back to the current wording when revisions cannot be loaded', async () => {
    listRevisionsMock.mockRejectedValue(new Error('offline'));
    render(<ConflictDialog siteId="site-a" open onOpenChange={vi.fn()} />);

    expect(await screen.findAllByText('Use the version from Sparktype Services')).toHaveLength(2);
  });

  test('sends the chosen resolution per path and keeps Resolve disabled until every path has a choice', async () => {
    const user = userEvent.setup();
    const onOpenChange = vi.fn();

    render(<ConflictDialog siteId="site-a" open onOpenChange={onOpenChange} />);

    const resolve = screen.getByRole('button', { name: 'Resolve conflicts' });
    expect(resolve).toBeDisabled();

    const [aLocal, aRemote, bLocal, bRemote] = screen.getAllByRole('radio');
    await user.click(aLocal);
    expect(resolve).toBeDisabled();
    await user.click(bRemote);
    expect(resolve).toBeEnabled();

    await user.click(resolve);

    expect(resolveConflictsMock).toHaveBeenCalledWith('site-a', {
      'content/a.md': 'keep-local',
      'content/b.md': 'accept-remote',
    });
    expect(aRemote).not.toBeChecked();
    expect(bLocal).not.toBeChecked();
  });

  test('keeps its choices across a status flip and prunes paths that stop conflicting', async () => {
    const user = userEvent.setup();

    render(
      <MemoryRouter>
        <ServicesSyncIndicator siteId="site-a" />
      </MemoryRouter>,
    );

    await user.click(screen.getByRole('button', { name: /Conflict/ }));
    expect(screen.getByText('Resolve sync conflicts')).toBeInTheDocument();
    expect(screen.getByText('a')).toBeInTheDocument();
    expect(screen.getByText('b')).toBeInTheDocument();

    const [aLocal] = screen.getAllByRole('radio');
    await user.click(aLocal);
    expect(aLocal).toBeChecked();

    act(() => {
      useServicesSyncStore.getState().setStatus('site-a', { status: 'syncing' });
    });

    expect(screen.getByText('Resolve sync conflicts')).toBeInTheDocument();
    expect(screen.getByText('a')).toBeInTheDocument();
    expect(aLocal).toBeChecked();

    act(() => {
      useServicesSyncStore.getState().setStatus('site-a', { status: 'conflict' });
    });

    expect(screen.getByText('b')).toBeInTheDocument();
    expect(screen.getAllByRole('radio')[0]).toBeChecked();

    act(() => {
      useServicesSyncStore.getState().setStatus('site-a', { conflicts: ['content/a.md'] });
    });

    expect(screen.getByText('a')).toBeInTheDocument();
    expect(screen.queryByText('b')).not.toBeInTheDocument();
    expect(screen.getAllByRole('radio')).toHaveLength(2);
    expect(screen.getAllByRole('radio')[0]).toBeChecked();
  });
});
