import type { MarkdownToken, MarkdownTokenizer } from '@tiptap/core';
import {
  DEFAULT_FIGURE_WIDTH,
  FIGURE_WIDTHS,
  normalizeFigureWidth,
  sanitizeFigureHref,
  type FigureWidth,
} from '@/core/services/renderer/figureContract';
import {
  createContainerDirective,
  parseDirectiveAttrs,
  renderContainerDirective,
  type DirectiveAttrs,
} from './directives';

/**
 * The `:::figure` wrapper shared by the image, video and embed cards.
 *
 * A media card is stored as a plain line (`![alt](src)` or `<video …>`) until it
 * needs a width, a caption or a link. Then the line is wrapped:
 *
 * ```text
 * :::figure{width="wide" href="https://example.com"}
 * ![alt](src "title")
 * A plain-text caption
 * :::
 * ```
 *
 * Defaults are omitted from the attribute block, so a regular image with no
 * caption or link keeps the plain form and existing content re-saves byte for
 * byte. Captions are plain text in v1. The width tokens, accepted link schemes
 * and emitted classes live in `figureContract.ts`, which the renderer also uses.
 */

export const FIGURE_DIRECTIVE = 'figure';

export { DEFAULT_FIGURE_WIDTH, FIGURE_WIDTHS, normalizeFigureWidth, sanitizeFigureHref };
export type { FigureWidth };

export const FIGURE_WIDTH_OPTIONS: ReadonlyArray<{ value: FigureWidth; label: string }> = [
  { value: 'regular', label: 'Regular' },
  { value: 'wide', label: 'Wide' },
  { value: 'full', label: 'Full' },
];

/** Attribute shape a figure-carrying media node stores on itself. */
export interface FigureAttrs {
  width?: unknown;
  caption?: unknown;
  href?: unknown;
  fence?: unknown;
}

export function normalizeFigureFence(value: unknown): number {
  const fence = Number(value);

  return Number.isInteger(fence) && fence >= 3 ? fence : 3;
}

/** True when the media needs the `:::figure` wrapper rather than its plain form. */
export function isFigureWrapped(attrs: FigureAttrs): boolean {
  const caption = typeof attrs.caption === 'string' ? attrs.caption.trim() : '';

  return (
    normalizeFigureWidth(attrs.width) !== DEFAULT_FIGURE_WIDTH ||
    caption !== '' ||
    sanitizeFigureHref(attrs.href) !== null
  );
}

/** The attribute block for the wrapper, with defaults left out. */
export function figureDirectiveAttrs(attrs: FigureAttrs): DirectiveAttrs {
  const width = normalizeFigureWidth(attrs.width);

  return {
    width: width === DEFAULT_FIGURE_WIDTH ? undefined : width,
    href: sanitizeFigureHref(attrs.href) ?? undefined,
  };
}

/**
 * Serialize a media line, wrapping it in `:::figure` only when it needs one.
 * `bodyMarkdown` is the plain media line, for example `![alt](src)`.
 */
export function serializeFigure(attrs: FigureAttrs, bodyMarkdown: string): string {
  if (!isFigureWrapped(attrs)) {
    return bodyMarkdown;
  }

  const caption = typeof attrs.caption === 'string' ? attrs.caption.trim() : '';
  const body = caption ? `${bodyMarkdown}\n${caption}` : bodyMarkdown;

  return renderContainerDirective(
    FIGURE_DIRECTIVE,
    figureDirectiveAttrs(attrs),
    body,
    normalizeFigureFence(attrs.fence),
  );
}

export interface FigureTokenBody {
  /** Decoded directive attributes. */
  attrs: Record<string, string>;
  /** Raw directive body, media line first. */
  body: string;
  /** The first non-empty body line: the media markup. */
  mediaLine: string;
  /** Everything after the media line, trimmed; `null` when empty. */
  caption: string | null;
  fence: number;
}

/** Read the pieces of a `:::figure` token. */
export function readFigureToken(token: MarkdownToken): FigureTokenBody | null {
  if (typeof token.body !== 'string') {
    return null;
  }

  const lines = token.body.split('\n');
  const mediaLine = (lines[0] ?? '').trim();
  const caption = lines.slice(1).join('\n').trim();

  return {
    attrs: parseDirectiveAttrs(String(token.attrs ?? '')),
    body: token.body,
    mediaLine,
    caption: caption === '' ? null : caption,
    fence: normalizeFigureFence(token.fence),
  };
}

/** True when a token is a `:::figure` block (our tokenizers set `body`). */
export function isFigureToken(token: MarkdownToken): boolean {
  return typeof token.body === 'string' && typeof token.attrs === 'string';
}

const figureDirective = createContainerDirective(FIGURE_DIRECTIVE);

/**
 * Build a marked tokenizer that recognises `:::figure` blocks whose first line
 * is markup `accepts` claims. Each media card registers one under a unique
 * tokenizer name but emits the card's own token type, so several media types
 * can share the `figure` directive without fighting over it.
 */
export function createFigureTokenizer(
  name: string,
  tokenType: string,
  accepts: (mediaLine: string) => boolean,
): MarkdownTokenizer {
  const container = figureDirective.markdownTokenizer;
  const containerStart = container.start;

  return {
    ...container,
    name,
    start: (source: string) => (typeof containerStart === 'function' ? containerStart(source) : -1),
    tokenize: (source, tokens, lexer) => {
      const token = container.tokenize?.(source, tokens, lexer);

      if (!token || typeof token.body !== 'string') {
        return undefined;
      }

      const mediaLine = (token.body.split('\n')[0] ?? '').trim();

      if (!accepts(mediaLine)) {
        return undefined;
      }

      return { ...token, type: tokenType, figure: true };
    },
  };
}

/** True when a markdown line starts with an image: `![alt](src)`. */
export function isImageMediaLine(line: string): boolean {
  return /^!\[[^\]]*\]\(/.test(line.trim());
}

/** True when a markdown line starts with a video element. */
export function isVideoMediaLine(line: string): boolean {
  return /^<video\b/i.test(line.trim());
}

/** True when a markdown line starts with an embed iframe. */
export function isEmbedMediaLine(line: string): boolean {
  return /^<iframe\b/i.test(line.trim());
}
