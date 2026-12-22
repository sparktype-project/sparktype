/**
 * The local side of a deleted account: no sign-out request, because the service has already
 * revoked every session, and one retry of the cloud-site purge before the deletion is called
 * complete.
 */
import { beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';
import { resetIndexedDbForTests } from '@/test/support/storage';
import { clearMetadataStore } from '@/core/services/storage/siteStorage.service';
import { initialAccountState, useAccountStore } from '../accountStore';
import { useServicesSyncStore } from '../servicesSyncStore';

const { purgeMock } = vi.hoisted(() => ({ purgeMock: vi.fn() }));

vi.mock('../cloudCache', () => ({
  purgeCloudSites: purgeMock,
  cloudSiteName: vi.fn(async () => 'Site'),
  reportSiteRemoved: vi.fn(),
}));

vi.mock('@/features/sync/engineInstance', () => ({
  getServiceClient: vi.fn(() => {
    throw new Error('the real service client must not be used in these tests');
  }),
  setDevToken: vi.fn(async () => {}),
}));

const failure = [{ siteId: 'site-1', error: new Error('IndexedDB refused') }];

describe('forgetDeletedAccount', () => {
  beforeAll(async () => {
    await resetIndexedDbForTests();
  });

  beforeEach(async () => {
    await clearMetadataStore('servicesSyncState');
    useAccountStore.setState({ ...initialAccountState, status: 'signed-in' });
    useServicesSyncStore.setState({ statuses: {} });
    purgeMock.mockReset();
  });

  test('a purge that fails once is retried, and the deletion is clean', async () => {
    purgeMock
      .mockResolvedValueOnce({ purged: [], failed: failure })
      .mockResolvedValueOnce({ purged: ['site-1'], failed: [] });

    const result = await useAccountStore.getState().forgetDeletedAccount();

    expect(purgeMock).toHaveBeenCalledTimes(2);
    expect(result).toEqual({ ok: true, purgeFailed: [] });
  });

  test('a purge that keeps failing is reported rather than hidden', async () => {
    purgeMock.mockResolvedValue({ purged: [], failed: failure });

    const result = await useAccountStore.getState().forgetDeletedAccount();

    expect(purgeMock).toHaveBeenCalledTimes(2);
    expect(result).toEqual({ ok: true, purgeFailed: ['site-1'] });
    expect(useAccountStore.getState().status).toBe('signed-out');
  });
});
