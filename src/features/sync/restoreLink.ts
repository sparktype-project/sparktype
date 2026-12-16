/**
 * The restore link the deletion email carries.
 *
 * The service builds it as a plain path on the editor's origin (`/restore?token=...`), but the
 * editor routes in the URL hash. This moves that link into the hash before the router mounts, so
 * the token reaches `RestoreAccountPage` instead of being left in a query no route reads.
 *
 * A mail client or redirect can append a fragment of its own (`#`, `#/`, `#/account`); any hash
 * that is not already the restore route is replaced, because the token is what matters. A link
 * with no token still lands on the restore page, which then says the link is incomplete rather
 * than dropping the person on the home page.
 */

export interface RestoreLinkLocation {
  origin: string;
  pathname: string;
  search: string;
  hash: string;
}

const RESTORE_PATH = '/restore';

/** Whether a hash route is already the restore page, with or without its own query. */
function isRestoreHash(hash: string): boolean {
  return hash === `#${RESTORE_PATH}` || hash.startsWith(`#${RESTORE_PATH}?`);
}

/** The hash-route URL a before-hash restore link should become, or null when it is not one. */
export function restoreHashUrl(location: RestoreLinkLocation): string | null {
  if (location.pathname.replace(/\/+$/, '') !== RESTORE_PATH) return null;
  if (isRestoreHash(location.hash)) return null;

  const token = new URLSearchParams(location.search).get('token');
  return token
    ? `${location.origin}/#${RESTORE_PATH}?token=${encodeURIComponent(token)}`
    : `${location.origin}/#${RESTORE_PATH}`;
}
