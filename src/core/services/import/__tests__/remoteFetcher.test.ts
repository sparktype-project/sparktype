import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createRemoteFetcher } from '../remoteFetcher';

const PROXY = 'https://proxy.sparktype.org/fetch?url=';
const UNAVAILABLE = "The import service isn't available right now. Try again in a few minutes.";

const proxyError = (message: string, status = 429) =>
  new Response(JSON.stringify({ error: message }), {
    status,
    headers: { 'X-Sparktype-Proxy': 'error' },
  });
const proxyOk = (body = 'hi', status = 200) =>
  new Response(body, { status, headers: { 'X-Sparktype-Proxy': 'ok' } });

describe('createRemoteFetcher', () => {
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('returns a direct success with one call and no proxy call', async () => {
    fetchMock.mockResolvedValueOnce(new Response('ok'));
    const res = await createRemoteFetcher()('https://a.example/_site/x.json');
    expect(await res.text()).toBe('ok');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith('https://a.example/_site/x.json', { credentials: 'omit' });
  });

  it('returns a direct 404 as it is', async () => {
    fetchMock.mockResolvedValueOnce(new Response('nope', { status: 404 }));
    const res = await createRemoteFetcher()('https://a.example/_site/x.json');
    expect(res.status).toBe(404);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('falls back to the proxy on a TypeError', async () => {
    const url = 'https://a.example/_site/x.json?a=1&b=2';
    fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    fetchMock.mockResolvedValueOnce(proxyOk('via proxy'));
    const res = await createRemoteFetcher()(url);
    expect(await res.text()).toBe('via proxy');
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[1][0]).toBe(PROXY + encodeURIComponent(url));
    expect(fetchMock.mock.calls[1][1]).toBeUndefined();
  });

  it("returns the target's own 404 relayed by the proxy", async () => {
    fetchMock.mockRejectedValueOnce(new TypeError('x'));
    fetchMock.mockResolvedValueOnce(proxyOk('missing', 404));
    const res = await createRemoteFetcher()('https://a.example/_site/x.json');
    expect(res.status).toBe(404);
  });

  it('goes straight to the proxy for later files on a blocked origin only', async () => {
    const fetcher = createRemoteFetcher();
    fetchMock.mockRejectedValueOnce(new TypeError('x'));
    fetchMock.mockResolvedValueOnce(proxyOk());
    await fetcher('https://a.example/_site/1');

    fetchMock.mockClear();
    fetchMock.mockResolvedValueOnce(proxyOk());
    await fetcher('https://a.example/_site/2');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toContain(PROXY);

    fetchMock.mockClear();
    fetchMock.mockResolvedValueOnce(new Response('direct'));
    await fetcher('https://b.example/_site/1');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toBe('https://b.example/_site/1');
  });

  it('lets in-flight direct requests each fall back to the proxy', async () => {
    fetchMock.mockImplementation(async (input: string) => {
      if (input.startsWith(PROXY)) return proxyOk('proxied');
      throw new TypeError('blocked');
    });
    const fetcher = createRemoteFetcher();
    const results = await Promise.all(
      ['1', '2', '3'].map((n) => fetcher(`https://a.example/_site/${n}`)),
    );
    expect(await Promise.all(results.map((r) => r.text()))).toEqual(['proxied', 'proxied', 'proxied']);
  });

  it('does not share blocked origins between fetchers', async () => {
    fetchMock.mockRejectedValueOnce(new TypeError('x'));
    fetchMock.mockResolvedValueOnce(proxyOk());
    await createRemoteFetcher()('https://a.example/_site/1');
    fetchMock.mockClear();
    fetchMock.mockResolvedValueOnce(new Response('direct'));
    await createRemoteFetcher()('https://a.example/_site/2');
    expect(fetchMock.mock.calls[0][0]).toBe('https://a.example/_site/2');
  });

  it("rejects with the proxy's error text", async () => {
    fetchMock.mockRejectedValueOnce(new TypeError('x'));
    fetchMock.mockResolvedValueOnce(proxyError('Too many redirects', 502));
    await expect(createRemoteFetcher()('https://a.example/_site/x')).rejects.toThrow(
      "The import service couldn't fetch this file: Too many redirects",
    );
  });

  it('treats an error response with a non-JSON body as unavailable', async () => {
    fetchMock.mockRejectedValueOnce(new TypeError('x'));
    fetchMock.mockResolvedValueOnce(
      new Response('<html>', { status: 502, headers: { 'X-Sparktype-Proxy': 'error' } }),
    );
    await expect(createRemoteFetcher()('https://a.example/_site/x')).rejects.toThrow(UNAVAILABLE);
  });

  it('treats a response without the proxy header as unavailable', async () => {
    fetchMock.mockRejectedValueOnce(new TypeError('x'));
    fetchMock.mockResolvedValueOnce(new Response('gateway', { status: 502 }));
    await expect(createRemoteFetcher()('https://a.example/_site/x')).rejects.toThrow(UNAVAILABLE);
  });

  it('treats a proxy network failure as unavailable', async () => {
    fetchMock.mockRejectedValueOnce(new TypeError('x'));
    fetchMock.mockRejectedValueOnce(new TypeError('offline'));
    await expect(createRemoteFetcher()('https://a.example/_site/x')).rejects.toThrow(UNAVAILABLE);
  });

  it('uses VITE_SPARKTYPE_PROXY_URL and tolerates a trailing slash', async () => {
    vi.stubEnv('VITE_SPARKTYPE_PROXY_URL', 'https://proxy.test/');
    fetchMock.mockRejectedValueOnce(new TypeError('x'));
    fetchMock.mockResolvedValueOnce(proxyOk());
    await createRemoteFetcher()('https://a.example/_site/x');
    expect(fetchMock.mock.calls[1][0]).toBe('https://proxy.test/fetch?url=' + encodeURIComponent('https://a.example/_site/x'));
    vi.unstubAllEnvs();
  });

  it('does not fall back on non-TypeError failures', async () => {
    const abort = new DOMException('aborted', 'AbortError');
    fetchMock.mockRejectedValueOnce(abort);
    await expect(createRemoteFetcher()('https://a.example/_site/x')).rejects.toBe(abort);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  describe('when the proxy says there are too many requests', () => {
    const URL_A = 'https://a.example/_site/x';

    beforeEach(() => {
      vi.useFakeTimers();
      fetchMock.mockRejectedValueOnce(new TypeError('x'));
    });
    afterEach(() => {
      vi.useRealTimers();
    });

    it('waits 10 seconds between tries and recovers', async () => {
      for (let i = 0; i < 3; i++) fetchMock.mockResolvedValueOnce(proxyError('Too many requests'));
      fetchMock.mockResolvedValueOnce(proxyOk('done'));
      const pending = createRemoteFetcher()(URL_A);

      await vi.advanceTimersByTimeAsync(9_999);
      expect(fetchMock).toHaveBeenCalledTimes(2);
      await vi.advanceTimersByTimeAsync(1);
      expect(fetchMock).toHaveBeenCalledTimes(3);
      await vi.advanceTimersByTimeAsync(20_000);

      expect(await (await pending).text()).toBe('done');
      expect(fetchMock).toHaveBeenCalledTimes(5);
      const proxied = fetchMock.mock.calls.slice(1).map(([url]) => url);
      expect(new Set(proxied)).toEqual(new Set([PROXY + encodeURIComponent(URL_A)]));
    });

    it('gives up after 7 retries', async () => {
      fetchMock.mockImplementation(async () => proxyError('Too many requests'));
      const outcome = expect(createRemoteFetcher()(URL_A)).rejects.toThrow(
        "The import service couldn't fetch this file: Too many requests",
      );

      await vi.advanceTimersByTimeAsync(200_000);
      await outcome;

      // One direct request, the first proxied one, and 7 retries.
      expect(fetchMock).toHaveBeenCalledTimes(9);
    });

    it('does not retry other proxy errors', async () => {
      fetchMock.mockImplementation(async () => proxyError('The file is too large.', 413));
      await expect(createRemoteFetcher()(URL_A)).rejects.toThrow('The file is too large.');
      expect(fetchMock).toHaveBeenCalledTimes(2);
    });

    it("returns the target's own 429 without retrying", async () => {
      fetchMock.mockResolvedValueOnce(proxyOk('slow down', 429));
      expect((await createRemoteFetcher()(URL_A)).status).toBe(429);
      expect(fetchMock).toHaveBeenCalledTimes(2);
    });
  });
});
