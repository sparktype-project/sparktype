import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import StorageNoticeBanner from '../StorageNoticeBanner';

const { exportBackupMock } = vi.hoisted(() => ({ exportBackupMock: vi.fn() }));
vi.mock('../useBackupExport', () => ({ useBackupExport: () => exportBackupMock }));

const REFUSED_KEY = 'sparktype:storage-persistence-refused';
const REMINDERS_KEY = 'sparktype:backup-reminders';
const NOW = Date.parse('2026-12-11T12:00:00.000Z');

const oneSite = [{ siteId: 'a', title: 'Garden log' }];
const twoSites = [...oneSite, { siteId: 'b', title: 'Portfolio draft' }];

describe('StorageNoticeBanner', () => {
  beforeEach(() => {
    localStorage.clear();
    exportBackupMock.mockReset();
  });

  it('shows nothing until the browser has refused to protect the data', () => {
    render(<StorageNoticeBanner sites={oneSite} now={() => NOW} />);
    expect(screen.queryByRole('complementary', { name: 'Backup reminder' })).not.toBeInTheDocument();
  });

  it('shows nothing when no site only lives on this device', () => {
    localStorage.setItem(REFUSED_KEY, '1');
    render(<StorageNoticeBanner sites={[]} now={() => NOW} />);
    expect(screen.queryByText(/may clear data/)).not.toBeInTheDocument();
  });

  it('reminds the person and backs up the only local site in one step', async () => {
    localStorage.setItem(REFUSED_KEY, '1');
    const user = userEvent.setup();
    render(<StorageNoticeBanner sites={oneSite} now={() => NOW} />);

    expect(
      screen.getByText('Your browser may clear data stored on this device. Back up your local sites.'),
    ).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Back up site' }));
    expect(exportBackupMock).toHaveBeenCalledWith('a');
  });

  it('lets the person choose which site to back up when there are several', async () => {
    localStorage.setItem(REFUSED_KEY, '1');
    const user = userEvent.setup();
    render(<StorageNoticeBanner sites={twoSites} now={() => NOW} />);

    await user.click(screen.getByRole('button', { name: 'Back up a site' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Portfolio draft' }));
    expect(exportBackupMock).toHaveBeenCalledWith('b');
  });

  it('goes away for a day when dismissed and stays away while reminders are off', async () => {
    localStorage.setItem(REFUSED_KEY, '1');
    const user = userEvent.setup();
    render(<StorageNoticeBanner sites={oneSite} now={() => NOW} />);

    await user.click(screen.getByRole('button', { name: 'Remind me tomorrow' }));
    expect(screen.queryByText(/may clear data/)).not.toBeInTheDocument();
    expect(JSON.parse(localStorage.getItem(REMINDERS_KEY) ?? '{}').snoozedUntil).toBe(
      NOW + 24 * 60 * 60 * 1000,
    );
  });

  it('stays hidden when backup reminders are turned off', () => {
    localStorage.setItem(REFUSED_KEY, '1');
    localStorage.setItem(REMINDERS_KEY, JSON.stringify({ enabled: false, snoozedUntil: null }));
    render(<StorageNoticeBanner sites={oneSite} now={() => NOW} />);
    expect(screen.queryByText(/may clear data/)).not.toBeInTheDocument();
  });
});
