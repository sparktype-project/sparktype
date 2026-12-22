import { afterEach, describe, expect, test, vi } from 'vitest';
import {
  createServiceClient,
  DEFAULT_SERVICE_URL,
  ServiceError,
  type PrepareMissing,
  type RemoteSite,
} from '../serviceClient';
import { onTermsNotAccepted } from '../termsGate';

const BASE = 'https://api.sparktype.org';
const encoder = new TextEncoder();

interface FetchCall {
  url: string;
  init: RequestInit;
}

const SITE: RemoteSite = {
  id: 'site-1',
  name: 'My site',
  slug: 'my-site',
  currentRevision: 2,
  liveRevision: 2,
  online: false,
  onlineAt: null,
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-02T00:00:00.000Z',
  url: 'https://my-site.sparktype.site',
  role: 'owner',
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
    if (new URL(url).pathname === '/v1/sites' && method === 'GET') return json({ sites: [SITE] });
    if (new URL(url).pathname === '/v1/sites' && method === 'POST') return json({ site: SITE }, 201);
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
      `${BASE}/v1/sites?shared=1`,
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
      if (new URL(url).pathname === '/v1/sites') return json({ sites: [SITE] });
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
    [403, 'forbidden', 'forbidden'],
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

  test('a service message replaces the fixed text only when it is present', async () => {
    stubFetch(() => json({ error: 'site_suspended', message: 'This site is suspended.' }, 403));

    const error = (await createServiceClient({ baseUrl: BASE })
      .getSite('site-1')
      .catch((caught: unknown) => caught)) as ServiceError;

    expect(error.code).toBe('suspended');
    expect(error.message).toBe('This site is suspended.');
  });

  test('a missing service message falls back to the fixed text', () => {
    expect(new ServiceError('suspended').message).toBe(
      'This account or site is suspended in Sparktype Services.',
    );
    expect(new ServiceError('payment_required').message.length).toBeGreaterThan(0);
    expect(new ServiceError('site_limit_reached').message.length).toBeGreaterThan(0);
    expect(new ServiceError('slug_taken').message.length).toBeGreaterThan(0);
    expect(new ServiceError('slug_invalid').message.length).toBeGreaterThan(0);
    expect(new ServiceError('forbidden').message.length).toBeGreaterThan(0);
  });
});

describe('service error mappings', () => {
  async function errorFor(status: number, body: unknown): Promise<ServiceError> {
    stubFetch(() => json(body, status));
    return (await createServiceClient({ baseUrl: BASE })
      .createSite('My site')
      .catch((caught: unknown) => caught)) as ServiceError;
  }

  test('402 subscription_required becomes payment_required', async () => {
    const error = await errorFor(402, {
      error: 'subscription_required',
      message: 'A Sparktype Cloud subscription is required.',
    });

    expect(error).toMatchObject({
      code: 'payment_required',
      status: 402,
      message: 'A Sparktype Cloud subscription is required.',
    });
  });

  test('402 site_limit_reached becomes site_limit_reached', async () => {
    const error = await errorFor(402, {
      error: 'site_limit_reached',
      message: 'This plan allows 10 sites. Delete one to create another.',
    });

    expect(error).toMatchObject({
      code: 'site_limit_reached',
      status: 402,
      message: 'This plan allows 10 sites. Delete one to create another.',
    });
  });

  test('any other 402 becomes payment_required', async () => {
    const error = await errorFor(402, { error: 'something_else' });

    expect(error).toMatchObject({ code: 'payment_required', status: 402 });
  });

  test('403 account_suspended becomes suspended and keeps the message', async () => {
    const error = await errorFor(403, {
      error: 'account_suspended',
      message: 'This account is suspended.',
    });

    expect(error).toMatchObject({
      code: 'suspended',
      status: 403,
      message: 'This account is suspended.',
    });
  });

  test('403 site_suspended becomes suspended and keeps the message', async () => {
    const error = await errorFor(403, {
      error: 'site_suspended',
      message: 'This site is suspended.',
    });

    expect(error).toMatchObject({
      code: 'suspended',
      status: 403,
      message: 'This site is suspended.',
    });
  });

  test('any other 403 becomes forbidden', async () => {
    const error = await errorFor(403, { error: 'not_your_site' });

    expect(error).toMatchObject({ code: 'forbidden', status: 403 });
  });

  test('403 terms_not_accepted becomes its own code without opening the dialog', async () => {
    const heard = vi.fn();
    const unsubscribe = onTermsNotAccepted(heard);

    try {
      const error = await errorFor(403, { error: 'terms_not_accepted' });

      expect(error).toMatchObject({ code: 'terms_not_accepted', status: 403 });
      // This layer cannot tell a person's cloud action from a background push, so it reports
      // nothing: the sync engine marks the site blocked, and the user-facing actions report.
      expect(heard).not.toHaveBeenCalled();
    } finally {
      unsubscribe();
    }
  });

  test('409 slug_taken becomes slug_taken and carries the suggestion', async () => {
    const error = await errorFor(409, {
      error: 'slug_taken',
      message: 'That address is taken.',
      suggestion: 'my-site-2',
    });

    expect(error).toMatchObject({
      code: 'slug_taken',
      status: 409,
      message: 'That address is taken.',
      suggestion: 'my-site-2',
    });
  });

  test('409 without the slug_taken code still becomes stale', async () => {
    const error = await errorFor(409, { error: 'stale' });

    expect(error.code).toBe('stale');
  });

  test('422 slug_invalid becomes slug_invalid and carries the message', async () => {
    const error = await errorFor(422, {
      error: 'slug_invalid',
      message: 'Use lower-case letters, numbers and hyphens.',
    });

    expect(error).toMatchObject({
      code: 'slug_invalid',
      status: 422,
      message: 'Use lower-case letters, numbers and hyphens.',
    });
  });

  test('a 403 on blob upload still means missing_blobs', async () => {
    stubFetch(() => new Response(null, { status: 403 }));
    const missing: PrepareMissing = {
      hash: 'hash-a',
      size: 1,
      uploadUrl: 'https://bucket.example/object',
      headers: {},
    };

    const error = (await createServiceClient({ baseUrl: BASE })
      .uploadBlob(missing, new Uint8Array([1]))
      .catch((caught: unknown) => caught)) as ServiceError;

    expect(error.code).toBe('missing_blobs');
  });
});

describe('billing, slug and sign-out calls', () => {
  const BILLING = {
    enforced: true,
    state: 'past_due',
    via: 'subscription',
    plan: 'cloud',
    limits: { maxSites: 10, maxStorageBytes: 5 * 1024 ** 3, maxCustomDomains: 3 },
    graceUntil: '2026-12-18T00:00:00.000Z',
    currentPeriodEnd: '2026-12-20T00:00:00.000Z',
    canceledAt: null,
    usage: { storageBytes: 1234, siteCount: 2 },
  };

  function pathOf(call: FetchCall): string {
    return new URL(call.url).pathname;
  }

  test('getBilling GETs /v1/billing with cookies and returns the summary', async () => {
    const { calls } = stubFetch(() => json(BILLING));
    const client = createServiceClient({ baseUrl: BASE, getToken: () => 'tok' });

    const summary = await client.getBilling();

    expect(summary).toEqual(BILLING);
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe(`${BASE}/v1/billing`);
    expect(calls[0].init.method).toBe('GET');
    expect(calls[0].init.credentials).toBe('include');
    expect(headersOf(calls[0]).Authorization).toBe('Bearer tok');
  });

  test('getBilling surfaces a 402 as payment_required', async () => {
    stubFetch(() => json({ error: 'subscription_required' }, 402));

    await expect(createServiceClient({ baseUrl: BASE }).getBilling()).rejects.toMatchObject({
      code: 'payment_required',
      status: 402,
    });
  });

  test('startCheckout POSTs the returnTo and returns the URL', async () => {
    const { calls } = stubFetch(() => json({ url: 'https://checkout.stripe.test/session' }));

    const result = await createServiceClient({ baseUrl: BASE }).startCheckout({
      returnTo: 'https://editor.test/#/sites?checkout=success',
    });

    expect(result).toEqual({ url: 'https://checkout.stripe.test/session' });
    expect(calls[0].init.method).toBe('POST');
    expect(pathOf(calls[0])).toBe('/v1/billing/checkout');
    expect(calls[0].init.credentials).toBe('include');
    expect(headersOf(calls[0])['Content-Type']).toBe('application/json');
    expect(JSON.parse(String(calls[0].init.body))).toEqual({
      returnTo: 'https://editor.test/#/sites?checkout=success',
    });
  });

  test('startCheckout without options sends no body', async () => {
    const { calls } = stubFetch(() => json({ url: 'https://checkout.stripe.test/session' }));

    await createServiceClient({ baseUrl: BASE }).startCheckout();

    expect(calls[0].init.method).toBe('POST');
    expect(calls[0].init.body).toBeUndefined();
    expect(headersOf(calls[0])).not.toHaveProperty('Content-Type');
  });

  test('startCheckout rejects a response without a URL and surfaces errors', async () => {
    stubFetch(() => json({}));
    await expect(createServiceClient({ baseUrl: BASE }).startCheckout()).rejects.toMatchObject({
      code: 'invalid',
    });

    stubFetch(() => json({ error: 'already_subscribed' }, 409));
    await expect(createServiceClient({ baseUrl: BASE }).startCheckout()).rejects.toMatchObject({
      code: 'stale',
      status: 409,
    });
  });

  const unsafeUrls: Array<[string, string]> = [
    ['a javascript URL', 'javascript:alert(1)'],
    ['a data URL', 'data:text/html,<script>alert(1)</script>'],
    ['a protocol-relative URL', '//evil.test/portal'],
    ['a relative URL', '/billing/portal'],
    ['a malformed URL', 'https://'],
    ['plain http to the internet', 'http://evil.test/portal'],
    ['a bare host', 'billing.stripe.test/portal'],
  ];

  test.each(unsafeUrls)('startCheckout rejects %s from the service', async (_name, url) => {
    stubFetch(() => json({ url }));

    await expect(createServiceClient({ baseUrl: BASE }).startCheckout()).rejects.toMatchObject({
      code: 'invalid',
    });
  });

  test('startCheckout accepts http to a local service', async () => {
    stubFetch(() => json({ url: 'http://localhost:3000/billing/checkout' }));

    const result = await createServiceClient({ baseUrl: BASE }).startCheckout();

    expect(result).toEqual({ url: 'http://localhost:3000/billing/checkout' });
  });

  test('startCheckout accepts http to 127.0.0.1', async () => {
    stubFetch(() => json({ url: 'http://127.0.0.1:8787/billing/checkout' }));

    const result = await createServiceClient({ baseUrl: BASE }).startCheckout();

    expect(result).toEqual({ url: 'http://127.0.0.1:8787/billing/checkout' });
  });

  test('openPortal rejects an unsafe URL too', async () => {
    stubFetch(() => json({ url: 'javascript:alert(1)' }));

    await expect(createServiceClient({ baseUrl: BASE }).openPortal()).rejects.toMatchObject({
      code: 'invalid',
    });
  });

  test('openPortal POSTs /v1/billing/portal and returns the URL', async () => {
    const { calls } = stubFetch(() => json({ url: 'https://billing.stripe.test/portal' }));

    const result = await createServiceClient({ baseUrl: BASE }).openPortal();

    expect(result).toEqual({ url: 'https://billing.stripe.test/portal' });
    expect(calls[0].init.method).toBe('POST');
    expect(pathOf(calls[0])).toBe('/v1/billing/portal');
    expect(calls[0].init.credentials).toBe('include');
    expect(calls[0].init.body).toBeUndefined();
  });

  test('openPortal surfaces a 404 as not_found', async () => {
    stubFetch(() => json({ error: 'no_customer' }, 404));

    await expect(createServiceClient({ baseUrl: BASE }).openPortal()).rejects.toMatchObject({
      code: 'not_found',
      status: 404,
    });
  });

  test('checkSlug GETs an encoded /v1/slugs/:slug and returns the contract', async () => {
    const { calls } = stubFetch(() =>
      json({ available: false, reason: 'taken', suggestion: 'my-site-2' }),
    );

    const result = await createServiceClient({ baseUrl: BASE }).checkSlug('my site/one');

    expect(result).toEqual({ available: false, reason: 'taken', suggestion: 'my-site-2' });
    expect(calls[0].url).toBe(`${BASE}/v1/slugs/my%20site%2Fone`);
    expect(calls[0].init.method).toBe('GET');
    expect(calls[0].init.credentials).toBe('include');
  });

  test('checkSlug returns an available result with no extra fields', async () => {
    stubFetch(() => json({ available: true }));

    await expect(createServiceClient({ baseUrl: BASE }).checkSlug('my-site')).resolves.toEqual({
      available: true,
    });
  });

  test('checkSlug rejects a malformed body as invalid', async () => {
    stubFetch(() => json({ reason: 'taken' }));

    await expect(createServiceClient({ baseUrl: BASE }).checkSlug('my-site')).rejects.toMatchObject({
      code: 'invalid',
    });
  });

  test('checkSlug surfaces a 404 and a network failure as the usual errors', async () => {
    stubFetch(() => json({ error: 'not_found' }, 404));
    await expect(createServiceClient({ baseUrl: BASE }).checkSlug('my-site')).rejects.toMatchObject({
      code: 'not_found',
      status: 404,
    });

    stubFetch(() => {
      throw new TypeError('Failed to fetch');
    });
    await expect(createServiceClient({ baseUrl: BASE }).checkSlug('my-site')).rejects.toMatchObject({
      code: 'offline',
    });
  });

  test('signOut POSTs /api/auth/sign-out with cookies and no body', async () => {
    const { calls } = stubFetch(() => json({ success: true }));

    await expect(createServiceClient({ baseUrl: BASE }).signOut()).resolves.toBeUndefined();

    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe(`${BASE}/api/auth/sign-out`);
    expect(calls[0].init.method).toBe('POST');
    expect(calls[0].init.credentials).toBe('include');
    expect(calls[0].init.body).toBeUndefined();
  });

  test('signOut tolerates an empty success response and surfaces failures', async () => {
    stubFetch(() => new Response(null, { status: 200 }));
    await expect(createServiceClient({ baseUrl: BASE }).signOut()).resolves.toBeUndefined();

    stubFetch(() => new Response(null, { status: 500 }));
    await expect(createServiceClient({ baseUrl: BASE }).signOut()).rejects.toMatchObject({
      code: 'server',
    });
  });

  test('createSite sends an optional slug only when given', async () => {
    const { calls } = stubFetch(() => json({ site: SITE }, 201));
    const client = createServiceClient({ baseUrl: BASE });

    await client.createSite('My site', 'my-site');
    await client.createSite('My site');

    expect(JSON.parse(String(calls[0].init.body))).toEqual({ name: 'My site', slug: 'my-site' });
    expect(JSON.parse(String(calls[1].init.body))).toEqual({ name: 'My site' });
  });
});

describe('online and offline calls', () => {
  test('setSiteOnline puts the flag and returns the site with its online fields', async () => {
    const { calls } = stubFetch((url, init) => {
      if (url.endsWith('/v1/sites/site-1/online') && init.method === 'PUT') {
        return json({ site: { ...SITE, online: true, onlineAt: '2026-12-11T20:00:00.000Z' } });
      }
      return new Response(null, { status: 500 });
    });

    const site = await createServiceClient({ baseUrl: BASE }).setSiteOnline('site-1', true);

    expect(calls[0].init.method).toBe('PUT');
    expect(JSON.parse(String(calls[0].init.body))).toEqual({ online: true });
    expect(site.online).toBe(true);
    expect(site.onlineAt).toBe('2026-12-11T20:00:00.000Z');
  });

  test('a site without online fields reads as offline', async () => {
    const legacy: Record<string, unknown> = { ...SITE };
    delete legacy.online;
    delete legacy.onlineAt;
    stubFetch(() => json({ sites: [legacy], site: legacy }));
    const client = createServiceClient({ baseUrl: BASE });

    const [listed] = await client.listSites();
    const fetched = await client.getSite('site-1');

    expect(listed.online).toBe(false);
    expect(listed.onlineAt).toBeNull();
    expect(fetched.online).toBe(false);
  });

  test('listSites asks for shared sites and reads each role and owner name', async () => {
    const shared: Record<string, unknown> = {
      ...SITE,
      id: 'shared-1',
      role: 'editor',
      ownerName: 'Sam Owner',
    };
    const legacy: Record<string, unknown> = { ...SITE, id: 'older-1' };
    delete legacy.role;
    const { calls } = stubFetch(() => json({ sites: [SITE, shared, legacy] }));

    const sites = await createServiceClient({ baseUrl: BASE }).listSites();

    expect(calls[0].url).toBe(`${BASE}/v1/sites?shared=1`);
    expect(sites).toEqual([
      { ...SITE, role: 'owner' },
      { ...SITE, id: 'shared-1', role: 'editor', ownerName: 'Sam Owner' },
      { ...SITE, id: 'older-1', role: 'owner' },
    ]);
    expect(sites[2].ownerName).toBeUndefined();
  });

  test('getSite reads the role and owner name too', async () => {
    stubFetch(() =>
      json({ site: { ...SITE, role: 'editor', ownerName: 'Sam Owner' } }),
    );

    const site = await createServiceClient({ baseUrl: BASE }).getSite('site-1');

    expect(site.role).toBe('editor');
    expect(site.ownerName).toBe('Sam Owner');
  });

  test('maps not_ready, suspended and missing sites from the online call', async () => {
    stubFetch(() => json({ error: 'not_ready' }, 409));
    await expect(createServiceClient({ baseUrl: BASE }).setSiteOnline('site-1', true)).rejects.toMatchObject({
      code: 'not_ready',
    });

    stubFetch(() => json({ error: 'site_suspended' }, 403));
    await expect(createServiceClient({ baseUrl: BASE }).setSiteOnline('site-1', true)).rejects.toMatchObject({
      code: 'suspended',
    });

    stubFetch(() => json({ error: 'not_found' }, 404));
    await expect(createServiceClient({ baseUrl: BASE }).setSiteOnline('site-1', false)).rejects.toMatchObject({
      code: 'not_found',
    });
  });
});

describe('history, members and invitations calls', () => {
  const REVISION = {
    number: 3,
    parent: 2,
    message: 'A change',
    fileCount: 12,
    totalBytes: 2048,
    hasBuilt: true,
    live: true,
    createdAt: '2026-12-11T10:00:00.000Z',
    author: { name: 'Sam Owner', isYou: false },
  };
  const MEMBER = {
    userId: 'user-2',
    name: 'Rae Editor',
    email: 'rae@example.test',
    addedAt: '2026-12-01T10:00:00.000Z',
  };
  const INVITE = {
    id: 'invite-1',
    email: 'rae@example.test',
    sentAt: '2026-12-01T10:00:00.000Z',
    expiresAt: '2026-12-15T10:00:00.000Z',
  };
  const PENDING = {
    id: 'invite-2',
    siteName: 'Harbour Cafe',
    inviterName: 'Sam Owner',
    expiresAt: '2026-12-15T10:00:00.000Z',
  };

  test('listRevisions GETs the site revisions and reads each author', async () => {
    const { calls } = stubFetch(() =>
      json({
        revisions: [
          REVISION,
          { ...REVISION, number: 2, author: { name: 'You', isYou: true } },
          { ...REVISION, number: 1, author: null },
        ],
      }),
    );

    const revisions = await createServiceClient({ baseUrl: BASE }).listRevisions('site/1');

    expect(calls[0].url).toBe(`${BASE}/v1/sites/site%2F1/revisions`);
    expect(calls[0].init.method).toBe('GET');
    expect(calls[0].init.credentials).toBe('include');
    expect(revisions).toHaveLength(3);
    expect(revisions[0]).toEqual(REVISION);
    expect(revisions[1].author).toEqual({ name: 'You', isYou: true });
    expect(revisions[2].author).toBeNull();
  });

  test('listRevisions rejects a malformed body as invalid', async () => {
    stubFetch(() => json({ revisions: 'nope' }));

    await expect(
      createServiceClient({ baseUrl: BASE }).listRevisions('site-1'),
    ).rejects.toMatchObject({ code: 'invalid' });
  });

  test('listMembers GETs editors, invitations and the limit', async () => {
    const { calls } = stubFetch(() =>
      json({ editors: [MEMBER], invites: [INVITE], limit: 3 }),
    );

    const members = await createServiceClient({ baseUrl: BASE }).listMembers('site-1');

    expect(calls[0].url).toBe(`${BASE}/v1/sites/site-1/members`);
    expect(calls[0].init.method).toBe('GET');
    expect(members).toEqual({ editors: [MEMBER], invites: [INVITE], limit: 3 });
  });

  test('invite POSTs the address and returns the invitation', async () => {
    const { calls } = stubFetch(() => json({ invite: INVITE }, 201));

    const invite = await createServiceClient({ baseUrl: BASE }).invite(
      'site-1',
      'rae@example.test',
    );

    expect(invite).toEqual(INVITE);
    expect(calls[0].url).toBe(`${BASE}/v1/sites/site-1/members`);
    expect(calls[0].init.method).toBe('POST');
    expect(headersOf(calls[0])['Content-Type']).toBe('application/json');
    expect(JSON.parse(String(calls[0].init.body))).toEqual({ email: 'rae@example.test' });
  });

  test('resendInvite POSTs to the resend path and accepts an empty 204', async () => {
    const { calls } = stubFetch(() => new Response(null, { status: 204 }));

    await createServiceClient({ baseUrl: BASE }).resendInvite('site-1', 'invite/1');

    expect(calls[0].url).toBe(
      `${BASE}/v1/sites/site-1/members/invites/invite%2F1/resend`,
    );
    expect(calls[0].init.method).toBe('POST');
    expect(calls[0].init.body).toBeUndefined();
  });

  test('cancelInvite DELETEs the invitation and accepts an empty 204', async () => {
    const { calls } = stubFetch(() => new Response(null, { status: 204 }));

    await createServiceClient({ baseUrl: BASE }).cancelInvite('site-1', 'invite-1');

    expect(calls[0].url).toBe(`${BASE}/v1/sites/site-1/members/invites/invite-1`);
    expect(calls[0].init.method).toBe('DELETE');
  });

  test('removeMember DELETEs the person and leaveSite DELETEs me', async () => {
    const { calls } = stubFetch(() => new Response(null, { status: 204 }));
    const client = createServiceClient({ baseUrl: BASE });

    await client.removeMember('site-1', 'user/2');
    await client.leaveSite('site-1');

    expect(calls[0].url).toBe(`${BASE}/v1/sites/site-1/members/user%2F2`);
    expect(calls[0].init.method).toBe('DELETE');
    expect(calls[1].url).toBe(`${BASE}/v1/sites/site-1/members/me`);
    expect(calls[1].init.method).toBe('DELETE');
  });

  test('listInvites GETs pending invitations', async () => {
    const { calls } = stubFetch(() => json({ invites: [PENDING] }));

    const invites = await createServiceClient({ baseUrl: BASE }).listInvites();

    expect(calls[0].url).toBe(`${BASE}/v1/invites`);
    expect(calls[0].init.method).toBe('GET');
    expect(invites).toEqual([PENDING]);
  });

  test('acceptInvite POSTs to accept and returns the site', async () => {
    const { calls } = stubFetch(() =>
      json({ site: { ...SITE, id: 'shared-1', role: 'editor', ownerName: 'Sam Owner' } }),
    );

    const site = await createServiceClient({ baseUrl: BASE }).acceptInvite('invite-1');

    expect(calls[0].url).toBe(`${BASE}/v1/invites/invite-1/accept`);
    expect(calls[0].init.method).toBe('POST');
    expect(calls[0].init.body).toBeUndefined();
    expect(site).toMatchObject({ id: 'shared-1', role: 'editor', ownerName: 'Sam Owner' });
  });

  test('declineInvite POSTs to decline and accepts an empty 204', async () => {
    const { calls } = stubFetch(() => new Response(null, { status: 204 }));

    await createServiceClient({ baseUrl: BASE }).declineInvite('invite-1');

    expect(calls[0].url).toBe(`${BASE}/v1/invites/invite-1/decline`);
    expect(calls[0].init.method).toBe('POST');
  });

  test.each([
    [403, 'owner_only', 'owner_only'],
    [403, 'owner_unavailable', 'owner_unavailable'],
    [403, 'cloud_sites_not_allowed', 'cloud_sites_not_allowed'],
    [409, 'already_member', 'already_member'],
    [409, 'already_invited', 'already_invited'],
    [409, 'editor_limit', 'editor_limit'],
    [410, 'invite_expired', 'invite_expired'],
    [429, 'invite_limit', 'invite_limit'],
    [429, 'resend_too_soon', 'resend_too_soon'],
    [502, 'mail_failed', 'mail_failed'],
  ])('maps HTTP %i %s to ServiceError(%s) with a plain message', async (status, error, code) => {
    stubFetch(() => json({ error }, status));

    const caught = (await createServiceClient({ baseUrl: BASE })
      .invite('site-1', 'rae@example.test')
      .catch((error: unknown) => error)) as ServiceError;

    expect(caught).toBeInstanceOf(ServiceError);
    expect(caught.code).toBe(code);
    expect(caught.status).toBe(status);
    expect(caught.message.length).toBeGreaterThan(0);
    expect(caught.message).not.toContain('_');
  });

  test('413 upload_limit maps to upload_limit with the editor upload message', async () => {
    stubFetch(() => json({ error: 'upload_limit' }, 413));
    const error = (await createServiceClient({ baseUrl: BASE })
      .prepare('site-1', { baseRevision: 1, trees: { source: {} } })
      .catch((caught: unknown) => caught)) as ServiceError;

    expect(error).toBeInstanceOf(ServiceError);
    expect(error.code).toBe('upload_limit');
    expect(error.status).toBe(413);
    expect(error.message).toBe(
      'These changes are too large to upload at once. Editors can upload up to 500 MB of new files at a time.',
    );
  });

  test('owner_unavailable keeps the expected wording and a failed mail send is mail_failed', async () => {
    stubFetch(() => json({ error: 'owner_unavailable' }, 403));
    const unavailable = (await createServiceClient({ baseUrl: BASE })
      .invite('site-1', 'rae@example.test')
      .catch((error: unknown) => error)) as ServiceError;
    expect(unavailable.message).toBe("Changes can't be published right now. Contact the site owner");

    stubFetch(() => json({ error: 'mail_failed' }, 502));
    await expect(
      createServiceClient({ baseUrl: BASE }).invite('site-1', 'rae@example.test'),
    ).rejects.toMatchObject({ code: 'mail_failed', status: 502 });
  });

  test('an unknown 429 or 410 is not mistaken for a known invitation code', async () => {
    stubFetch(() => json({ error: 'something_else' }, 429));
    await expect(createServiceClient({ baseUrl: BASE }).listInvites()).rejects.toMatchObject({
      code: 'invalid',
    });

    stubFetch(() => json({ error: 'something_else' }, 410));
    await expect(createServiceClient({ baseUrl: BASE }).listInvites()).rejects.toMatchObject({
      code: 'invalid',
    });
  });
});
