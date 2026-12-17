import { beforeEach, describe, expect, test, vi } from 'vitest';

const openRemote = vi.fn();
const initializeSites = vi.fn();

vi.mock('@/features/sync/engineInstance', () => ({ getSyncEngine: () => ({ openRemote }) }));
vi.mock('@/core/state/useAppStore', () => ({
  useAppStore: { getState: () => ({ initializeSites }) },
}));

import { LocalSiteExistsError } from '@/core/services/sync/syncEngine';
import { downloadRemoteSite } from '../downloadRemoteSite';

beforeEach(() => {
  openRemote.mockReset().mockResolvedValue({ siteId: 'l9' });
  initializeSites.mockReset().mockResolvedValue(undefined);
});

describe('downloadRemoteSite', () => {
  test('downloads the cloud site, refreshes the site list and returns the new local id', async () => {
    await expect(downloadRemoteSite('r1')).resolves.toBe('l9');

    expect(openRemote).toHaveBeenCalledWith('r1');
    expect(initializeSites).toHaveBeenCalledTimes(1);
  });

  test('a site that is already on this device returns its existing local id', async () => {
    openRemote.mockRejectedValue(new LocalSiteExistsError('l2'));

    await expect(downloadRemoteSite('r1')).resolves.toBe('l2');
    expect(initializeSites).toHaveBeenCalledTimes(1);
  });

  test('any other failure is rethrown and the list is not refreshed', async () => {
    const failure = new Error('network');
    openRemote.mockRejectedValue(failure);

    await expect(downloadRemoteSite('r1')).rejects.toBe(failure);
    expect(initializeSites).not.toHaveBeenCalled();
  });
});
