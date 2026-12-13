import { renderHook, waitFor } from '@testing-library/react';
import { initialAccountState, useAccountStore } from '@/core/services/sync/accountStore';
import { servicesSyncState, type ServicesSyncState } from '@/core/services/sync/syncState';
import { clearMetadataStore } from '@/core/services/storage/siteStorage.service';
import { resetIndexedDbForTests } from '@/test/support/storage';
import { useForeignCloudSite } from '../useForeignCloudSite';

vi.mock('@/features/sync/engineInstance', () => ({
  getServiceClient: vi.fn(),
  setDevToken: vi.fn(async () => {}),
}));

function record(siteId: string, ownerId?: string): ServicesSyncState {
  return {
    siteId,
    remoteSiteId: `remote-${siteId}`,
    ...(ownerId ? { ownerId } : {}),
    lastSyncedRevision: 1,
    baseIndex: {},
    lastBuiltHash: null,
    pending: false,
    status: 'synced',
    lastError: null,
    lastSyncedAt: 1,
  };
}

describe('useForeignCloudSite', () => {
  beforeAll(async () => {
    await resetIndexedDbForTests();
  });

  beforeEach(async () => {
    await clearMetadataStore('servicesSyncState');
    useAccountStore.setState({ ...initialAccountState });
  });

  test('is own while signed out, so the owner can still open the site', async () => {
    await servicesSyncState.save(record('s1', 'user-a'));
    const { result } = renderHook(() => useForeignCloudSite('s1'));
    expect(result.current).toBe('own');
  });

  test('is foreign for a site linked by a different signed-in account', async () => {
    await servicesSyncState.save(record('s1', 'user-a'));
    useAccountStore.setState({ status: 'signed-in', userId: 'user-b' });

    const { result } = renderHook(() => useForeignCloudSite('s1'));

    expect(result.current).toBe('checking');
    await waitFor(() => expect(result.current).toBe('foreign'));
  });

  test('is own for the owner, for a record without an owner and for a local-only site', async () => {
    await servicesSyncState.save(record('mine', 'user-a'));
    await servicesSyncState.save(record('legacy'));
    useAccountStore.setState({ status: 'signed-in', userId: 'user-a' });

    for (const siteId of ['mine', 'legacy', 'local-only']) {
      const { result } = renderHook(() => useForeignCloudSite(siteId));
      await waitFor(() => expect(result.current).toBe('own'));
    }
  });
});
