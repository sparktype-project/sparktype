import { createHash } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { NetlifyApiClient, NetlifyDeploy } from '../netlifyApiClient';
import { deployFiles } from '../netlifyDeployment';

const TIMEOUT_MESSAGE = 'Netlify is taking longer than expected. Check the deploy in your Netlify dashboard.';

const sha1 = (content: string | Uint8Array) => createHash('sha1').update(content).digest('hex');

interface Upload {
  deployId: string;
  path: string;
  bytes: Uint8Array;
  at: number;
}

/**
 * Stands in for the API client. `createDeploy` returns the first scripted deploy and each
 * `getDeploy` the next one; the last one repeats.
 */
class FakeNetlify {
  readonly uploads: Upload[] = [];
  readonly digests: Record<string, string>[] = [];
  readonly events: string[] = [];
  private step = 0;

  private readonly script: Partial<NetlifyDeploy>[];

  constructor(script: Partial<NetlifyDeploy>[]) {
    this.script = script;
  }

  private next(): NetlifyDeploy {
    const deploy = this.script[Math.min(this.step, this.script.length - 1)];
    this.step += 1;
    return { id: 'd1', state: 'ready', required: [], ...deploy };
  }

  createDeploy = vi.fn(async (_siteId: string, files: Record<string, string>) => {
    this.digests.push(files);
    this.events.push('create');
    return this.next();
  });

  getDeploy = vi.fn(async () => {
    const deploy = this.next();
    this.events.push(`poll:${deploy.state}`);
    return deploy;
  });

  uploadFile = vi.fn(async (deployId: string, path: string, body: string | Uint8Array) => {
    const bytes = typeof body === 'string' ? new TextEncoder().encode(body) : body;
    this.uploads.push({ deployId, path, bytes, at: Date.now() });
    this.events.push(`upload:${path}`);
  });

  get client() {
    return this as unknown as NetlifyApiClient;
  }
}

/**
 * Runs fake timers until the promise settles; the hashing runs off the timer queue. A long wait
 * needs a bigger step: 10 minutes in 50ms steps is slow enough to time out on a busy machine.
 */
async function settle<T>(promise: Promise<T>, stepMs = 50): Promise<{ value?: T; error?: Error }> {
  let outcome: { value?: T; error?: Error } | undefined;
  promise.then(
    (value) => (outcome = { value }),
    (error: Error) => (outcome = { error }),
  );
  for (let i = 0; i < 100_000 && !outcome; i++) {
    await new Promise((resolve) => setImmediate(resolve));
    await vi.advanceTimersByTimeAsync(stepMs);
  }
  if (!outcome) throw new Error('deployFiles never settled');
  return outcome;
}

const files = (entries: Record<string, string | Uint8Array>) => new Map(Object.entries(entries));

describe('deployFiles', () => {
  beforeEach(() => vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] }));
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  test('sends a SHA-1 digest keyed by absolute path, for strings and bytes', async () => {
    const bytes = new Uint8Array([0, 1, 2, 250, 251]);
    const fake = new FakeNetlify([{ state: 'ready', required: [] }]);

    await settle(deployFiles(fake.client, 'site-1', files({ 'index.html': '<html>Café</html>', 'img/a.png': bytes })));

    expect(fake.createDeploy).toHaveBeenCalledWith('site-1', expect.any(Object));
    expect(fake.digests[0]).toEqual({
      '/index.html': sha1('<html>Café</html>'),
      '/img/a.png': sha1(bytes),
    });
  });

  test('uploads only required files, and a shared hash once', async () => {
    const fake = new FakeNetlify([
      { state: 'prepared', required: [sha1('same'), sha1('changed')] },
      { state: 'ready' },
    ]);

    const { value, error } = await settle(
      deployFiles(fake.client, 'site-1', files({ 'a.html': 'same', 'b.html': 'same', 'c.html': 'changed', 'd.html': 'unchanged' })),
    );

    expect(error).toBeUndefined();
    expect(value).toEqual({ deployId: 'd1', url: undefined });
    expect(fake.uploads.map((u) => u.path).sort()).toEqual(['/a.html', '/c.html']);
    expect(fake.uploads.every((u) => u.deployId === 'd1')).toBe(true);
    expect(new TextDecoder().decode(fake.uploads.find((u) => u.path === '/c.html')!.bytes)).toBe('changed');
  });

  test('polls while preparing, uploads, then polls until ready', async () => {
    const onUploaded = vi.fn(() => fake.events.push('uploaded'));
    const fake = new FakeNetlify([
      { state: 'preparing' },
      { state: 'preparing' },
      { state: 'prepared', required: [sha1('x')] },
      { state: 'uploaded' },
      { state: 'processing' },
      { state: 'ready', url: 'https://site.netlify.app' },
    ]);

    const { value } = await settle(deployFiles(fake.client, 'site-1', files({ 'x.html': 'x' }), onUploaded));

    expect(fake.events).toEqual([
      'create', 'poll:preparing', 'poll:prepared', 'upload:/x.html', 'uploaded', 'poll:uploaded', 'poll:processing', 'poll:ready',
    ]);
    expect(value).toEqual({ deployId: 'd1', url: 'https://site.netlify.app' });
    expect(onUploaded).toHaveBeenCalledTimes(1);
  });

  test('polls every 2 seconds', async () => {
    const times: number[] = [];
    const fake = new FakeNetlify([{ state: 'preparing' }]);
    fake.getDeploy.mockImplementation(async () => {
      times.push(Date.now());
      return { id: 'd1', state: times.length < 3 ? 'preparing' : 'ready', required: [] };
    });

    await settle(deployFiles(fake.client, 'site-1', files({ 'x.html': 'x' })));

    expect(times).toHaveLength(3);
    expect(times[1] - times[0]).toBeGreaterThanOrEqual(2_000);
    expect(times[1] - times[0]).toBeLessThan(2_100);
  });

  test('nothing required and ready: succeeds without uploading', async () => {
    const onUploaded = vi.fn();
    const fake = new FakeNetlify([{ state: 'ready', required: [], url: 'https://site.netlify.app' }]);

    const { value } = await settle(deployFiles(fake.client, 'site-1', files({ 'x.html': 'x' }), onUploaded));

    expect(value).toEqual({ deployId: 'd1', url: 'https://site.netlify.app' });
    expect(fake.uploadFile).not.toHaveBeenCalled();
    expect(onUploaded).toHaveBeenCalledTimes(1);
  });

  test("rejects with Netlify's error_message when the deploy fails while preparing", async () => {
    const fake = new FakeNetlify([{ state: 'preparing' }, { state: 'error', errorMessage: 'Deploy limit reached' }]);

    const { error } = await settle(deployFiles(fake.client, 'site-1', files({ 'x.html': 'x' })));

    expect(error?.message).toBe('Deploy limit reached');
    expect(fake.uploadFile).not.toHaveBeenCalled();
  });

  test.each([
    ['uses the error_message', { errorMessage: 'Blocked by policy' }, 'Blocked by policy'],
    ['falls back to the no-message copy', {}, 'Netlify reported an error with this deploy.'],
  ])('a rejected deploy fails at once and %s', async (_name, extra, expected) => {
    const fake = new FakeNetlify([{ state: 'preparing' }, { state: 'rejected', ...extra }]);

    const { error } = await settle(deployFiles(fake.client, 'site-1', files({ 'x.html': 'x' })));

    expect(error?.message).toBe(expected);
    expect(error?.message).not.toBe(TIMEOUT_MESSAGE);
  });

  test("rejects with Netlify's error_message when processing fails", async () => {
    const fake = new FakeNetlify([
      { state: 'prepared', required: [sha1('x')] },
      { state: 'error', errorMessage: 'Processing failed' },
    ]);

    const { error } = await settle(deployFiles(fake.client, 'site-1', files({ 'x.html': 'x' })));

    expect(error?.message).toBe('Processing failed');
  });

  test('rejects when one upload keeps failing, and never waits for ready', async () => {
    const onUploaded = vi.fn();
    const fake = new FakeNetlify([{ state: 'prepared', required: [sha1('a'), sha1('b'), sha1('c')] }, { state: 'ready' }]);
    fake.uploadFile.mockImplementation(async (_id, path) => {
      if (path === '/b.html') throw new Error('Netlify upload failed');
    });

    const { error } = await settle(deployFiles(fake.client, 'site-1', files({ 'a.html': 'a', 'b.html': 'b', 'c.html': 'c' }), onUploaded));

    expect(error?.message).toBe('Netlify upload failed');
    expect(onUploaded).not.toHaveBeenCalled();
    expect(fake.getDeploy).not.toHaveBeenCalled();
  });

  test('starts no more uploads once one has failed', async () => {
    const entries = Object.fromEntries(Array.from({ length: 20 }, (_, i) => [`p${i}.html`, `page ${i}`]));
    const fake = new FakeNetlify([{ state: 'prepared', required: Object.values(entries).map(sha1) }, { state: 'ready' }]);
    fake.uploadFile.mockImplementation(async (_id, path) => {
      if (path === '/p0.html') throw new Error('Netlify upload failed');
    });

    const { error } = await settle(deployFiles(fake.client, 'site-1', files(entries)));

    expect(error?.message).toBe('Netlify upload failed');
    // The other workers are still waiting their turn; let them run.
    await vi.advanceTimersByTimeAsync(10_000);
    expect(fake.uploadFile.mock.calls.length).toBeLessThanOrEqual(6);
  });

  test('rejects when Netlify asks for a file the site does not have', async () => {
    const fake = new FakeNetlify([{ state: 'prepared', required: [sha1('ghost')] }, { state: 'ready' }]);

    const { error } = await settle(deployFiles(fake.client, 'site-1', files({ 'x.html': 'x' })));

    expect(error?.message).toBe(`Netlify asked for a file this site doesn't have (${sha1('ghost')}). Publish again.`);
    expect(fake.getDeploy).not.toHaveBeenCalled();
  });

  test('hashes only the bytes inside a view', async () => {
    const whole = new Uint8Array([9, 9, 1, 2, 3, 9, 9]);
    const view = whole.subarray(2, 5);
    const fake = new FakeNetlify([{ state: 'ready' }]);

    await settle(deployFiles(fake.client, 'site-1', files({ 'a.bin': view })));

    expect(fake.digests[0]).toEqual({ '/a.bin': sha1(new Uint8Array([1, 2, 3])) });
  });

  test.each(['blog/a#b.html', 'search?q.html'])('rejects %s before any request and names it', async (path) => {
    const fake = new FakeNetlify([{ state: 'ready' }]);

    const { error } = await settle(deployFiles(fake.client, 'site-1', files({ 'index.html': 'x', [path]: 'y' })));

    expect(error?.message).toContain(path);
    expect(fake.createDeploy).not.toHaveBeenCalled();
  });

  test('uploads a 10MB file in full', async () => {
    const big = new Uint8Array(10 * 1024 * 1024).fill(7);
    const fake = new FakeNetlify([{ state: 'prepared', required: [sha1(big)] }, { state: 'ready' }]);

    const { error } = await settle(deployFiles(fake.client, 'site-1', files({ 'img/big.jpg': big })));

    expect(error).toBeUndefined();
    expect(fake.uploads).toHaveLength(1);
    expect(fake.uploads[0].bytes.length).toBe(big.length);
  });

  test('starts uploads at least 130ms apart', async () => {
    const entries = Object.fromEntries(Array.from({ length: 20 }, (_, i) => [`p${i}.html`, `page ${i}`]));
    const fake = new FakeNetlify([{ state: 'prepared', required: Object.values(entries).map(sha1) }, { state: 'ready' }]);

    await settle(deployFiles(fake.client, 'site-1', files(entries)));

    expect(fake.uploads).toHaveLength(20);
    const starts = fake.uploads.map((u) => u.at).sort((a, b) => a - b);
    for (let i = 1; i < starts.length; i++) {
      expect(starts[i] - starts[i - 1]).toBeGreaterThanOrEqual(130);
    }
  });

  test('runs at most 6 uploads at once', async () => {
    const entries = Object.fromEntries(Array.from({ length: 20 }, (_, i) => [`p${i}.html`, `page ${i}`]));
    const fake = new FakeNetlify([{ state: 'prepared', required: Object.values(entries).map(sha1) }, { state: 'ready' }]);
    let running = 0;
    let peak = 0;
    fake.uploadFile.mockImplementation(async () => {
      running += 1;
      peak = Math.max(peak, running);
      await new Promise((resolve) => setTimeout(resolve, 5_000));
      running -= 1;
    });

    await settle(deployFiles(fake.client, 'site-1', files(entries)));

    expect(fake.uploadFile).toHaveBeenCalledTimes(20);
    expect(peak).toBe(6);
  });

  test('times out after 10 minutes of preparing', async () => {
    const fake = new FakeNetlify([{ state: 'preparing' }]);

    const { error } = await settle(deployFiles(fake.client, 'site-1', files({ 'x.html': 'x' })), 2_000);

    expect(error?.message).toBe(TIMEOUT_MESSAGE);
    expect(fake.getDeploy.mock.calls.length).toBeGreaterThan(250);
  });

  test('times out after 10 minutes of processing', async () => {
    const fake = new FakeNetlify([{ state: 'prepared', required: [] }, { state: 'processing' }]);

    const { error } = await settle(deployFiles(fake.client, 'site-1', files({ 'x.html': 'x' })), 2_000);

    expect(error?.message).toBe(TIMEOUT_MESSAGE);
  });

  test('rejects with a clear message when the browser has no Web Crypto', async () => {
    vi.stubGlobal('crypto', {});
    const fake = new FakeNetlify([{ state: 'ready' }]);

    const { error } = await settle(deployFiles(fake.client, 'site-1', files({ 'x.html': 'x' })));

    expect(error?.message).toMatch(/HTTPS/);
    expect(fake.createDeploy).not.toHaveBeenCalled();
  });
});
