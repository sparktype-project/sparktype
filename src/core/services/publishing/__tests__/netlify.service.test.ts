import { createHash } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { createSiteFixture } from '@/test/support/siteFixtures';

const { updateManifestMock } = vi.hoisted(() => ({ updateManifestMock: vi.fn() }));

vi.mock('@/core/services/siteBuilder.service', () => ({
  buildSiteBundle: vi.fn(async () => ({ 'index.html': '<html>Home</html>' })),
}));
vi.mock('@/core/state/useAppStore', () => ({
  useAppStore: { getState: () => ({ updateManifest: updateManifestMock }) },
}));
import { buildSiteBundle } from '@/core/services/siteBuilder.service';
import { NetlifyProvider } from '../netlify.service';

const API = 'https://api.netlify.com/api/v1';
const TOKEN_REJECTED = "Netlify didn't accept this API token. Check it in Publishing settings.";
const CONFIG = { apiToken: 'tok', siteId: 'site-1' };
const INDEX_SHA = createHash('sha1').update('<html>Home</html>').digest('hex');

type Handler = (url: string, init: RequestInit) => Response | undefined;

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

/**
 * Stubs Netlify's API: a new deploy needs index.html, and the deploy is ready on the first
 * poll. `override` answers first when it returns a response. Every request lands in `log`.
 */
function stubNetlify(log: string[], override: Handler = () => undefined) {
  const fetchMock = vi.fn(async (url: string, init: RequestInit) => {
    const method = init.method ?? 'GET';
    log.push(`${method} ${url.replace(API, '')}`);
    const custom = override(url, init);
    if (custom) return custom;
    if (method === 'GET' && url === `${API}/user`) return json({ id: 'u1' });
    if (method === 'POST' && url === `${API}/sites`) return json({ id: 'new-site', name: 'fixture-site' }, 201);
    if (method === 'POST' && /\/sites\/[^/]+\/deploys$/.test(url)) {
      return json({ id: 'deploy-9', state: 'prepared', required: [INDEX_SHA] });
    }
    if (method === 'PUT' && url.includes('/deploys/deploy-9/files/')) return json({});
    if (method === 'GET' && /\/deploys\/deploy-9$/.test(url)) {
      return json({ id: 'deploy-9', state: 'ready', required: [], deploy_ssl_url: 'https://x.netlify.app' });
    }
    return json({ message: `unexpected ${method} ${url}` }, 404);
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

/** Runs fake timers until the promise settles; hashing runs off the timer queue. */
async function settle<T>(promise: Promise<T>): Promise<T> {
  let done = false;
  promise.finally(() => (done = true)).catch(() => {});
  for (let i = 0; i < 100_000 && !done; i++) {
    await new Promise((resolve) => setImmediate(resolve));
    await vi.advanceTimersByTimeAsync(50);
  }
  return promise;
}

function deploy(config: Record<string, unknown>, log: string[], site = createSiteFixture('basicSite')) {
  return settle(
    new NetlifyProvider().deploy(site, config, {
      onProgress: (event) => log.push(`${event.step}:${event.status}`),
    }),
  );
}

describe('NetlifyProvider', () => {
  let consoleLog: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
    updateManifestMock.mockReset();
    consoleLog = vi.spyOn(console, 'log');
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  test('uploads to an existing site, reports each step and returns the details history needs', async () => {
    const log: string[] = [];
    const fetchMock = stubNetlify(log);

    const result = await deploy(CONFIG, log);

    expect(result).toMatchObject({
      success: true,
      url: 'https://x.netlify.app',
      details: { deployId: 'deploy-9', siteId: 'site-1', filesUploaded: 1 },
    });
    expect(log).toEqual([
      'build:started',
      'build:completed',
      'upload:started',
      'POST /sites/site-1/deploys',
      'PUT /deploys/deploy-9/files/index.html',
      'upload:completed',
      'finalise:started',
      'GET /sites/site-1/deploys/deploy-9',
      'finalise:completed',
    ]);
    for (const [, init] of fetchMock.mock.calls) {
      expect((init.headers as Record<string, string>).Authorization).toBe('Bearer tok');
    }
    expect(updateManifestMock).not.toHaveBeenCalled();
    expect(consoleLog).not.toHaveBeenCalled();
  });

  test('saves a new site to the manifest before uploading', async () => {
    const log: string[] = [];
    updateManifestMock.mockImplementation(async () => log.push('manifest saved'));
    stubNetlify(log);
    const site = createSiteFixture('basicSite');

    const result = await deploy({ apiToken: 'tok' }, log, site);

    expect(result).toMatchObject({ success: true, details: { siteId: 'new-site', deployId: 'deploy-9' } });
    expect(log.indexOf('POST /sites')).toBeGreaterThan(log.indexOf('upload:started'));
    expect(log.indexOf('manifest saved')).toBeGreaterThan(log.indexOf('POST /sites'));
    expect(log.indexOf('manifest saved')).toBeLessThan(log.indexOf('POST /sites/new-site/deploys'));
    expect(updateManifestMock).toHaveBeenCalledWith(site.siteId, {
      ...site.manifest,
      publishingConfig: expect.objectContaining({
        provider: 'netlify',
        netlify: expect.objectContaining({ siteId: 'new-site', siteName: 'fixture-site' }),
      }),
    });
  });

  test('keeps the new site saved when the first upload fails', async () => {
    const log: string[] = [];
    stubNetlify(log, (_url, init) =>
      init.method === 'PUT' ? json({ message: 'Bad file' }, 422) : undefined,
    );

    const result = await deploy({ apiToken: 'tok' }, log);

    expect(result.success).toBe(false);
    expect(updateManifestMock).toHaveBeenCalledTimes(1);
  });

  test('sends a cleaned site name when creating a site', async () => {
    const log: string[] = [];
    const fetchMock = stubNetlify(log);

    await deploy({ apiToken: 'tok', siteName: 'My Blog!' }, log);

    const create = fetchMock.mock.calls.find(([url, init]) => url === `${API}/sites` && init.method === 'POST');
    expect(JSON.parse(create![1].body as string)).toEqual({ name: 'my-blog' });
  });

  test('a rejected token fails the upload step with the token message', async () => {
    const log: string[] = [];
    stubNetlify(log, () => json({ message: 'Access Denied' }, 401));

    const result = await deploy(CONFIG, log);

    expect(result).toEqual({ success: false, message: TOKEN_REJECTED });
    expect(log.filter((line) => line.includes(':'))).toEqual(['build:started', 'build:completed', 'upload:started']);
  });

  test("a deploy that errors while processing fails the finalise step with Netlify's message", async () => {
    const log: string[] = [];
    stubNetlify(log, (url, init) =>
      (init.method ?? 'GET') === 'GET' && url.endsWith('/deploys/deploy-9')
        ? json({ id: 'deploy-9', state: 'error', error_message: 'Build script returned non-zero exit code' })
        : undefined,
    );

    const result = await deploy(CONFIG, log);

    expect(result).toEqual({ success: false, message: 'Build script returned non-zero exit code' });
    expect(log.filter((line) => line.includes(':')).at(-1)).toBe('finalise:started');
  });

  test('a file name with # fails before any request, so no site is created', async () => {
    vi.mocked(buildSiteBundle).mockResolvedValueOnce({ 'index.html': 'x', 'blog/a#b.html': 'y' } as never);
    const log: string[] = [];
    const fetchMock = stubNetlify(log);

    const result = await deploy({ apiToken: 'tok' }, log);

    expect(result.success).toBe(false);
    expect(result.message).toContain('blog/a#b.html');
    expect(fetchMock).not.toHaveBeenCalled();
    expect(updateManifestMock).not.toHaveBeenCalled();
  });

  test('a missing token fails before any request', async () => {
    const log: string[] = [];
    const fetchMock = stubNetlify(log);

    const result = await deploy({ siteId: 'site-1' }, log);

    expect(result.success).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  describe('validateConfig', () => {
    test('checks the token against Netlify', async () => {
      const log: string[] = [];
      stubNetlify(log);

      expect(await new NetlifyProvider().validateConfig({ apiToken: 'tok' }, 'site-x')).toEqual({ valid: true, errors: [] });
      expect(log).toEqual(['GET /user']);
    });

    test('reports a rejected token', async () => {
      stubNetlify([], () => json({ message: 'Access Denied' }, 401));

      expect(await new NetlifyProvider().validateConfig({ apiToken: 'bad' })).toEqual({ valid: false, errors: [TOKEN_REJECTED] });
    });

    test('reports a missing token without a request', async () => {
      const fetchMock = stubNetlify([]);

      const result = await new NetlifyProvider().validateConfig({});

      expect(result.valid).toBe(false);
      expect(fetchMock).not.toHaveBeenCalled();
    });
  });
});
