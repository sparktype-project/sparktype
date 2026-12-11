// src/core/services/themeThumbnail.ts

import { validateFilePath } from '@/core/services/themeValidation.service';

/** A theme's preview image: 4:3, at most 500 KB, PNG, JPG or WebP. See docs/theme-thumbnails.md. */
export const THUMBNAIL_WIDTH = 1200;
export const THUMBNAIL_HEIGHT = 900;
export const THUMBNAIL_MAX_BYTES = 500 * 1024;
export const THUMBNAIL_EXTENSIONS = ['.png', '.jpg', '.jpeg', '.webp'] as const;

export interface ImageDimensions {
  width: number;
  height: number;
}

export interface ThumbnailCheck {
  /** The thumbnail's path when it can be used; absent when it was dropped. */
  path?: string;
  /** What to tell the person importing the theme. Never an error: a thumbnail never blocks import. */
  warnings: string[];
}

const ascii = (bytes: Uint8Array, start: number, length: number) =>
  String.fromCharCode(...bytes.subarray(start, start + length));

/** Reads the pixel size from the header of a PNG, JPEG or WebP, or null if it is none of them. */
export function readImageDimensions(bytes: Uint8Array): ImageDimensions | null {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

  // PNG: 8 byte signature, then the IHDR chunk with width and height.
  if (bytes.length >= 24 && bytes[0] === 0x89 && ascii(bytes, 1, 3) === 'PNG') {
    return { width: view.getUint32(16), height: view.getUint32(20) };
  }

  // JPEG: walk the segments until a start-of-frame marker.
  if (bytes.length >= 4 && bytes[0] === 0xff && bytes[1] === 0xd8) {
    let offset = 2;
    while (offset + 9 < bytes.length) {
      if (bytes[offset] !== 0xff) return null;
      const marker = bytes[offset + 1];
      const isFrame = marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc;
      if (isFrame) return { height: view.getUint16(offset + 5), width: view.getUint16(offset + 7) };
      offset += 2 + view.getUint16(offset + 2);
    }
    return null;
  }

  // WebP: RIFF container with an extended, lossless or lossy chunk.
  if (bytes.length >= 30 && ascii(bytes, 0, 4) === 'RIFF' && ascii(bytes, 8, 4) === 'WEBP') {
    const chunk = ascii(bytes, 12, 4);
    if (chunk === 'VP8X') {
      const width = 1 + (bytes[24] | (bytes[25] << 8) | (bytes[26] << 16));
      const height = 1 + (bytes[27] | (bytes[28] << 8) | (bytes[29] << 16));
      return { width, height };
    }
    if (chunk === 'VP8L' && bytes[20] === 0x2f) {
      const bits = view.getUint32(21, true);
      return { width: 1 + (bits & 0x3fff), height: 1 + ((bits >> 14) & 0x3fff) };
    }
    if (chunk === 'VP8 ' && bytes[23] === 0x9d && bytes[24] === 0x01 && bytes[25] === 0x2a) {
      return { width: view.getUint16(26, true) & 0x3fff, height: view.getUint16(28, true) & 0x3fff };
    }
  }

  return null;
}

/** True for a path with a thumbnail extension (PNG, JPG or WebP), whatever its case. */
export function hasThumbnailExtension(path: string): boolean {
  const extension = path.slice(path.lastIndexOf('.')).toLowerCase();
  return (THUMBNAIL_EXTENSIONS as readonly string[]).includes(extension);
}

async function bytesOf(content: string | Blob): Promise<Uint8Array> {
  if (typeof content === 'string') return new TextEncoder().encode(content);
  return new Uint8Array(await content.arrayBuffer());
}

/**
 * Checks the `thumbnail` field of a theme package. A thumbnail that cannot be used is dropped with
 * a warning; one with the wrong proportions is kept and shown cropped.
 */
export async function checkThemeThumbnail(
  thumbnail: unknown,
  files: Map<string, string | Blob>,
): Promise<ThumbnailCheck> {
  if (thumbnail === undefined || thumbnail === null) return { warnings: [] };

  if (typeof thumbnail !== 'string' || thumbnail.trim() === '') {
    return { warnings: ['theme.json: "thumbnail" must be a path to an image in the theme.'] };
  }

  const path = thumbnail;
  const drop = (reason: string): ThumbnailCheck => ({ warnings: [`Thumbnail "${path}" was not used: ${reason}`] });

  if (!validateFilePath(path).valid) return drop('the path is not allowed.');

  if (!hasThumbnailExtension(path)) return drop('it must be a PNG, JPG or WebP.');

  const content = files.get(path);
  if (content === undefined) return drop('the file is not in the theme.');

  // The size is known before the file is read, so a big file is never loaded into memory.
  const size = typeof content === 'string' ? content.length : content.size;
  if (size > THUMBNAIL_MAX_BYTES) return drop('it is larger than 500 KB.');

  const bytes = await bytesOf(content);

  const dimensions = readImageDimensions(bytes);
  if (!dimensions) return drop("it isn't a valid image.");

  if (dimensions.width !== THUMBNAIL_WIDTH || dimensions.height !== THUMBNAIL_HEIGHT) {
    return {
      path,
      warnings: [
        `Thumbnail "${path}" is ${dimensions.width} x ${dimensions.height}. ` +
          `Use ${THUMBNAIL_WIDTH} x ${THUMBNAIL_HEIGHT}, or it is shown cropped.`,
      ],
    };
  }

  return { path, warnings: [] };
}
