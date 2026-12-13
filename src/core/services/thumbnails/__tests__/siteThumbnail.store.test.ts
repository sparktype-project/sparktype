import { beforeEach, describe, expect, it, vi } from 'vitest';

const backing = new Map<string, unknown>();

vi.mock('@/core/services/storage/siteStorage.service', () => ({
  readMetadata: vi.fn(async (store: string, key: string) => backing.get(`${store}/${key}`) ?? null),
  writeMetadata: vi.fn(async (store: string, key: string, value: unknown) => {
    backing.set(`${store}/${key}`, value);
  }),
  removeMetadata: vi.fn(async (store: string, key: string) => {
    backing.delete(`${store}/${key}`);
  }),
}));

import { deleteThumbnail, getThumbnail, putThumbnail, type StoredThumbnail } from '../siteThumbnail.store';

function thumb(label: string, hash = 'h1'): StoredThumbnail {
  return { blob: new Blob([label], { type: 'image/webp' }), capturedAt: 1000, contentHash: hash };
}

describe('siteThumbnail.store', () => {
  beforeEach(() => backing.clear());

  it('returns what was stored for a site', async () => {
    const stored = thumb('a');
    await putThumbnail('site-1', stored);
    expect(await getThumbnail('site-1')).toEqual(stored);
  });

  it('returns null for a site with no thumbnail', async () => {
    expect(await getThumbnail('nope')).toBeNull();
  });

  it('keeps thumbnails separate per site', async () => {
    await putThumbnail('a', thumb('a', 'ha'));
    await putThumbnail('b', thumb('b', 'hb'));
    expect((await getThumbnail('a'))?.contentHash).toBe('ha');
    expect((await getThumbnail('b'))?.contentHash).toBe('hb');
  });

  it('replaces an earlier thumbnail for the same site', async () => {
    await putThumbnail('a', thumb('old', 'old'));
    await putThumbnail('a', thumb('new', 'new'));
    expect((await getThumbnail('a'))?.contentHash).toBe('new');
  });

  it('removes a thumbnail', async () => {
    await putThumbnail('a', thumb('a'));
    await deleteThumbnail('a');
    expect(await getThumbnail('a')).toBeNull();
  });
});
