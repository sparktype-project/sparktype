import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { NetlifyApiClient, sanitizeSiteName } from '../netlifyApiClient';

const API = 'https://api.netlify.com/api/v1';
const TOKEN_REJECTED = "Netlify didn't accept this API token. Check it in Publishing settings.";

interface Call {
  url: string;
  init: RequestInit;
}

type Reply = Response | Error;

/** Stubs fetch with replies in order; the last reply repeats once the list runs out. */
function stubFetch(...replies: Reply[]) {
  const calls: Call[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      const reply = replies[Math.min(calls.length - 1, replies.length - 1)];
      if (reply instanceof Error) throw reply;
      return reply.clone();
    }),
  );
  return calls;
}

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...headers } });

const headersOf = (call: Call) => call.init.headers as Record<string, string>;

describe('NetlifyApiClient', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  describe('requests', () => {
    test('verifyToken reads the user with the bearer token', async () => {
      const calls = stubFetch(json({ id: 'u1' }));

      await new NetlifyApiClient('tok').verifyToken();

      expect(calls).toHaveLength(1);
      expect(calls[0].url).toBe(`${API}/user`);
      expect(calls[0].init.method).toBe('GET');
      expect(headersOf(calls[0]).Authorization).toBe('Bearer tok');
    });

    test('createSite posts a cleaned site name', async () => {
      const calls = stubFetch(json({ id: 'site-1', name: 'my-blog' }, 201));

      const site = await new NetlifyApiClient('tok').createSite('My Blog!');

      expect(site).toEqual({ id: 'site-1', name: 'my-blog' });
      expect(calls[0].url).toBe(`${API}/sites`);
      expect(calls[0].init.method).toBe('POST');
      expect(headersOf(calls[0]).Authorization).toBe('Bearer tok');
      expect(JSON.parse(calls[0].init.body as string)).toEqual({ name: 'my-blog' });
    });

    test('createSite without a name lets Netlify pick one', async () => {
      const calls = stubFetch(json({ id: 'site-1', name: 'random-name' }, 201));

      await new NetlifyApiClient('tok').createSite();

      expect(JSON.parse(calls[0].init.body as string)).toEqual({});
    });

    test('createDeploy posts the file digest as an async deploy', async () => {
      const calls = stubFetch(json({ id: 'd1', state: 'preparing', required: [] }));

      const deploy = await new NetlifyApiClient('tok').createDeploy('site-1', { '/index.html': 'abc' });

      expect(deploy).toEqual({ id: 'd1', state: 'preparing', required: [] });
      expect(calls[0].url).toBe(`${API}/sites/site-1/deploys`);
      expect(calls[0].init.method).toBe('POST');
      expect(headersOf(calls[0]).Authorization).toBe('Bearer tok');
      expect(JSON.parse(calls[0].init.body as string)).toEqual({ files: { '/index.html': 'abc' }, async: true });
    });

    test('getDeploy reads the deploy and prefers the SSL URL', async () => {
      const calls = stubFetch(
        json({ id: 'd1', state: 'ready', required: null, deploy_ssl_url: 'https://a.netlify.app', deploy_url: 'http://a.netlify.app' }),
      );

      const deploy = await new NetlifyApiClient('tok').getDeploy('site-1', 'd1');

      expect(deploy).toEqual({ id: 'd1', state: 'ready', required: [], url: 'https://a.netlify.app' });
      expect(calls[0].url).toBe(`${API}/sites/site-1/deploys/d1`);
      expect(headersOf(calls[0]).Authorization).toBe('Bearer tok');
    });

    test('getDeploy falls back to deploy_url and carries error_message', async () => {
      stubFetch(json({ id: 'd1', state: 'error', deploy_url: 'http://a.netlify.app', error_message: 'Boom' }));

      const deploy = await new NetlifyApiClient('tok').getDeploy('site-1', 'd1');

      expect(deploy).toEqual({ id: 'd1', state: 'error', required: [], url: 'http://a.netlify.app', errorMessage: 'Boom' });
    });

    test('uploadFile PUTs raw bytes to an escaped path', async () => {
      const calls = stubFetch(json({}));
      const bytes = new Uint8Array([1, 2, 3]);

      await new NetlifyApiClient('tok').uploadFile('d1', 'blog/my post.html', bytes);

      expect(calls[0].url).toBe(`${API}/deploys/d1/files/blog/my%20post.html`);
      expect(calls[0].init.method).toBe('PUT');
      expect(headersOf(calls[0])['Content-Type']).toBe('application/octet-stream');
      expect(headersOf(calls[0]).Authorization).toBe('Bearer tok');
      expect(new Uint8Array(await new Response(calls[0].init.body).arrayBuffer())).toEqual(bytes);
    });

    test('uploadFile accepts a leading slash', async () => {
      const calls = stubFetch(json({}));

      await new NetlifyApiClient('tok').uploadFile('d1', '/index.html', '<html></html>');

      expect(calls[0].url).toBe(`${API}/deploys/d1/files/index.html`);
    });
  });

  describe('errors and retries', () => {
    beforeEach(() => vi.useFakeTimers());

    test('401 rejects with the token message and is not retried', async () => {
      const calls = stubFetch(json({ code: 401, message: 'Access Denied' }, 401));

      await expect(new NetlifyApiClient('tok').verifyToken()).rejects.toThrow(TOKEN_REJECTED);
      expect(calls).toHaveLength(1);
    });

    test('a taken site name (422 from createSite) says what to do', async () => {
      const calls = stubFetch(json({ code: 422, errors: { subdomain: ['must be unique'] } }, 422));

      await expect(new NetlifyApiClient('tok').createSite('taken')).rejects.toThrow(
        'That site name is already taken on Netlify. Choose another name in Publishing settings.',
      );
      expect(calls).toHaveLength(1);
    });

    test("other 4xx responses carry Netlify's message, point to settings and are not retried", async () => {
      const calls = stubFetch(json({ code: 404, message: 'Not Found.' }, 404));

      const error = await new NetlifyApiClient('tok').createDeploy('gone', {}).catch((e: Error) => e);

      expect((error as Error).message).toBe(
        'Netlify returned an error (404): Not Found. Check your Publishing settings and try again.',
      );
      expect(calls).toHaveLength(1);
    });

    test('a 422 outside createSite keeps the general message', async () => {
      stubFetch(json({ code: 422, message: 'Invalid file' }, 422));

      await expect(new NetlifyApiClient('tok').uploadFile('d1', 'a.txt', 'a')).rejects.toThrow(
        'Netlify returned an error (422): Invalid file. Check your Publishing settings and try again.',
      );
    });

    test.each([
      ['a huge number', '3600'],
      ['an unreadable value', 'soon'],
    ])('caps a Retry-After of %s at 60 seconds', async (_label, header) => {
      const calls = stubFetch(json({}, 429, { 'Retry-After': header }), json({}));

      const upload = new NetlifyApiClient('tok').uploadFile('d1', 'a.txt', 'a');
      await vi.advanceTimersByTimeAsync(59_999);
      expect(calls).toHaveLength(1);
      await vi.advanceTimersByTimeAsync(1);
      await upload;

      expect(calls).toHaveLength(2);
    });

    test('caps a far-future Retry-After date at 60 seconds', async () => {
      const calls = stubFetch(json({}, 429, { 'Retry-After': new Date(Date.now() + 3_600_000).toUTCString() }), json({}));

      const upload = new NetlifyApiClient('tok').uploadFile('d1', 'a.txt', 'a');
      await vi.advanceTimersByTimeAsync(60_000);
      await upload;

      expect(calls).toHaveLength(2);
    });

    test('429 waits for Retry-After, then retries', async () => {
      const calls = stubFetch(json({}, 429, { 'Retry-After': '7' }), json({}));

      const upload = new NetlifyApiClient('tok').uploadFile('d1', 'a.txt', 'a');
      await vi.advanceTimersByTimeAsync(6_999);
      expect(calls).toHaveLength(1);
      await vi.advanceTimersByTimeAsync(1);
      await upload;

      expect(calls).toHaveLength(2);
    });

    test('429 is retried for createDeploy too, because Netlify did nothing', async () => {
      const calls = stubFetch(json({}, 429, { 'Retry-After': '1' }), json({ id: 'd1', state: 'preparing', required: [] }));

      const deploy = new NetlifyApiClient('tok').createDeploy('site-1', {});
      await vi.advanceTimersByTimeAsync(1_000);

      await expect(deploy).resolves.toMatchObject({ id: 'd1' });
      expect(calls).toHaveLength(2);
    });

    test('500 retries with increasing delays', async () => {
      const times: number[] = [];
      vi.stubGlobal(
        'fetch',
        vi.fn(async () => {
          times.push(Date.now());
          return times.length < 3 ? json({}, times.length === 1 ? 500 : 502) : json({});
        }),
      );

      const upload = new NetlifyApiClient('tok').uploadFile('d1', 'a.txt', 'a');
      await vi.advanceTimersByTimeAsync(60_000);
      await upload;

      expect(times).toHaveLength(3);
      const first = times[1] - times[0];
      const second = times[2] - times[1];
      expect(first).toBeGreaterThan(0);
      expect(second).toBeGreaterThan(first);
    });

    test('a dropped connection (TypeError) is retried', async () => {
      const calls = stubFetch(new TypeError('Failed to fetch'), json({ id: 'd1', state: 'ready' }));

      const deploy = new NetlifyApiClient('tok').getDeploy('site-1', 'd1');
      await vi.advanceTimersByTimeAsync(60_000);

      await expect(deploy).resolves.toMatchObject({ state: 'ready' });
      expect(calls).toHaveLength(2);
    });

    test('gives up after 5 attempts on repeated 500s', async () => {
      const calls = stubFetch(json({ message: 'Internal error' }, 500));

      const upload = new NetlifyApiClient('tok').uploadFile('d1', 'a.txt', 'a');
      const settled = upload.catch((error: Error) => error);
      await vi.advanceTimersByTimeAsync(10 * 60_000);

      expect(await settled).toBeInstanceOf(Error);
      expect(calls).toHaveLength(5);
    });

    test('gives up after 5 attempts on repeated TypeErrors', async () => {
      const calls = stubFetch(new TypeError('Failed to fetch'));

      const verify = new NetlifyApiClient('tok').verifyToken();
      const settled = verify.catch((error: Error) => error);
      await vi.advanceTimersByTimeAsync(10 * 60_000);

      expect(await settled).toBeInstanceOf(Error);
      expect(calls).toHaveLength(5);
    });

    test('gives up after 5 attempts on repeated 429s', async () => {
      const calls = stubFetch(json({}, 429, { 'Retry-After': '1' }));

      const upload = new NetlifyApiClient('tok').uploadFile('d1', 'a.txt', 'a');
      const settled = upload.catch((error: Error) => error);
      await vi.advanceTimersByTimeAsync(10 * 60_000);

      expect(await settled).toBeInstanceOf(Error);
      expect(calls).toHaveLength(5);
    });

    describe('error copy', () => {
      const TROUBLE = 'Netlify is having trouble right now. Try again in a few minutes.';
      const html = (status: number) =>
        new Response('<html><body><h1>502 Bad Gateway</h1></body></html>', { status, headers: { 'Content-Type': 'text/html' } });

      test('an HTML 502 after retries gives the fixed copy and no markup', async () => {
        stubFetch(html(502));

        const settled = new NetlifyApiClient('tok').uploadFile('d1', 'a.txt', 'a').catch((error: Error) => error);
        await vi.advanceTimersByTimeAsync(10 * 60_000);

        expect((await settled as Error).message).toBe(TROUBLE);
      });

      test('a 5xx that is not retried gives the fixed copy', async () => {
        stubFetch(json({ message: 'Internal error' }, 500));

        const settled = new NetlifyApiClient('tok').createDeploy('site-1', {}).catch((error: Error) => error);
        await vi.advanceTimersByTimeAsync(10 * 60_000);

        expect((await settled as Error).message).toBe(TROUBLE);
      });

      test('an exhausted 429 gives the fixed copy', async () => {
        stubFetch(json({ message: 'Too many requests' }, 429, { 'Retry-After': '1' }));

        const settled = new NetlifyApiClient('tok').uploadFile('d1', 'a.txt', 'a').catch((error: Error) => error);
        await vi.advanceTimersByTimeAsync(10 * 60_000);

        expect((await settled as Error).message).toBe(TROUBLE);
      });

      test("a JSON 4xx still includes Netlify's message", async () => {
        stubFetch(json({ message: 'Site not found' }, 404));

        const error = (await new NetlifyApiClient('tok').getDeploy('s1', 'd1').catch((e: Error) => e)) as Error;

        expect(error.message).toBe('Netlify returned an error (404): Site not found. Check your Publishing settings and try again.');
      });

      test('a non-JSON 4xx never shows the body', async () => {
        stubFetch(html(403));

        const error = (await new NetlifyApiClient('tok').getDeploy('s1', 'd1').catch((e: Error) => e)) as Error;

        expect(error.message).not.toContain('<');
        expect(error.message).toBe('Netlify returned an error (403). Check your Publishing settings and try again.');
      });
    });

    test.each([
      ['createSite', (client: NetlifyApiClient) => client.createSite('blog')],
      ['createDeploy', (client: NetlifyApiClient) => client.createDeploy('site-1', {})],
    ])('%s is not retried after a 500, because the first attempt may have worked', async (_name, call) => {
      const calls = stubFetch(json({}, 500));

      const settled = call(new NetlifyApiClient('tok')).catch((error: Error) => error);
      await vi.advanceTimersByTimeAsync(10 * 60_000);

      expect(await settled).toBeInstanceOf(Error);
      expect(calls).toHaveLength(1);
    });

    test.each([
      ['createSite', (client: NetlifyApiClient) => client.createSite('blog')],
      ['createDeploy', (client: NetlifyApiClient) => client.createDeploy('site-1', {})],
    ])('%s is not retried after a TypeError', async (_name, call) => {
      const calls = stubFetch(new TypeError('Failed to fetch'));

      const settled = call(new NetlifyApiClient('tok')).catch((error: Error) => error);
      await vi.advanceTimersByTimeAsync(10 * 60_000);

      expect(await settled).toBeInstanceOf(Error);
      expect(calls).toHaveLength(1);
    });

    test('errors never contain the token', async () => {
      stubFetch(json({ message: 'nope' }, 400));

      const error = await new NetlifyApiClient('tok-SECRET-123').verifyToken().catch((e: Error) => e);

      expect(String((error as Error).message)).not.toContain('tok-SECRET-123');
    });
  });
});

describe('sanitizeSiteName', () => {
  test.each([
    ['My Blog!', 'my-blog'],
    ['  --Hello   World--  ', 'hello-world'],
    ['a'.repeat(80), 'a'.repeat(63)],
    [`${'a'.repeat(62)}-bbb`, 'a'.repeat(62)],
    ['!!!', ''],
  ])('%s becomes %s', (input, output) => {
    expect(sanitizeSiteName(input)).toBe(output);
  });
});
