/**
 * Card constants shared by the registry, the menus and the card nodes.
 *
 * Only what more than one module needs lives here. Card-specific values are
 * added by the task that builds the card.
 */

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
