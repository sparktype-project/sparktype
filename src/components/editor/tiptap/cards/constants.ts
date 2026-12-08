/**
 * Card constants shared by the registry, the menus and the card nodes.
 *
 * Only what more than one module needs lives here. Card-specific values are
 * added by the task that builds the card.
 */

import { BUILT_IN_PALETTE, isPaletteName } from '@/core/services/palette.service';

export const CARD_GROUP_LABELS = {
  text: 'Text',
  media: 'Media',
  cards: 'Cards',
  layout: 'Layout',
  embeds: 'Embeds',
} as const;

export type CardGroup = keyof typeof CARD_GROUP_LABELS;

/** Most images one gallery card can hold. */
export const GALLERY_MAX_IMAGES = 9;

/** Most images a gallery puts on a single row. */
export const GALLERY_MAX_PER_ROW = 3;

/** The order groups appear in the slash menu and the "+" menu. */
export const CARD_GROUP_ORDER: readonly CardGroup[] = [
  'text',
  'media',
  'cards',
  'layout',
  'embeds',
];

/**
 * The built-in palette's names, in order. The values live in
 * `BUILT_IN_PALETTE`, so this list cannot drift from the actual fallback.
 * Named tokens only: the value is stored in markdown and mapped to a
 * `sparktype-color--<colour>` class, never to a hex code, so themes and the
 * site palette own the actual colours.
 */
export const CALLOUT_COLORS: readonly string[] = BUILT_IN_PALETTE.map(
  (color) => color.name,
);

export type CalloutColor = (typeof CALLOUT_COLORS)[number];

export const DEFAULT_CALLOUT_COLOR: CalloutColor = 'green';
export const DEFAULT_CALLOUT_EMOJI = '💡';
/** Stored form of "no emoji". The attribute default is {@link DEFAULT_CALLOUT_EMOJI}. */
export const NO_CALLOUT_EMOJI = 'none';
/** CTA background defaults to grey, matching Koenig. */
export const DEFAULT_CTA_COLOR: CalloutColor = 'grey';

/**
 * Map an arbitrary stored colour to a palette slug, falling back to the card's
 * default. Any slug is accepted: the theme and site palette decide which names
 * have a rule, and an unknown name renders with the card's default styling.
 */
export function resolveCalloutColor(value: unknown, fallback: CalloutColor): string {
  return isPaletteName(value) ? value : fallback;
}
