import { getRedirectFromValues, normalizeRedirectPath } from '@/core/services/seo/redirects';

export interface AddressMove {
  /** The page's path after the move. */
  path: string;
  oldAddress: string;
  newAddress: string;
}

export interface RedirectUpdate {
  path: string;
  /** The page's new `redirect_from`, or undefined when it ends up empty (remove the key). */
  redirect_from: string[] | undefined;
}

/**
 * Works out the `redirect_from` each moved page should have so its old address keeps working.
 * The old address is added (unless it is the site root, which cannot be redirected, or it is
 * already listed), and any entry equal to the page's new address is dropped so a page moved back
 * never redirects to itself. Only pages whose list changes are returned.
 */
export function recordOldAddresses(args: {
  moves: AddressMove[];
  frontmatterByPath: Record<string, Record<string, unknown>>;
}): RedirectUpdate[] {
  const updates: RedirectUpdate[] = [];

  for (const { path, oldAddress, newAddress } of args.moves) {
    const frontmatter = args.frontmatterByPath[path];
    if (!frontmatter) continue;

    const existing = getRedirectFromValues(frontmatter);
    const newNormal = normalizeRedirectPath(newAddress);
    const kept = existing.filter((value) => normalizeRedirectPath(value) !== newNormal || newNormal === null);

    const oldNormal = oldAddress === newAddress ? null : normalizeRedirectPath(oldAddress);
    const next = [...kept];
    if (oldNormal && !next.some((value) => normalizeRedirectPath(value) === oldNormal)) next.push(oldNormal);

    const unchanged = next.length === existing.length && next.every((value, i) => value === existing[i]);
    if (unchanged) continue;
    updates.push({ path, redirect_from: next.length > 0 ? next : undefined });
  }
  return updates;
}
