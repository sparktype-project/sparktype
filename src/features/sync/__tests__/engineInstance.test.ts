import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { DEFAULT_SERVICE_URL } from '@/core/services/sync/serviceClient';

const meResponse = () =>
  new Response(JSON.stringify({ user: { id: 'user-1', email: 'person@example.com' } }), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });

describe('engineInstance', () => {
  beforeEach(() => {
    vi.resetModules();
    vi.stubGlobal('fetch', vi.fn().mockImplementation(() => Promise.resolve(meResponse())));
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.resetModules();
  });

  test('builds the client with the env base URL when set, otherwise the default', async () => {
    vi.stubEnv('VITE_SPARKTYPE_SERVICE_URL', 'http://localhost:8787');

    const configured = await import('../engineInstance');
    await configured.getServiceClient().me();
    expect(vi.mocked(fetch).mock.calls[0][0]).toBe('http://localhost:8787/v1/me');

    vi.unstubAllEnvs();
    vi.mocked(fetch).mockClear();
    vi.resetModules();

    const fallback = await import('../engineInstance');
    await fallback.getServiceClient().me();
    expect(vi.mocked(fetch).mock.calls[0][0]).toBe(`${DEFAULT_SERVICE_URL}/v1/me`);
  });

  test('creates one engine and registers it for the rest of the app', async () => {
    const register = vi.fn();
    vi.doMock('@/core/services/sync/engineRegistry', () => ({
      registerSyncEngine: register,
      notifySiteOpened: vi.fn(),
    }));

    const instance = await import('../engineInstance');
    const engine = instance.getSyncEngine();

    expect(instance.getSyncEngine()).toBe(engine);
    expect(register).toHaveBeenCalledWith(engine);

    vi.doUnmock('@/core/services/sync/engineRegistry');
  });
});
