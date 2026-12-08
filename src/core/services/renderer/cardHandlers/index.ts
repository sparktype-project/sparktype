import type { CardHandler } from '../cardDirectives';
import { figureHandler } from './figure';
import { calloutHandler } from './callout';
import { ctaHandler } from './cta';
import { galleryHandler } from './gallery';
import { columnHandler, columnsHandler } from './columns';

/**
 * Every card render handler, keyed by directive name.
 *
 * Card tasks add one import and one entry here; `cardDirectives.ts` seeds its
 * handler registry from this record, so a handler is registered for every
 * pipeline entry point (build, viewer) with no side-effect imports and no
 * import cycle.
 */
export const CARD_RENDER_HANDLERS: Record<string, CardHandler> = {
  figure: figureHandler,
  gallery: galleryHandler,
  callout: calloutHandler,
  cta: ctaHandler,
  columns: columnsHandler,
  column: columnHandler,
};
