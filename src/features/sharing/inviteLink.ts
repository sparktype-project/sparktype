/**
 * The invitation link the email carries.
 *
 * The service builds it as a plain path on the editor's origin (`/invite/<id>`), but the editor
 * routes in the URL hash. This moves that link into the hash before the router mounts, the same
 * way the restore link is handled, so the invitation reaches its page instead of the 404 route.
 * Anything after the id (a trailing slash, a query a mail client added, a fragment of its own) is
 * dropped: the id is the whole link.
 */
export interface InviteLinkLocation {
  origin: string;
  pathname: string;
  search: string;
  hash: string;
}

const INVITE_PREFIX = '/invite/';
const INVITE_HASH = '#/invite/';

/** The hash-route URL a before-hash invitation link should become, or null when it is not one. */
export function inviteHashUrl(location: InviteLinkLocation): string | null {
  const path = location.pathname.replace(/\/+$/, '');
  if (!path.startsWith(INVITE_PREFIX)) return null;

  const id = path.slice(INVITE_PREFIX.length);
  if (!id || id.includes('/')) return null;

  // Already on the invitation route: leave the address (and its own route) alone.
  if (location.hash === `${INVITE_HASH}${id}` || location.hash.startsWith(INVITE_HASH)) {
    return null;
  }

  return `${location.origin}/${INVITE_HASH}${id}`;
}
