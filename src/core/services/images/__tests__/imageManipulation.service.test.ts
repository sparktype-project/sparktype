import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { cropAndResizeImage } from '../imageManipulation.service';

/** jsdom has no canvas, so this one records how it was used and reports a chosen alpha value. */
describe('cropAndResizeImage output format', () => {
  let alpha: number;
  let filled: boolean;
  const originalCreate = document.createElement.bind(document);

  beforeEach(() => {
    alpha = 255;
    filled = false;
    vi.stubGlobal('Image', class {
      naturalWidth = 100;
      naturalHeight = 100;
      onload: (() => void) | null = null;
      set src(_value: string) { queueMicrotask(() => this.onload?.()); }
    });
    URL.createObjectURL = vi.fn(() => 'blob:x');
    URL.revokeObjectURL = vi.fn();
    vi.spyOn(document, 'createElement').mockImplementation(((tag: string) => {
      if (tag !== 'canvas') return originalCreate(tag);
      return {
        width: 0,
        height: 0,
        getContext: () => ({
          fillRect: () => { filled = true; },
          drawImage: () => undefined,
          getImageData: () => ({ data: new Uint8ClampedArray([1, 2, 3, 255, 1, 2, 3, alpha]) }),
        }),
        toBlob: (done: (blob: Blob) => void, type: string) => done(new Blob(['x'], { type })),
      };
    }) as typeof document.createElement);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  const resize = async (type: string) =>
    (await cropAndResizeImage(new Blob(['x'], { type }), { width: 50 })).type;

  test('keeps transparency, without painting a background', async () => {
    alpha = 0;
    expect(await resize('image/png')).toBe('image/png');
    expect(await resize('image/webp')).toBe('image/webp');
    expect(await resize('image/gif')).toBe('image/png');
    expect(filled).toBe(false);
  });

  test('an image with a missing type is still checked', async () => {
    alpha = 128;
    expect(await resize('')).toBe('image/png');
  });

  test('an image with no transparency becomes a JPEG', async () => {
    expect(await resize('image/png')).toBe('image/jpeg');
    expect(await resize('image/jpeg')).toBe('image/jpeg');
  });
});
