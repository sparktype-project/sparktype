import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PageType, type LocalSiteData } from '@/core/types';

const resolvePageContent = vi.fn();
const render = vi.fn();

vi.mock('@/core/services/pageResolver.service', () => ({
  resolvePageContent: (...args: unknown[]) => resolvePageContent(...args),
}));
vi.mock('@/core/services/renderer/render.service', () => ({
  render: (...args: unknown[]) => render(...args),
}));

import {
  CAPTURE_HEIGHT,
  CAPTURE_WIDTH,
  RASTERISE_TIMEOUT_MS,
  encodeThumbnail,
  captureHomePage,
  computeContentHash,
  setRasteriser,
} from '../captureHomePage';

function site(overrides: { title?: string; files?: Array<{ path: string; content: string }> } = {}): LocalSiteData {
  return {
    siteId: 's1',
    manifest: { siteId: 's1', title: overrides.title ?? 'Site', structure: [], theme: { name: 'sparksite', config: {} } },
    contentFiles: (overrides.files ?? [{ path: 'content/a.md', content: 'A' }, { path: 'content/b.md', content: 'B' }]).map((f) => ({
      slug: f.path,
      path: f.path,
      frontmatter: { title: f.path },
      content: f.content,
    })),
  } as unknown as LocalSiteData;
}

describe('computeContentHash', () => {
  it('is the same for equal sites, whatever the file order', async () => {
    const a = site({ files: [{ path: 'content/a.md', content: 'A' }, { path: 'content/b.md', content: 'B' }] });
    const b = site({ files: [{ path: 'content/b.md', content: 'B' }, { path: 'content/a.md', content: 'A' }] });
    expect(await computeContentHash(a)).toBe(await computeContentHash(b));
  });

  it('changes when a page body changes', async () => {
    const before = await computeContentHash(site());
    const after = await computeContentHash(site({ files: [{ path: 'content/a.md', content: 'A!' }, { path: 'content/b.md', content: 'B' }] }));
    expect(after).not.toBe(before);
  });

  it('changes when the manifest changes', async () => {
    expect(await computeContentHash(site({ title: 'One' }))).not.toBe(await computeContentHash(site({ title: 'Two' })));
  });
});

describe('captureHomePage', () => {
  beforeEach(() => {
    resolvePageContent.mockReset();
    render.mockReset();
    resolvePageContent.mockResolvedValue({ type: PageType.SinglePage });
    render.mockResolvedValue('<html><body><h1>Hi</h1></body></html>');
  });
  afterEach(() => {
    setRasteriser(null);
    document.body.innerHTML = '';
  });

  it('returns the rasterised image with the content hash', async () => {
    const blob = new Blob(['img'], { type: 'image/webp' });
    setRasteriser(async () => blob);
    const s = site();
    expect(await captureHomePage(s)).toEqual({ blob, contentHash: await computeContentHash(s) });
  });

  it('renders the home page for an iframe', async () => {
    setRasteriser(async () => new Blob(['x']));
    await captureHomePage(site());
    expect(resolvePageContent).toHaveBeenCalledWith(expect.anything(), []);
    expect(render).toHaveBeenCalledWith(expect.anything(), expect.anything(), expect.objectContaining({ forIframe: true, isExport: false }));
  });

  it('gives the rasteriser a 1200 x 900 frame and removes it afterwards', async () => {
    let seen: { w: string; h: string; inDom: boolean } | null = null;
    setRasteriser(async (doc) => {
      const frame = doc.defaultView?.frameElement as HTMLIFrameElement | null;
      seen = { w: frame?.style.width ?? '', h: frame?.style.height ?? '', inDom: document.body.contains(frame) };
      return new Blob(['x']);
    });
    await captureHomePage(site());
    expect(seen).toEqual({ w: `${CAPTURE_WIDTH}px`, h: `${CAPTURE_HEIGHT}px`, inDom: true });
    expect(document.querySelector('iframe')).toBeNull();
  });

  it('returns null and never rasterises when the site has no home page', async () => {
    const rasterise = vi.fn();
    setRasteriser(rasterise);
    resolvePageContent.mockResolvedValue({ type: PageType.NotFound, errorMessage: 'No homepage' });
    expect(await captureHomePage(site())).toBeNull();
    expect(rasterise).not.toHaveBeenCalled();
  });

  it('returns null when rendering throws', async () => {
    setRasteriser(async () => new Blob(['x']));
    render.mockRejectedValue(new Error('boom'));
    expect(await captureHomePage(site())).toBeNull();
  });

  it('returns null and removes the frame when the rasteriser throws', async () => {
    setRasteriser(async () => {
      throw new Error('canvas failed');
    });
    expect(await captureHomePage(site())).toBeNull();
    expect(document.querySelector('iframe')).toBeNull();
  });

  it('keeps the hidden frame out of the keyboard and accessibility tree', async () => {
    let inert: string | null = null;
    setRasteriser(async (doc) => {
      inert = (doc.defaultView?.frameElement as HTMLIFrameElement).getAttribute('inert');
      return new Blob(['x']);
    });
    await captureHomePage(site());
    expect(inert).toBe('');
  });

  it('gives up on a rasteriser that never finishes, and removes the frame', async () => {
    vi.useFakeTimers();
    try {
      setRasteriser(() => new Promise<Blob | null>(() => {}));
      const pending = captureHomePage(site());
      await vi.advanceTimersByTimeAsync(RASTERISE_TIMEOUT_MS + 1000);
      expect(await pending).toBeNull();
      expect(document.querySelector('iframe')).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it('returns null when the rasteriser gives no image', async () => {
    setRasteriser(async () => null);
    expect(await captureHomePage(site())).toBeNull();
  });
});

describe('encodeThumbnail', () => {
  const canvasThatMakes = (types: Record<string, string>) => ({
    toBlob: (cb: (b: Blob | null) => void, type: string) => cb(types[type] ? new Blob(['x'], { type: types[type] }) : null),
  });

  it('uses WebP when the browser makes one', async () => {
    const blob = await encodeThumbnail(canvasThatMakes({ 'image/webp': 'image/webp' }) as unknown as HTMLCanvasElement);
    expect(blob?.type).toBe('image/webp');
  });

  it('falls back to JPEG when the browser answers a WebP request with a PNG', async () => {
    const blob = await encodeThumbnail(
      canvasThatMakes({ 'image/webp': 'image/png', 'image/jpeg': 'image/jpeg' }) as unknown as HTMLCanvasElement,
    );
    expect(blob?.type).toBe('image/jpeg');
  });

  it('gives nothing when the canvas cannot encode', async () => {
    expect(await encodeThumbnail(canvasThatMakes({}) as unknown as HTMLCanvasElement)).toBeNull();
  });
});
