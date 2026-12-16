import { renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import {
  createPublicConfigClient,
  loadPublicConfig,
  setPublicConfigClient,
} from '../publicConfigClient';
import { usePublicConfig } from '../usePublicConfig';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('createPublicConfigClient', () => {
  afterEach(() => {
    setPublicConfigClient(null);
  });

  test('reads signUp from /v1/public-config without credentials or auth headers', async () => {
    const fetchImpl = vi.fn(async () => jsonResponse({ signUp: 'open' }));
    const client = createPublicConfigClient({
      baseUrl: 'http://service.test/',
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });

    await expect(client.getPublicConfig()).resolves.toEqual({ signUp: 'open' });

    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('http://service.test/v1/public-config');
    expect(init.method).toBe('GET');
    expect(init.credentials).toBe('omit');
    expect(new Headers(init.headers).get('Authorization')).toBeNull();
  });

  test('reads an invite-only answer', async () => {
    const fetchImpl = vi.fn(async () => jsonResponse({ signUp: 'invite' }));
    const client = createPublicConfigClient({
      baseUrl: 'http://service.test',
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });

    await expect(client.getPublicConfig()).resolves.toEqual({ signUp: 'invite' });
  });

  test.each([
    ['a network failure', () => Promise.reject(new Error('offline'))],
    ['a non-200 answer', () => Promise.resolve(jsonResponse({ signUp: 'open' }, 503))],
    ['a malformed body', () => Promise.resolve(jsonResponse({ signUp: 'sometimes' }))],
    ['a non-record body', () => Promise.resolve(jsonResponse(['open']))],
    ['a non-JSON body', () => Promise.resolve(new Response('not json', { status: 200 }))],
  ])('fails closed to invite on %s', async (_label, respond) => {
    const fetchImpl = vi.fn(respond);
    const client = createPublicConfigClient({
      baseUrl: 'http://service.test',
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });

    await expect(client.getPublicConfig()).resolves.toEqual({ signUp: 'invite' });
  });
});

describe('loadPublicConfig and usePublicConfig', () => {
  afterEach(() => {
    setPublicConfigClient(null);
  });

  test('caches one answer per session across callers', async () => {
    const getPublicConfig = vi.fn(async () => ({ signUp: 'open' as const }));
    setPublicConfigClient({ getPublicConfig });

    await expect(loadPublicConfig()).resolves.toEqual({ signUp: 'open' });
    await expect(loadPublicConfig()).resolves.toEqual({ signUp: 'open' });

    expect(getPublicConfig).toHaveBeenCalledTimes(1);
  });

  test('a failing client resolves to invite and the hook starts closed', async () => {
    const getPublicConfig = vi.fn(async () => {
      throw new Error('offline');
    });
    setPublicConfigClient({ getPublicConfig });

    const { result } = renderHook(() => usePublicConfig());
    expect(result.current).toEqual({ signUp: 'invite' });

    await waitFor(() => expect(getPublicConfig).toHaveBeenCalledTimes(1));
    expect(result.current).toEqual({ signUp: 'invite' });
  });
});
