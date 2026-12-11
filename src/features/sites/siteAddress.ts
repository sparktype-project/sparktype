/**
 * The Sparktype Cloud address rule and the price shown beside it.
 *
 * The address is derived from the site name until the person edits it, so the rule lives in one
 * pure function shared by the create dialog and (later) the move-to-cloud dialog.
 */

/** The cloud domain appended to every address. Override with `VITE_SPARKTYPE_CLOUD_DOMAIN`. */
export const CLOUD_DOMAIN = import.meta.env.VITE_SPARKTYPE_CLOUD_DOMAIN ?? 'sparktype.site';

// PLACEHOLDER: the price is not decided.
export const CLOUD_PRICE_LABEL = '$8 a month';

/** The longest address the service accepts. */
export const SLUG_MAX_LENGTH = 40;

/**
 * Turn a site name into an address: lowercase, accents folded to ASCII, spaces and punctuation
 * collapsed to single hyphens, no leading or trailing hyphens, at most 40 characters.
 */
export function slugFromName(name: string): string {
  return name
    .normalize('NFKD')
    .toLowerCase()
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, SLUG_MAX_LENGTH)
    .replace(/-+$/g, '');
}
