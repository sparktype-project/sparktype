import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const captureHomePage = vi.fn();
const computeContentHash = vi.fn();
const getThumbnail = vi.fn();
const putThumbnail = vi.fn();
const sites = new Map<string, unknown>();

vi.mock('../captureHomePage', () => ({
  captureHomePage: (...a: unknown[]) => captureHomePage(...a),
  computeContentHash: (...a: unknown[]) => computeContentHash(...a),
}));
vi.mock('../siteThumbnail.store', () => ({
  getThumbnail: (...a: unknown[]) => getThumbnail(...a),
  putThumbnail: (...a: unknown[]) => putThumbnail(...a),
}));
vi.mock('@/core/state/useAppStore', () => ({
  useAppStore: { getState: () => ({ getSiteById: (id: string) => sites.get(id) }) },
}));

import { cancelThumbnail, onThumbnailChange, requestThumbnail, resetThumbnailQueueForTests } from '../thumbnailQueue';

const blob = new Blob(['img']);
const settle = () => vi.advanceTimersByTimeAsync(2000);

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => { resolve = r; });
  return { promise, resolve };
}

describe('thumbnailQueue', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    resetThumbnailQueueForTests();
    sites.clear();
    sites.set('a', { siteId: 'a' });
    sites.set('b', { siteId: 'b' });
    captureHomePage.mockReset();
    computeContentHash.mockReset();
    getThumbnail.mockReset();
    putThumbnail.mockReset();
    captureHomePage.mockResolvedValue({ blob, contentHash: 'h-new' });
    computeContentHash.mockResolvedValue('h-now');
    getThumbnail.mockResolvedValue(null);
    putThumbnail.mockResolvedValue(undefined);
  });
  afterEach(() => vi.useRealTimers());

  it('captures a requested site, stores the result and tells listeners', async () => {
    const heard: string[] = [];
    onThumbnailChange((id) => heard.push(id));
    requestThumbnail('a');
    await settle();
    expect(putThumbnail).toHaveBeenCalledWith('a', expect.objectContaining({ blob, contentHash: 'h-new' }));
    expect(heard).toEqual(['a']);
  });

  it('runs one capture at a time', async () => {
    const first = deferred<{ blob: Blob; contentHash: string }>();
    captureHomePage.mockReturnValueOnce(first.promise);
    requestThumbnail('a');
    requestThumbnail('b');
    await settle();
    expect(captureHomePage).toHaveBeenCalledTimes(1);
    first.resolve({ blob, contentHash: 'h1' });
    await settle();
    expect(captureHomePage).toHaveBeenCalledTimes(2);
  });

  it('captures a site once when it is requested twice before its turn', async () => {
    requestThumbnail('a');
    requestThumbnail('a');
    await settle();
    expect(captureHomePage).toHaveBeenCalledTimes(1);
  });

  it('skips a site that has not changed since its last capture', async () => {
    getThumbnail.mockResolvedValue({ blob, capturedAt: 1, contentHash: 'h-now' });
    requestThumbnail('a');
    await settle();
    expect(captureHomePage).not.toHaveBeenCalled();
  });

  it('captures an unchanged site when forced', async () => {
    getThumbnail.mockResolvedValue({ blob, capturedAt: 1, contentHash: 'h-now' });
    requestThumbnail('a', { force: true });
    await settle();
    expect(captureHomePage).toHaveBeenCalledTimes(1);
  });

  it('drops a request that is cancelled before its turn', async () => {
    requestThumbnail('a');
    cancelThumbnail('a');
    await settle();
    expect(captureHomePage).not.toHaveBeenCalled();
  });

  it('stores nothing for a site cancelled while its capture is running', async () => {
    const running = deferred<{ blob: Blob; contentHash: string }>();
    captureHomePage.mockReturnValueOnce(running.promise);
    const heard = vi.fn();
    onThumbnailChange(heard);
    requestThumbnail('a');
    await settle();
    expect(captureHomePage).toHaveBeenCalledTimes(1);
    cancelThumbnail('a');
    running.resolve({ blob, contentHash: 'h1' });
    await settle();
    expect(putThumbnail).not.toHaveBeenCalled();
    expect(heard).not.toHaveBeenCalled();
  });

  it('stores nothing when the site is gone by the time its capture finishes', async () => {
    const running = deferred<{ blob: Blob; contentHash: string }>();
    captureHomePage.mockReturnValueOnce(running.promise);
    requestThumbnail('a');
    await settle();
    sites.delete('a');
    running.resolve({ blob, contentHash: 'h1' });
    await settle();
    expect(putThumbnail).not.toHaveBeenCalled();
  });

  it('captures a site again when it is requested after being cancelled', async () => {
    requestThumbnail('a');
    cancelThumbnail('a');
    requestThumbnail('a');
    await settle();
    expect(putThumbnail).toHaveBeenCalledWith('a', expect.anything());
  });

  it('drops a site that is no longer in the app when its turn comes', async () => {
    requestThumbnail('a');
    sites.delete('a');
    await settle();
    expect(captureHomePage).not.toHaveBeenCalled();
  });

  it('stores nothing and stays quiet when the capture gives no image', async () => {
    captureHomePage.mockResolvedValue(null);
    const heard = vi.fn();
    onThumbnailChange(heard);
    requestThumbnail('a');
    await settle();
    expect(putThumbnail).not.toHaveBeenCalled();
    expect(heard).not.toHaveBeenCalled();
  });

  it('carries on with the next site after a capture throws', async () => {
    captureHomePage.mockRejectedValueOnce(new Error('boom'));
    requestThumbnail('a');
    requestThumbnail('b');
    await settle();
    expect(putThumbnail).toHaveBeenCalledWith('b', expect.anything());
  });

  it('stops telling a listener once it unsubscribes', async () => {
    const heard = vi.fn();
    const off = onThumbnailChange(heard);
    off();
    requestThumbnail('a');
    await settle();
    expect(heard).not.toHaveBeenCalled();
  });
});
