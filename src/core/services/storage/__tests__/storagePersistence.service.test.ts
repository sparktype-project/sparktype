import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ensureStoragePersistence,
  getStoragePersistenceStatus,
  requestStoragePersistence,
  resetStoragePersistenceForTests,
  subscribeToPersistenceRefusal,
  wasPersistenceRefused,
} from '../storagePersistence.service';

function stubStorage(storage: Partial<StorageManager> | undefined) {
  Object.defineProperty(navigator, 'storage', { value: storage, configurable: true });
}

describe('storagePersistence.service', () => {
  beforeEach(() => {
    resetStoragePersistenceForTests();
    localStorage.clear();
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

  it('remembers a refusal across reloads and tells subscribers', async () => {
    stubStorage({ persist: vi.fn().mockResolvedValue(false), persisted: vi.fn().mockResolvedValue(false) });
    const listener = vi.fn();
    const unsubscribe = subscribeToPersistenceRefusal(listener);

    expect(wasPersistenceRefused()).toBe(false);
    await requestStoragePersistence(vi.fn());

    expect(wasPersistenceRefused()).toBe(true);
    expect(listener).toHaveBeenCalled();
    unsubscribe();
  });

  it('forgets the refusal once the browser grants persistence', async () => {
    localStorage.setItem('sparktype:storage-persistence-refused', '1');
    stubStorage({ persist: vi.fn().mockResolvedValue(true), persisted: vi.fn().mockResolvedValue(false) });

    await requestStoragePersistence(vi.fn());

    expect(wasPersistenceRefused()).toBe(false);
  });

  it('shows no toast: a refusal is reported through the notice, not a warning', async () => {
    stubStorage({ persist: vi.fn().mockResolvedValue(false), persisted: vi.fn().mockResolvedValue(false) });
    const { toast } = await import('sonner');
    const warning = vi.spyOn(toast, 'warning');

    ensureStoragePersistence();
    await requestStoragePersistence(vi.fn());

    expect(warning).not.toHaveBeenCalled();
  });
});
