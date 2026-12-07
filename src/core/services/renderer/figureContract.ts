/**
 * Storage contract for the `:::figure` card wrapper, shared by the editor card
 * and the renderer handler.
 *
 * This module is a dependency leaf on purpose: the editor (components) and the
 * render pipeline (core) must agree on the width tokens, the accepted link
 * schemes and the emitted class names, and neither may import the other.
 *
 * The wrapper shape is:
 *
 * ```text
 * :::figure{width="wide" href="https://example.com"}
 * ![alt](src)
 * A plain-text caption
 * :::
 * ```
 *
 * Defaults are omitted from the attribute block, so a regular image with no
 * caption or link stays a plain `![alt](src)` line.
 */

export const FIGURE_CLASS = 'sparktype-figure';

export const FIGURE_WIDTHS = ['regular', 'wide', 'full'] as const;

export type FigureWidth = (typeof FIGURE_WIDTHS)[number];

export const DEFAULT_FIGURE_WIDTH: FigureWidth = 'regular';

export function isFigureWidth(value: unknown): value is FigureWidth {
  return typeof value === 'string' && (FIGURE_WIDTHS as readonly string[]).includes(value);
}

export function normalizeFigureWidth(value: unknown): FigureWidth {
  return isFigureWidth(value) ? value : DEFAULT_FIGURE_WIDTH;
}

/** The classes emitted on the rendered `<figure>`, `regular` adds no modifier. */
export function figureClassNames(width: unknown): string[] {
  const normalized = normalizeFigureWidth(width);

  return normalized === DEFAULT_FIGURE_WIDTH
    ? [FIGURE_CLASS]
    : [FIGURE_CLASS, `${FIGURE_CLASS}--${normalized}`];
}

const ALLOWED_HREF_PROTOCOLS = new Set(['http:', 'https:', 'mailto:']);

const SCHEME_PATTERN = /^[a-z][a-z0-9+.-]*:/i;

/**
 * Validate a figure link. Returns the URL to store, or `null` when it must be
 * rejected. Absolute URLs must parse and use http, https or mailto; anything
 * without a scheme is treated as a site-relative path. `javascript:`,
 * `data:` and `vbscript:` never pass. The editor rejects these values and the
 * renderer strips them, so a hand-edited file cannot smuggle one through.
 */
export function sanitizeFigureHref(value: unknown): string | null {
  if (typeof value !== 'string') {
    return null;
  }

  const trimmed = value.trim();

  if (trimmed === '') {
    return null;
  }

  if (!SCHEME_PATTERN.test(trimmed)) {
    return trimmed;
  }

  try {
    const url = new URL(trimmed);

    return ALLOWED_HREF_PROTOCOLS.has(url.protocol) ? trimmed : null;
  } catch {
    return null;
  }
}
