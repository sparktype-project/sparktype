import {
  THUMBNAIL_HEIGHT,
  THUMBNAIL_MAX_BYTES,
  THUMBNAIL_WIDTH,
  checkThemeThumbnail,
  readImageDimensions,
} from '../themeThumbnail';

function png(width: number, height: number): Uint8Array {
  const bytes = new Uint8Array(33);
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
  bytes.set([0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52], 8);
  new DataView(bytes.buffer).setUint32(16, width);
  new DataView(bytes.buffer).setUint32(20, height);
  return bytes;
}

function jpeg(width: number, height: number): Uint8Array {
  // SOI, an APP0 segment to skip, then SOF0 with the size.
  const bytes = new Uint8Array(2 + 4 + 14 + 4 + 9);
  bytes.set([0xff, 0xd8], 0);
  bytes.set([0xff, 0xe0, 0x00, 0x10], 2); // APP0, length 16 (includes the 2 length bytes)
  bytes.set([0xff, 0xc0, 0x00, 0x0b, 0x08], 2 + 4 + 14);
  const view = new DataView(bytes.buffer);
  view.setUint16(2 + 4 + 14 + 5, height);
  view.setUint16(2 + 4 + 14 + 7, width);
  return bytes;
}

function webpExtended(width: number, height: number): Uint8Array {
  const bytes = new Uint8Array(30);
  bytes.set([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50, 0x56, 0x50, 0x38, 0x58], 0);
  const w = width - 1;
  const h = height - 1;
  bytes.set([w & 0xff, (w >> 8) & 0xff, (w >> 16) & 0xff], 24);
  bytes.set([h & 0xff, (h >> 8) & 0xff, (h >> 16) & 0xff], 27);
  return bytes;
}

function webpLossy(width: number, height: number): Uint8Array {
  const bytes = new Uint8Array(30);
  bytes.set([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50, 0x56, 0x50, 0x38, 0x20], 0);
  bytes.set([0x9d, 0x01, 0x2a], 23);
  bytes.set([width & 0xff, (width >> 8) & 0x3f], 26);
  bytes.set([height & 0xff, (height >> 8) & 0x3f], 28);
  return bytes;
}

describe('readImageDimensions', () => {
  test('reads a PNG', () => {
    expect(readImageDimensions(png(1200, 900))).toEqual({ width: 1200, height: 900 });
  });

  test('reads a JPEG past an earlier segment', () => {
    expect(readImageDimensions(jpeg(1200, 900))).toEqual({ width: 1200, height: 900 });
  });

  test('reads an extended and a lossy WebP', () => {
    expect(readImageDimensions(webpExtended(1200, 900))).toEqual({ width: 1200, height: 900 });
    expect(readImageDimensions(webpLossy(1200, 900))).toEqual({ width: 1200, height: 900 });
  });

  test('returns null for bytes that are not an image', () => {
    expect(readImageDimensions(new TextEncoder().encode('<svg></svg>'))).toBeNull();
    expect(readImageDimensions(new Uint8Array(0))).toBeNull();
  });
});

const blob = (bytes: Uint8Array) => new Blob([bytes as BlobPart]);

describe('checkThemeThumbnail', () => {
  test('no thumbnail field is fine and says nothing', async () => {
    expect(await checkThemeThumbnail(undefined, new Map())).toEqual({ warnings: [] });
  });

  test('a good thumbnail is kept without a warning', async () => {
    const files = new Map<string, string | Blob>([['thumbnail.png', blob(png(THUMBNAIL_WIDTH, THUMBNAIL_HEIGHT))]]);
    expect(await checkThemeThumbnail('thumbnail.png', files)).toEqual({ path: 'thumbnail.png', warnings: [] });
  });

  test('a file that is not in the package is dropped with a warning', async () => {
    const result = await checkThemeThumbnail('thumbnail.png', new Map());
    expect(result.path).toBeUndefined();
    expect(result.warnings[0]).toMatch(/thumbnail\.png.*not in the theme/i);
  });

  test('a format other than PNG, JPG or WebP is dropped', async () => {
    const files = new Map<string, string | Blob>([['thumbnail.gif', blob(new Uint8Array(40))]]);
    const result = await checkThemeThumbnail('thumbnail.gif', files);
    expect(result.path).toBeUndefined();
    expect(result.warnings[0]).toMatch(/PNG, JPG or WebP/);
  });

  test('a file over the size limit is dropped', async () => {
    const big = new Uint8Array(THUMBNAIL_MAX_BYTES + 1);
    big.set(png(THUMBNAIL_WIDTH, THUMBNAIL_HEIGHT), 0);
    const result = await checkThemeThumbnail('thumbnail.png', new Map([['thumbnail.png', blob(big)]]));
    expect(result.path).toBeUndefined();
    expect(result.warnings[0]).toMatch(/500 KB/);
  });

  test('a path that leaves the theme folder is dropped', async () => {
    const result = await checkThemeThumbnail('../thumbnail.png', new Map([['../thumbnail.png', blob(png(1200, 900))]]));
    expect(result.path).toBeUndefined();
    expect(result.warnings.length).toBe(1);
  });

  test('a path that is not text is dropped', async () => {
    const result = await checkThemeThumbnail(42, new Map());
    expect(result.path).toBeUndefined();
    expect(result.warnings[0]).toMatch(/must be a path/i);
  });

  test('a file that is not really an image is dropped', async () => {
    const files = new Map<string, string | Blob>([['thumbnail.png', 'not an image']]);
    const result = await checkThemeThumbnail('thumbnail.png', files);
    expect(result.path).toBeUndefined();
    expect(result.warnings[0]).toMatch(/isn't a valid image/i);
  });

  test('other dimensions are kept with a note that they are cropped', async () => {
    const files = new Map<string, string | Blob>([['thumbnail.png', blob(png(800, 800))]]);
    const result = await checkThemeThumbnail('thumbnail.png', files);
    expect(result.path).toBe('thumbnail.png');
    expect(result.warnings[0]).toMatch(/800 x 800.*1200 x 900/);
  });
});

describe('checkThemeThumbnail memory', () => {
  test('a file that is too big is turned down from its size, without reading it', async () => {
    const readBytes = vi.fn(async () => new ArrayBuffer(0));
    const huge = { size: THUMBNAIL_MAX_BYTES + 1, arrayBuffer: readBytes } as unknown as Blob;
    const result = await checkThemeThumbnail('thumbnail.png', new Map([['thumbnail.png', huge]]));
    expect(result.path).toBeUndefined();
    expect(readBytes).not.toHaveBeenCalled();
  });
});
