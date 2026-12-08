import { isPaletteName } from '@/core/services/palette.service';
import {
  DEFAULT_FIGURE_WIDTH,
  normalizeFigureWidth,
  type FigureWidth,
} from './figureContract';

/**
 * Storage contract for the `:::columns` card, shared by the editor card and the
 * renderer handler.
 *
 * This module is a dependency leaf on purpose: it imports only the figure
 * contract and the palette service, never the editor or the render pipeline, so
 * both sides agree on the tokens, the clamping and the emitted class names.
 *
 * ```text
 * ::::columns{count="6" tablet="3" mobile="2" gap="lg" padding="md" margin="md" bg="blue" width="wide"}
 * :::column
 * First column
 * :::
 * ::::
 * ```
 *
 * Defaults are omitted from the attribute block: count 3, tablet 2 (clamped to
 * count), mobile 1, gap md, padding none, margin md, no background, regular
 * width.
 */

export const COLUMNS_MIN = 1;
export const COLUMNS_MAX = 12;

export const SPACING_TOKENS = ['none', 'sm', 'md', 'lg', 'xl'] as const;

export type SpacingToken = (typeof SPACING_TOKENS)[number];

export const COLUMNS_CLASS = 'sparktype-columns';
export const COLUMN_CLASS = 'sparktype-column';
export const COLUMNS_INNER_CLASS = 'sparktype-columns__inner';

const DEFAULT_COUNT = 3;
const DEFAULT_TABLET = 2;
const DEFAULT_MOBILE = 1;
const DEFAULT_GAP: SpacingToken = 'md';
const DEFAULT_PADDING: SpacingToken = 'none';
const DEFAULT_MARGIN: SpacingToken = 'md';

export interface ColumnsSettings {
  count: number;
  tablet: number;
  mobile: number;
  gap: SpacingToken;
  padding: SpacingToken;
  margin: SpacingToken;
  bg: string | null;
  width: FigureWidth;
}

function readInteger(value: unknown): number | null {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? Math.trunc(value) : null;
  }

  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value);

    return Number.isFinite(parsed) ? Math.trunc(parsed) : null;
  }

  return null;
}

function clampInteger(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function isSpacingToken(value: unknown): value is SpacingToken {
  return typeof value === 'string' && (SPACING_TOKENS as readonly string[]).includes(value);
}

/** The tablet default before an author sets one: two columns, never more than count. */
function defaultTablet(count: number): number {
  return clampInteger(DEFAULT_TABLET, COLUMNS_MIN, count);
}

/**
 * Read raw directive attributes into a complete settings object. Counts clamp
 * to 1 to 12, tablet and mobile clamp to count, unknown tokens fall back to the
 * defaults, and a background is kept only when it is a palette slug.
 */
export function normalizeColumns(raw: Record<string, unknown>): ColumnsSettings {
  const count = clampInteger(readInteger(raw.count) ?? DEFAULT_COUNT, COLUMNS_MIN, COLUMNS_MAX);
  const tablet = clampInteger(
    readInteger(raw.tablet) ?? defaultTablet(count),
    COLUMNS_MIN,
    count,
  );
  const mobile = clampInteger(readInteger(raw.mobile) ?? DEFAULT_MOBILE, COLUMNS_MIN, count);

  return {
    count,
    tablet,
    mobile,
    gap: isSpacingToken(raw.gap) ? raw.gap : DEFAULT_GAP,
    padding: isSpacingToken(raw.padding) ? raw.padding : DEFAULT_PADDING,
    margin: isSpacingToken(raw.margin) ? raw.margin : DEFAULT_MARGIN,
    bg: isPaletteName(raw.bg) ? raw.bg : null,
    width: normalizeFigureWidth(raw.width),
  };
}

/** The directive attribute block, with defaults (including computed defaults) left out. */
export function columnsAttrs(settings: ColumnsSettings): Record<string, string | undefined> {
  return {
    count: settings.count === DEFAULT_COUNT ? undefined : String(settings.count),
    tablet:
      settings.tablet === defaultTablet(settings.count) ? undefined : String(settings.tablet),
    mobile: settings.mobile === DEFAULT_MOBILE ? undefined : String(settings.mobile),
    gap: settings.gap === DEFAULT_GAP ? undefined : settings.gap,
    padding: settings.padding === DEFAULT_PADDING ? undefined : settings.padding,
    margin: settings.margin === DEFAULT_MARGIN ? undefined : settings.margin,
    bg: settings.bg ?? undefined,
    width: settings.width === DEFAULT_FIGURE_WIDTH ? undefined : settings.width,
  };
}

/**
 * The classes the renderer emits on the outer element. The three count classes
 * are always present so the theme CSS needs no default logic: mobile is the
 * base, tablet applies from 768px, wide from 1024px.
 */
export function columnsClassNames(settings: ColumnsSettings): string[] {
  const classes = [
    COLUMNS_CLASS,
    `${COLUMNS_CLASS}--cols-${settings.count}`,
    `${COLUMNS_CLASS}--tablet-${settings.tablet}`,
    `${COLUMNS_CLASS}--mobile-${settings.mobile}`,
    `${COLUMNS_CLASS}--gap-${settings.gap}`,
    `${COLUMNS_CLASS}--padding-${settings.padding}`,
    `${COLUMNS_CLASS}--margin-${settings.margin}`,
  ];

  if (settings.bg) {
    classes.push(`sparktype-color--${settings.bg}`);
  }

  if (settings.width !== DEFAULT_FIGURE_WIDTH) {
    classes.push(`${COLUMNS_CLASS}--${settings.width}`);
  }

  return classes;
}

/**
 * Fold every column past the twelfth into the twelfth, so a card can never
 * render more than `COLUMNS_MAX` columns. The input array is not mutated and is
 * returned as-is when nothing needs merging.
 */
export function mergeOverflowColumns<T>(
  columns: T[],
  merge: (into: T, extra: T) => T,
): T[] {
  if (columns.length <= COLUMNS_MAX) {
    return columns;
  }

  const kept = columns.slice(0, COLUMNS_MAX - 1);
  let last = columns[COLUMNS_MAX - 1];

  for (const extra of columns.slice(COLUMNS_MAX)) {
    last = merge(last, extra);
  }

  return [...kept, last];
}
