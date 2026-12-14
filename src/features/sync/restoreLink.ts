/**
 * The restore link the deletion email carries.
 *
 * The service builds it as a plain path on the editor's origin (`/restore?token=...`), but the
 * editor routes in the URL hash. This moves that link into the hash before the router mounts, so
 * the token reaches `RestoreAccountPage` instead of being left in a query no route reads.
 */

export interface RestoreLinkLocation {
  origin: string;
  pathname: string;
  search: string;
  hash: string;
}

const RESTORE_PATH = '/restore';

/** The hash-route URL for a before-hash restore link, or null when this is not one. */
export function restoreHashUrl(location: RestoreLinkLocation): string | null {
  // A hash route is already where the router looks; nothing to move.
  if (location.hash) return null;
  if (location.pathname.replace(/\/+$/, '') !== RESTORE_PATH) return null;

  const token = new URLSearchParams(location.search).get('token');
  if (!token) return null;

  return `${location.origin}/#${RESTORE_PATH}?token=${encodeURIComponent(token)}`;
}
