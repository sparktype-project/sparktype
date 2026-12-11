import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ensureStoragePersistence,
  getStoragePersistenceStatus,
  requestStoragePersistence,
  resetStoragePersistenceForTests,
  withoutPersistenceWarning,
} from '../storagePersistence.service';
import { servicesSyncState } from '@/core/services/sync/syncState';

const { toastWarning } = vi.hoisted(() => ({ toastWarning: vi.fn() }));
vi.mock('sonner', () => ({ toast: { warning: toastWarning } }));
vi.mock('@/core/services/sync/syncState', () => ({ servicesSyncState: { get: vi.fn() } }));

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

function stubStorage(storage: Partial<StorageManager> | undefined) {
  Object.defineProperty(navigator, 'storage', { value: storage, configurable: true });
}

describe('storagePersistence.service', () => {
  beforeEach(() => {
    resetStoragePersistenceForTests();
    toastWarning.mockClear();
    vi.mocked(servicesSyncState.get).mockReset().mockResolvedValue(null);
  });
  afterEach(() => stubStorage(undefined));

  it('reports persisted and stays quiet when the browser grants persistence', async () => {
    const persist = vi.fn().mockResolvedValue(true);
    stubStorage({ persist, persisted: vi.fn().mockResolvedValue(false) });
    const onRefused = vi.fn();

    await expect(requestStoragePersistence(onRefused)).resolves.toBe('persisted');
    expect(onRefused).not.toHaveBeenCalled();
  });

  it('reports best-effort and notifies once when the browser refuses', async () => {
    const persist = vi.fn().mockResolvedValue(false);
    stubStorage({ persist, persisted: vi.fn().mockResolvedValue(false) });
    const onRefused = vi.fn();

    await expect(requestStoragePersistence(onRefused)).resolves.toBe('best-effort');
    await requestStoragePersistence(onRefused);
    expect(persist).toHaveBeenCalledTimes(1);
    expect(onRefused).toHaveBeenCalledTimes(1);
  });

  it('does not ask again when storage is already persistent', async () => {
    const persist = vi.fn();
    stubStorage({ persist, persisted: vi.fn().mockResolvedValue(true) });

    await expect(requestStoragePersistence(vi.fn())).resolves.toBe('persisted');
    expect(persist).not.toHaveBeenCalled();
  });

  it('treats a missing API as best-effort without a refusal notice', async () => {
    stubStorage(undefined);
    const onRefused = vi.fn();

    await expect(requestStoragePersistence(onRefused)).resolves.toBe('best-effort');
    expect(onRefused).not.toHaveBeenCalled();
  });

  it('swallows API errors and reports best-effort without a refusal notice', async () => {
    stubStorage({
      persist: vi.fn().mockRejectedValue(new Error('SecurityError')),
      persisted: vi.fn().mockResolvedValue(false),
    });
    const onRefused = vi.fn();

    await expect(requestStoragePersistence(onRefused)).resolves.toBe('best-effort');
    expect(onRefused).not.toHaveBeenCalled();
  });

  it('reads the live status for site settings', async () => {
    stubStorage({ persisted: vi.fn().mockResolvedValue(true) });
    await expect(getStoragePersistenceStatus()).resolves.toBe('persisted');

    stubStorage({ persisted: vi.fn().mockResolvedValue(false) });
    await expect(getStoragePersistenceStatus()).resolves.toBe('best-effort');

    stubStorage(undefined);
    await expect(getStoragePersistenceStatus()).resolves.toBe('best-effort');
  });

  describe('ensureStoragePersistence warning', () => {
    function refuse() {
      stubStorage({ persist: vi.fn().mockResolvedValue(false), persisted: vi.fn().mockResolvedValue(false) });
    }

    it('warns once when the browser refuses and the site only lives on this device', async () => {
      refuse();
      ensureStoragePersistence('local-site');
      ensureStoragePersistence('local-site');
      await flush();
      expect(toastWarning).toHaveBeenCalledTimes(1);
    });

    it('stays quiet for a site that syncs to the cloud', async () => {
      refuse();
      vi.mocked(servicesSyncState.get).mockResolvedValue({ siteId: 'cloud-site' } as never);
      ensureStoragePersistence('cloud-site');
      await flush();
      expect(toastWarning).not.toHaveBeenCalled();
    });

    it('stays quiet while a cloud site is being created, then warns for a later local save', async () => {
      refuse();
      await withoutPersistenceWarning(async () => {
        ensureStoragePersistence('new-cloud-site');
        await flush();
      });
      expect(toastWarning).not.toHaveBeenCalled();

      ensureStoragePersistence('local-site');
      await flush();
      expect(toastWarning).toHaveBeenCalledTimes(1);
    });

    it('stays quiet when the browser grants persistence', async () => {
      stubStorage({ persist: vi.fn().mockResolvedValue(true), persisted: vi.fn().mockResolvedValue(false) });
      ensureStoragePersistence('local-site');
      await flush();
      expect(toastWarning).not.toHaveBeenCalled();
    });
  });
});
