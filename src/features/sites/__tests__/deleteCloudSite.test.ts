import { beforeEach, describe, expect, test, vi } from 'vitest';
import { ServiceError } from '@/core/services/sync/serviceClient';

const calls: string[] = [];
const deleteSite = vi.fn();
const disconnect = vi.fn();
const deleteSiteAndState = vi.fn();

vi.mock('@/features/sync/engineInstance', () => ({
  getServiceClient: () => ({ deleteSite }),
  getSyncEngine: () => ({ disconnect }),
}));
vi.mock('@/core/state/useAppStore', () => ({
  useAppStore: { getState: () => ({ deleteSiteAndState }) },
}));

import { deleteCloudSite, DeviceCopyNotDeletedError } from '../deleteCloudSite';

beforeEach(() => {
  calls.length = 0;
  deleteSite.mockReset().mockImplementation(async () => void calls.push('cloud'));
  disconnect.mockReset().mockImplementation(async () => void calls.push('disconnect'));
  deleteSiteAndState.mockReset().mockImplementation(async () => void calls.push('device'));
});

describe('deleteCloudSite', () => {
  test('removes the cloud copy first, then disconnects and removes the device copy', async () => {
    await deleteCloudSite({ remoteSiteId: 'r1', localSiteId: 'l1' });

    expect(deleteSite).toHaveBeenCalledWith('r1');
    expect(disconnect).toHaveBeenCalledWith('l1');
    expect(deleteSiteAndState).toHaveBeenCalledWith('l1');
    expect(calls).toEqual(['cloud', 'disconnect', 'device']);
  });

  test('a site with no copy on this device only removes the cloud copy', async () => {
    await deleteCloudSite({ remoteSiteId: 'r1' });

    expect(calls).toEqual(['cloud']);
  });

  test('when the service refuses, nothing on this device is touched and the error is rethrown', async () => {
    const refusal = new ServiceError('offline');
    deleteSite.mockRejectedValue(refusal);

    await expect(deleteCloudSite({ remoteSiteId: 'r1', localSiteId: 'l1' })).rejects.toBe(refusal);

    expect(disconnect).not.toHaveBeenCalled();
    expect(deleteSiteAndState).not.toHaveBeenCalled();
  });

  test('a cloud copy that is already gone counts as deleted', async () => {
    deleteSite.mockRejectedValue(new ServiceError('not_found', 404));

    await deleteCloudSite({ remoteSiteId: 'r1', localSiteId: 'l1' });

    expect(calls).toEqual(['disconnect', 'device']);
  });

  test('a device copy that will not delete is reported after the cloud copy is gone', async () => {
    deleteSiteAndState.mockRejectedValue(new Error('disk'));

    await expect(deleteCloudSite({ remoteSiteId: 'r1', localSiteId: 'l1' })).rejects.toBeInstanceOf(
      DeviceCopyNotDeletedError,
    );
    expect(calls).toEqual(['cloud', 'disconnect']);
  });
});
