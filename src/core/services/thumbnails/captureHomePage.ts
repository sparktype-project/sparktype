/**
 * Captures a site's home page as a small image for the sites page.
 *
 * The page is rendered to a self-contained HTML string, the same one the in-app preview uses,
 * loaded into a hidden same-origin frame (scripts blocked) and rasterised, then downscaled.
 * Any failure gives `null`: a missing thumbnail is never an error, the card shows a placeholder.
 */
import { resolvePageContent } from '@/core/services/pageResolver.service';
import { render } from '@/core/services/renderer/render.service';
import { sha256Hex } from '@/core/services/sync/hash';
import { PageType, type LocalSiteData } from '@/core/types';

export const CAPTURE_WIDTH = 1200;
export const CAPTURE_HEIGHT = 900;
export const THUMB_WIDTH = 640;
export const THUMB_HEIGHT = 480;
/** The longest the frame may take to load its fonts, styles and images. */
const SETTLE_TIMEOUT_MS = 10_000;
/** The longest the rasteriser may take; past this the capture is abandoned so the queue moves on. */
export const RASTERISE_TIMEOUT_MS = 20_000;

/** Turns a loaded document into the finished thumbnail image, or `null` if it cannot. */
export type Rasteriser = (doc: Document) => Promise<Blob | null>;

let customRasteriser: Rasteriser | null = null;

/** Replaces the rasteriser; tests use it because jsdom cannot draw. Pass `null` to restore. */
export function setRasteriser(fn: Rasteriser | null): void {
  customRasteriser = fn;
}

/** A hash of everything that shows on the home page: the manifest and every page, in path order. */
export async function computeContentHash(site: LocalSiteData): Promise<string> {
  const files = [...(site.contentFiles ?? [])]
    .sort((a, b) => a.path.localeCompare(b.path))
    .map((file) => [file.path, file.frontmatter, file.content]);
  const bytes = new TextEncoder().encode(JSON.stringify([site.manifest, files]));
  return sha256Hex(bytes);
}

function waitFor<T>(promise: Promise<T>, ms: number): Promise<void> {
  return Promise.race([
    promise.then(() => undefined),
    new Promise<void>((resolve) => setTimeout(resolve, ms)),
  ]);
}

async function settle(doc: Document): Promise<void> {
  const pending: Promise<unknown>[] = [];
  if (doc.fonts?.ready) pending.push(doc.fonts.ready);
  for (const image of Array.from(doc.images)) {
    if (!image.complete) {
      pending.push(new Promise((resolve) => { image.onload = image.onerror = resolve; }));
    }
  }
  for (const link of Array.from(doc.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"]'))) {
    if (!link.sheet) {
      pending.push(new Promise((resolve) => { link.onload = link.onerror = resolve; }));
    }
  }
  await waitFor(Promise.all(pending), SETTLE_TIMEOUT_MS);
}

async function defaultRasteriser(doc: Document): Promise<Blob | null> {
  const { default: html2canvas } = await import('html2canvas-pro');
  const full = await html2canvas(doc.documentElement, {
    width: CAPTURE_WIDTH,
    height: CAPTURE_HEIGHT,
    windowWidth: CAPTURE_WIDTH,
    windowHeight: CAPTURE_HEIGHT,
    useCORS: true,
    logging: false,
  });
  const small = document.createElement('canvas');
  small.width = THUMB_WIDTH;
  small.height = THUMB_HEIGHT;
  const context = small.getContext('2d');
  if (!context) return null;
  context.drawImage(full, 0, 0, full.width, full.height, 0, 0, THUMB_WIDTH, THUMB_HEIGHT);
  return encodeThumbnail(small);
}

/**
 * Encodes the canvas as WebP, or as JPEG where the browser answers a WebP request with a PNG
 * (Safari does), since a PNG of a page is far larger than a thumbnail should be.
 */
export async function encodeThumbnail(canvas: HTMLCanvasElement): Promise<Blob | null> {
  const encode = (type: string) =>
    new Promise<Blob | null>((resolve) => canvas.toBlob((blob) => resolve(blob), type, 0.8));
  const webp = await encode('image/webp');
  if (webp && webp.type === 'image/webp') return webp;
  const jpeg = await encode('image/jpeg');
  return jpeg ?? webp;
}

export async function captureHomePage(
  site: LocalSiteData,
): Promise<{ blob: Blob; contentHash: string } | null> {
  let frame: HTMLIFrameElement | null = null;
  try {
    const resolution = await resolvePageContent(site, []);
    if (resolution.type === PageType.NotFound) return null;

    const html = await render(site, resolution, {
      siteRootPath: '/',
      isExport: false,
      forIframe: true,
    });

    frame = document.createElement('iframe');
    frame.setAttribute('sandbox', 'allow-same-origin');
    frame.setAttribute('aria-hidden', 'true');
    frame.tabIndex = -1;
    frame.setAttribute('inert', '');
    frame.style.cssText = `position:fixed;left:-10000px;top:0;width:${CAPTURE_WIDTH}px;height:${CAPTURE_HEIGHT}px;border:0;pointer-events:none`;
    document.body.appendChild(frame);

    const doc = frame.contentDocument;
    if (!doc) return null;
    doc.open();
    doc.write(html);
    doc.close();
    await settle(doc);

    const rasterise = customRasteriser ?? defaultRasteriser;
    const blob = await Promise.race([
      rasterise(doc),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), RASTERISE_TIMEOUT_MS)),
    ]);
    if (!blob) return null;
    return { blob, contentHash: await computeContentHash(site) };
  } catch (error) {
    console.warn('Could not capture a thumbnail:', error);
    return null;
  } finally {
    frame?.remove();
  }
}
