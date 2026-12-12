/**
 * What the editor needs to know about a site's online state: used by the publish flows and the
 * toast after publishing. A local site is never online. A cloud site is online when the
 * service says so; the row model (sites page) is the one source of truth for the status,
 * including the short "going online" window.
 */
import { useSiteRows } from './useSiteRows';
import { GOING_ONLINE_WINDOW_MS } from './siteRows';

export interface SiteOnlineState {
  kind: 'local' | 'cloud' | 'unknown';
  online: boolean;
  suspended: boolean;
  siteUrl: string | null;
  goingOnline: boolean;
}

export { GOING_ONLINE_WINDOW_MS };

export function deriveSiteOnlineState(
  remote: { online?: boolean; onlineAt?: string | null; url?: string } | undefined,
  suspended: boolean,
  now: number,
): SiteOnlineState {
  if (!remote) return { kind: 'local', online: false, suspended: false, siteUrl: null, goingOnline: false };
  const online = remote.online === true && !suspended;
  const onlineAt = remote.onlineAt ? Date.parse(remote.onlineAt) : Number.NaN;
  const goingOnline = online && Number.isFinite(onlineAt) && now - onlineAt < GOING_ONLINE_WINDOW_MS;
  return { kind: 'cloud', online, suspended, siteUrl: remote.url ?? null, goingOnline };
}

/** The online state for one local site id, from its row in the sites model. */
export function useSiteOnlineState(siteId: string): SiteOnlineState {
  const { rows } = useSiteRows();
  const row = rows.find((entry) => entry.localSiteId === siteId);
  if (!row) return { kind: 'unknown', online: false, suspended: false, siteUrl: null, goingOnline: false };
  if (row.kind !== 'cloud') return deriveSiteOnlineState(undefined, false, Date.now());

  const suspended = row.status?.label === 'Suspended';
  return {
    kind: 'cloud',
    online: row.online === true && !suspended,
    suspended,
    siteUrl: row.siteUrl ?? null,
    goingOnline: row.status?.label === 'Going online',
  };
}
