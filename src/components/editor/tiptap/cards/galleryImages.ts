import { renderContainerDirective } from './directives';
import { GALLERY_MAX_IMAGES } from './constants';
import {
  DEFAULT_FIGURE_WIDTH,
  normalizeFigureWidth,
  type FigureWidth,
} from '@/core/services/renderer/figureContract';
import { parseImageRef } from '../helpers';
import type { ImageRef } from '@/core/types';

/**
 * Pure gallery data helpers, shared by the gallery node's markdown
 * parse/serialize and its node view. Kept out of `Gallery.tsx` so the component
 * file only exports components and the node extension.
 */

export interface GalleryImage {
  /** Display URL used by the editor (a blob preview while an upload runs). */
  src: string;
  alt: string;
  /** Per-image caption, stored as the markdown image title. */
  caption: string | null;
  imageRef: ImageRef | null;
  width?: number;
  height?: number;
}

export interface GalleryAttrs {
  images: GalleryImage[];
  caption: string | null;
  fence: number;
  width?: FigureWidth;
}

function normalizeWhitespace(value: string): string {
  return value.replace(/\s+/g, ' ').trim();
}

/**
 * Keep only real, persistable images, in order, and never more than the limit.
 * A blob preview without an `imageRef` has not finished uploading; the editor
 * keeps it so a preview shows immediately, while serialization drops it so a
 * browser-only URL is never written to markdown.
 */
export function normalizeGalleryImages(value: unknown, keepPreviews = true): GalleryImage[] {
  if (!Array.isArray(value)) {
    return [];
  }

  const images: GalleryImage[] = [];

  for (const entry of value) {
    if (!entry || typeof entry !== 'object') {
      continue;
    }

    const candidate = entry as Partial<GalleryImage>;
    const src = typeof candidate.src === 'string' ? candidate.src : '';
    const imageRef = (candidate.imageRef as ImageRef | null | undefined) ?? null;

    if (src === '' || (!keepPreviews && src.startsWith('blob:') && !imageRef)) {
      continue;
    }

    images.push({
      src,
      alt: typeof candidate.alt === 'string' ? candidate.alt : '',
      caption:
        typeof candidate.caption === 'string' && candidate.caption !== '' ? candidate.caption : null,
      imageRef,
      ...(typeof candidate.width === 'number' ? { width: candidate.width } : {}),
      ...(typeof candidate.height === 'number' ? { height: candidate.height } : {}),
    });

    if (images.length >= GALLERY_MAX_IMAGES) {
      break;
    }
  }

  return images;
}

export interface GalleryAppendResult {
  /** The images that fit, in order. */
  images: GalleryImage[];
  /** The incoming images that were accepted, in order. */
  accepted: GalleryImage[];
  /** How many incoming images were dropped because the gallery is full. */
  dropped: number;
}

/** Append images to a gallery, dropping anything past the limit. */
export function appendGalleryImages(
  current: GalleryImage[],
  incoming: GalleryImage[],
): GalleryAppendResult {
  const existing = normalizeGalleryImages(current);
  const room = Math.max(0, GALLERY_MAX_IMAGES - existing.length);
  const candidates = normalizeGalleryImages(incoming);
  const accepted = candidates.slice(0, room);

  return {
    images: [...existing, ...accepted],
    accepted,
    dropped: candidates.length - accepted.length,
  };
}

export interface GalleryInsertPlan {
  /** How many incoming images fit and will be previewed and uploaded. */
  acceptedCount: number;
  /** How many incoming images must be dropped. */
  dropped: number;
}

/** Decide how many incoming images fit, given how many the gallery already holds. */
export function planGalleryInsert(currentCount: number, incomingCount: number): GalleryInsertPlan {
  const current = Number.isFinite(currentCount) ? Math.max(0, Math.floor(currentCount)) : 0;
  const incoming = Number.isFinite(incomingCount) ? Math.max(0, Math.floor(incomingCount)) : 0;
  const room = Math.max(0, GALLERY_MAX_IMAGES - current);
  const acceptedCount = Math.min(room, incoming);

  return { acceptedCount, dropped: incoming - acceptedCount };
}

/** Move one image to another position, leaving the input untouched on invalid moves. */
export function moveGalleryImage(
  images: GalleryImage[],
  from: number,
  to: number,
): GalleryImage[] {
  if (
    from === to ||
    !Number.isInteger(from) ||
    !Number.isInteger(to) ||
    from < 0 ||
    to < 0 ||
    from >= images.length ||
    to >= images.length
  ) {
    return images;
  }

  const next = [...images];
  const [moved] = next.splice(from, 1);
  next.splice(to, 0, moved);

  return next;
}

/** Message shown inside the card when an insert is capped. */
export function galleryOverflowMessage(dropped: number): string {
  if (dropped === 1) {
    return `A gallery holds up to ${GALLERY_MAX_IMAGES} images. 1 image was not added.`;
  }

  return `A gallery holds up to ${GALLERY_MAX_IMAGES} images. ${dropped} images were not added.`;
}

interface JsonNode {
  type?: string;
  text?: string;
  attrs?: Record<string, unknown>;
  content?: JsonNode[];
}

/** Leaf nodes (text and images) in document order. */
function contentLeaves(nodes: JsonNode[]): JsonNode[] {
  const leaves: JsonNode[] = [];

  for (const node of nodes) {
    if (node.type === 'text' || node.type === 'image') {
      leaves.push(node);
      continue;
    }

    if (Array.isArray(node.content)) {
      leaves.push(...contentLeaves(node.content));
    }
  }

  return leaves;
}

/** Read the gallery's images out of parsed directive children. */
export function imagesFromContent(content: JsonNode[]): GalleryImage[] {
  return normalizeGalleryImages(
    contentLeaves(content)
      .filter((node) => node.type === 'image')
      .map((node) => {
        const attrs = node.attrs ?? {};
        const src = typeof attrs.src === 'string' ? attrs.src : '';
        const alt = typeof attrs.alt === 'string' ? attrs.alt : '';

        return {
          src,
          alt,
          caption: typeof attrs.title === 'string' && attrs.title !== '' ? attrs.title : null,
          imageRef: (attrs.imageRef as ImageRef | null) ?? parseImageRef(src, alt),
        };
      }),
  );
}

/** A trailing line after the last image is the gallery caption. */
export function captionFromContent(content: JsonNode[]): string | null {
  const leaves = contentLeaves(content);
  const lastImage = leaves.map((node) => node.type).lastIndexOf('image');

  if (lastImage === -1) {
    return null;
  }

  const caption = normalizeWhitespace(
    leaves
      .slice(lastImage + 1)
      .filter((node) => node.type === 'text')
      .map((node) => node.text ?? '')
      .join(' '),
  );

  return caption === '' ? null : caption;
}

function escapeAltText(value: string): string {
  return value.replace(/([\\[\]])/g, '\\$1');
}

function escapeTitle(value: string): string {
  return value.replace(/([\\"])/g, '\\$1');
}

function serializeImageUrl(value: string): string {
  if (/[\s()]/.test(value)) {
    return `<${value.replace(/</g, '%3C').replace(/>/g, '%3E')}>`;
  }

  return value;
}

function serializeGalleryImage(image: GalleryImage): string {
  const src = image.imageRef?.src || image.src;
  const alt = escapeAltText(image.alt);
  const caption = image.caption ? escapeTitle(normalizeWhitespace(image.caption)) : '';

  return caption
    ? `![${alt}](${serializeImageUrl(src)} "${caption}")`
    : `![${alt}](${serializeImageUrl(src)})`;
}

/** Serialize gallery attrs to its directive, or an empty string when it holds no images. */
export function serializeGallery(attrs: Partial<GalleryAttrs>): string {
  const images = normalizeGalleryImages(attrs.images, false);

  if (images.length === 0) {
    return '';
  }

  const lines = images.map(serializeGalleryImage);
  const caption = typeof attrs.caption === 'string' ? normalizeWhitespace(attrs.caption) : '';

  if (caption !== '') {
    lines.push(caption);
  }

  const fence = typeof attrs.fence === 'number' ? attrs.fence : 3;
  const width = normalizeFigureWidth(attrs.width);

  return renderContainerDirective(
    'gallery',
    { width: width === DEFAULT_FIGURE_WIDTH ? undefined : width },
    lines.join('\n'),
    fence,
  );
}
