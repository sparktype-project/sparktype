import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { useServicesSyncStore } from '@/core/services/sync/servicesSyncStore';
import { ConflictDialog } from '../ConflictDialog';

const { resolveConflictsMock } = vi.hoisted(() => ({
  resolveConflictsMock: vi.fn(),
}));

vi.mock('../engineInstance', () => ({
  getSyncEngine: () => ({ resolveConflicts: resolveConflictsMock }),
}));

describe('ConflictDialog', () => {
  beforeEach(() => {
    resolveConflictsMock.mockReset();
    resolveConflictsMock.mockResolvedValue(undefined);
    useServicesSyncStore.setState({
      statuses: {
        'site-a': { status: 'conflict', conflicts: ['content/a.md', 'content/b.md'] },
      },
    });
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
});
