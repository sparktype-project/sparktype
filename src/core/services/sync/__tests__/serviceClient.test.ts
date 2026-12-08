import { afterEach, describe, expect, test, vi } from 'vitest';
import {
  createServiceClient,
  DEFAULT_SERVICE_URL,
  ServiceError,
  type PrepareMissing,
  type RemoteSite,
} from '../serviceClient';

const BASE = 'https://api.sparktype.org';
const encoder = new TextEncoder();

interface FetchCall {
  url: string;
  init: RequestInit;
}

const SITE: RemoteSite = {
  id: 'site-1',
  name: 'My site',
  currentRevision: 2,
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-02T00:00:00.000Z',
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function stubFetch(handler: (url: string, init: RequestInit) => Response | Promise<Response>) {
  const calls: FetchCall[] = [];
  const impl = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    const requestInit = init ?? {};
    calls.push({ url, init: requestInit });
    return handler(url, requestInit);
  });
  vi.stubGlobal('fetch', impl);
  return { calls, impl };
}

function serviceRouter(overrides: Record<string, () => Response> = {}) {
  return (url: string, init: RequestInit): Response => {
    const method = init.method ?? 'GET';
    const override = Object.entries(overrides).find(([suffix]) => url.endsWith(suffix));
    if (override) return override[1]();
    if (url.endsWith('/v1/me')) return json({ id: 'user-1', email: 'person@example.com' });
    if (url.endsWith('/v1/sites') && method === 'GET') return json({ sites: [SITE] });
    if (url.endsWith('/v1/sites') && method === 'POST') return json({ site: SITE }, 201);
    if (url.endsWith('/push/prepare')) return json({ missing: [] });
    if (url.endsWith('/push/commit')) return json({ revision: 3, idempotent: false }, 200);
    if (url.endsWith('/download')) return json({ urls: {} });
    if (/\/revisions\/\d+$/.test(url)) return json({ trees: { source: {} } });
    if (/\/v1\/sites\/[^/]+$/.test(url)) return json({ site: SITE });
    return new Response(null, { status: 500 });
  };
}

async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
  const digest = await globalThis.crypto.subtle.digest('SHA-256', buffer);
  return Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('');
}

function headersOf(call: FetchCall): Record<string, string> {
  return (call.init.headers as Record<string, string> | undefined) ?? {};
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('createServiceClient', () => {
  test('DEFAULT_SERVICE_URL points at the production API', () => {
    expect(DEFAULT_SERVICE_URL).toBe('https://api.sparktype.org');
  });

  test('ServiceError carries a code, a status and a fixed message', () => {
    const error = new ServiceError('stale', 409);

    expect(error).toBeInstanceOf(Error);
    expect(error.name).toBe('ServiceError');
    expect(error.code).toBe('stale');
    expect(error.status).toBe(409);
    expect(error.message.length).toBeGreaterThan(0);
  });

  test('sends cookies and the bearer token on every API call, joining a trailing-slash base URL', async () => {
    const { calls } = stubFetch(serviceRouter());
    const client = createServiceClient({
      baseUrl: 'https://api.sparktype.org/',
      getToken: () => 'token-abc',
    });

    await client.me();
    await client.listSites();
    await client.createSite('My site');
    await client.getSite('site-1');
    await client.prepare('site-1', { baseRevision: null, trees: { source: {} } });
    await client.commit('site-1', { baseRevision: null, trees: { source: {} } });
    await client.getManifest('site-1', 2);
    await client.downloadBlobs('site-1', 2, []);

    expect(calls).toHaveLength(7);
    expect(calls.map((call) => call.url)).toEqual([
      `${BASE}/v1/me`,
      `${BASE}/v1/sites`,
      `${BASE}/v1/sites`,
      `${BASE}/v1/sites/site-1`,
      `${BASE}/v1/sites/site-1/push/prepare`,
      `${BASE}/v1/sites/site-1/push/commit`,
      `${BASE}/v1/sites/site-1/revisions/2`,
    ]);
    for (const call of calls) {
      expect(call.init.credentials).toBe('include');
      expect(headersOf(call).Authorization).toBe('Bearer token-abc');
    }
  });

  test('sends no Authorization header without a token', async () => {
    const { calls } = stubFetch(() => json({ sites: [] }));

    await createServiceClient({ baseUrl: BASE, getToken: () => null }).listSites();

    expect(headersOf(calls[0])).toEqual({});
    expect(calls[0].init.credentials).toBe('include');
  });

  test('uses the injected fetchImpl instead of the global fetch', async () => {
    const globalFetch = vi.fn();
    vi.stubGlobal('fetch', globalFetch);
    const impl = vi.fn(async () => json({ sites: [] }));

    await createServiceClient({
      baseUrl: BASE,
      fetchImpl: impl as unknown as typeof fetch,
    }).listSites();

    expect(impl).toHaveBeenCalledTimes(1);
    expect(globalFetch).not.toHaveBeenCalled();
  });

  test('reads list, me, site, manifest, prepare and commit bodies', async () => {
    const trees = {
      source: { 'content/a.md': { hash: 'hash-a', size: 3 } },
      built: { 'index.html': { hash: 'hash-b', size: 4 } },
    };
    const missing: PrepareMissing[] = [
      {
        hash: 'hash-a',
        size: 3,
        uploadUrl: 'https://bucket.example/a?X-Amz-Signature=sig',
        headers: { 'x-amz-checksum-sha256': 'checksum', 'content-type': 'application/octet-stream' },
      },
    ];
    const { calls } = stubFetch((url) => {
      if (url.endsWith('/me')) return json({ id: 'user-1', email: 'person@example.com' });
      if (url.endsWith('/revisions/2')) return json({ trees });
      if (url.endsWith('/push/prepare')) return json({ missing });
      if (url.endsWith('/push/commit')) return json({ revision: 7, idempotent: true });
      if (url.endsWith('/v1/sites')) return json({ sites: [SITE] });
      return json({ site: SITE });
    });
    const client = createServiceClient({ baseUrl: BASE });

    expect(await client.me()).toEqual({ id: 'user-1', email: 'person@example.com' });
    expect(await client.listSites()).toEqual([SITE]);
    expect(await client.getSite('site-1')).toEqual(SITE);
    expect(await client.getManifest('site-1', 2)).toEqual(trees);
    expect(await client.prepare('site-1', { baseRevision: 4, trees: { source: trees.source } })).toEqual(
      missing,
    );
    expect(
      await client.commit('site-1', {
        baseRevision: 4,
        trees: { source: trees.source },
        message: 'A change',
      }),
    ).toEqual({ revision: 7, idempotent: true });

    const prepareCall = calls.find((call) => call.url.endsWith('/push/prepare'))!;
    expect(JSON.parse(String(prepareCall.init.body))).toEqual({
      baseRevision: 4,
      trees: { source: trees.source },
    });
    const commitCall = calls.find((call) => call.url.endsWith('/push/commit'))!;
    expect(JSON.parse(String(commitCall.init.body))).toEqual({
      baseRevision: 4,
      trees: { source: trees.source },
      message: 'A change',
    });
  });

  test('createSite posts the name and returns the created site', async () => {
    const { calls } = stubFetch(() => json({ site: SITE }, 201));

    const created = await createServiceClient({ baseUrl: BASE }).createSite('My site');

    expect(created).toEqual(SITE);
    expect(calls[0].init.method).toBe('POST');
    expect(headersOf(calls[0])['Content-Type']).toBe('application/json');
    expect(JSON.parse(String(calls[0].init.body))).toEqual({ name: 'My site' });
  });

  test('deleteSite sends DELETE with credentials and accepts an empty 204', async () => {
    const { calls } = stubFetch((url) => {
      if (url.endsWith('/v1/sites/site-1')) return new Response(null, { status: 204 });
      return new Response(null, { status: 500 });
    });

    await expect(
      createServiceClient({ baseUrl: BASE }).deleteSite('site-1'),
    ).resolves.toBeUndefined();

    expect(calls).toHaveLength(1);
    expect(calls[0].init.method).toBe('DELETE');
    expect(calls[0].init.credentials).toBe('include');
    expect(calls[0].init.body).toBeUndefined();
    expect(calls[0].url).toBe(`${BASE}/v1/sites/site-1`);
  });

  test('encodes path segments and escapes the site id', async () => {
    const { calls } = stubFetch(() => json({ site: SITE }));

    await createServiceClient({ baseUrl: BASE }).getSite('site/one two');

    expect(calls[0].url).toBe(`${BASE}/v1/sites/site%2Fone%20two`);
  });

  test.each([
    [409, 'stale', '{"error":"stale"}'],
    [422, 'missing_blobs', '{"error":"missing_blobs"}'],
    [422, 'invalid', '{"error":"something_else"}'],
    [422, 'invalid', ''],
    [413, 'too_large', ''],
    [401, 'unauthorized', ''],
    [404, 'not_found', ''],
    [400, 'invalid', ''],
    [403, 'invalid', 'forbidden'],
    [500, 'server', '<html>bad gateway</html>'],
    [503, 'server', ''],
  ])('maps HTTP %i to ServiceError(%s) without throwing a parse error', async (status, code, body) => {
    stubFetch(() => new Response(body === '' ? null : body, { status }));
    const client = createServiceClient({ baseUrl: BASE });

    const error = await client.getSite('site-1').catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(ServiceError);
    expect((error as ServiceError).code).toBe(code);
    expect((error as ServiceError).status).toBe(status);
  });

  test('maps a rejected fetch to offline', async () => {
    stubFetch(() => {
      throw new TypeError('Failed to fetch');
    });
    const client = createServiceClient({ baseUrl: BASE });

    await expect(client.me()).rejects.toMatchObject({ code: 'offline' });
  });

  test('uploadBlob PUTs exactly the returned headers and bytes without cookies or a token', async () => {
    const bytes = encoder.encode('blob body');
    const headers = {
      'x-amz-checksum-sha256': 'checksum',
      'content-type': 'application/octet-stream',
    };
    const missing: PrepareMissing = {
      hash: 'hash-a',
      size: bytes.byteLength,
      uploadUrl: 'https://bucket.example/object?X-Amz-Signature=sig',
      headers,
    };
    const { calls } = stubFetch(() => new Response(null, { status: 200 }));

    await createServiceClient({ baseUrl: BASE, getToken: () => 'tok' }).uploadBlob(missing, bytes);

    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe(missing.uploadUrl);
    expect(calls[0].init.method).toBe('PUT');
    expect(calls[0].init.credentials).toBe('omit');
    expect(calls[0].init.headers).toEqual(headers);
    expect(headersOf(calls[0])).not.toHaveProperty('Authorization');
    expect(calls[0].init.body).toBe(bytes);
  });

  test.each([
    [400, 'missing_blobs'],
    [403, 'missing_blobs'],
    [422, 'server'],
    [500, 'server'],
  ])('uploadBlob maps HTTP %i to ServiceError(%s)', async (status, code) => {
    stubFetch(() => new Response(null, { status }));
    const missing: PrepareMissing = {
      hash: 'hash-a',
      size: 1,
      uploadUrl: 'https://bucket.example/object?X-Amz-Signature=sig',
      headers: {},
    };

    const error = await createServiceClient({ baseUrl: BASE })
      .uploadBlob(missing, new Uint8Array([1]))
      .catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(ServiceError);
    expect((error as ServiceError).code).toBe(code);
  });

  test('maps a rejected upload fetch to offline', async () => {
    stubFetch(() => {
      throw new TypeError('Failed to fetch');
    });
    const missing: PrepareMissing = {
      hash: 'hash-a',
      size: 1,
      uploadUrl: 'https://bucket.example/object?X-Amz-Signature=sig',
      headers: {},
    };

    await expect(
      createServiceClient({ baseUrl: BASE }).uploadBlob(missing, new Uint8Array([1])),
    ).rejects.toMatchObject({ code: 'offline' });
  });

  test('downloadBlobs batches hashes in groups of 500 and verifies each body', async () => {
    const bodies = new Map<string, Uint8Array>();
    for (let index = 0; index < 1001; index += 1) {
      const bytes = encoder.encode(`body-${index}`);
      bodies.set(await sha256Hex(bytes), bytes);
    }
    const urls = Object.fromEntries(
      Array.from(bodies.keys()).map((hash) => [
        hash,
        `https://bucket.example/${hash}?X-Amz-Signature=sig`,
      ]),
    );
    const { calls } = stubFetch((url) => {
      if (url.endsWith('/download')) return json({ urls });
      const hash = new URL(url).pathname.split('/').filter(Boolean).pop() ?? '';
      const bytes = bodies.get(hash);
      return bytes ? new Response(bytes, { status: 200 }) : new Response(null, { status: 404 });
    });
    const client = createServiceClient({ baseUrl: BASE, getToken: () => 'tok' });

    const result = await client.downloadBlobs('site-1', 5, Array.from(bodies.keys()));

    const downloadCalls = calls.filter((call) => call.url.endsWith('/download'));
    expect(downloadCalls).toHaveLength(3);
    expect(
      downloadCalls.map((call) => (JSON.parse(String(call.init.body)) as { hashes: string[] }).hashes.length),
    ).toEqual([500, 500, 1]);
    for (const call of downloadCalls) {
      expect(call.init.credentials).toBe('include');
      expect(headersOf(call).Authorization).toBe('Bearer tok');
    }

    const objectCalls = calls.filter((call) => call.url.startsWith('https://bucket.example/'));
    expect(objectCalls).toHaveLength(1001);
    for (const call of objectCalls) {
      expect(call.init.credentials).toBe('omit');
      expect(headersOf(call)).not.toHaveProperty('Authorization');
    }

    expect(result.size).toBe(1001);
    for (const [hash, bytes] of result) {
      expect(Array.from(bytes)).toEqual(Array.from(bodies.get(hash)!));
    }
  });

  test('downloadBlobs throws ServiceError(server) when a body does not match its hash', async () => {
    const hash = await sha256Hex(encoder.encode('expected'));
    const url = 'https://bucket.example/blob?X-Amz-Signature=sig';
    stubFetch((requestUrl) =>
      requestUrl.endsWith('/download')
        ? json({ urls: { [hash]: url } })
        : new Response(encoder.encode('tampered'), { status: 200 }),
    );

    const error = await createServiceClient({ baseUrl: BASE })
      .downloadBlobs('site-1', 1, [hash])
      .catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(ServiceError);
    expect((error as ServiceError).code).toBe('server');
  });

  test('never puts a URL or token in an error message', async () => {
    const signedUrl = 'https://bucket.example/object?X-Amz-Signature=deadbeef';
    const token = 'tok_secret_value';
    const messages: string[] = [];

    stubFetch(() => new Response(null, { status: 403 }));
    const uploadError = await createServiceClient({ baseUrl: BASE, getToken: () => token })
      .uploadBlob(
        { hash: 'hash-a', size: 1, uploadUrl: signedUrl, headers: {} },
        new Uint8Array([1]),
      )
      .catch((caught: unknown) => caught);
    messages.push((uploadError as ServiceError).message);

    stubFetch(() => new Response(null, { status: 500 }));
    const apiError = await createServiceClient({ baseUrl: BASE, getToken: () => token })
      .getSite('site-1')
      .catch((caught: unknown) => caught);
    messages.push((apiError as ServiceError).message);

    const hash = await sha256Hex(encoder.encode('expected'));
    stubFetch((url) =>
      url.endsWith('/download')
        ? json({ urls: { [hash]: signedUrl } })
        : new Response(null, { status: 403 }),
    );
    const downloadError = await createServiceClient({ baseUrl: BASE, getToken: () => token })
      .downloadBlobs('site-1', 1, [hash])
      .catch((caught: unknown) => caught);
    messages.push((downloadError as ServiceError).message);

    for (const message of messages) {
      expect(message).not.toContain('X-Amz-Signature');
      expect(message).not.toContain('bucket.example');
      expect(message).not.toContain(token);
      expect(message).not.toContain('api.sparktype.org');
      expect(message.length).toBeGreaterThan(0);
    }
  });
});
