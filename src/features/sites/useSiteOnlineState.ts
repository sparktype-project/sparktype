/**
 * What the editor needs to know about a site's online state: used by the publish flows and the
 * toast after publishing. A local site is never online. A cloud site is online when the
 * service says so; the row model (sites page) adds the short "going online" window.
 */
import { useAccountStore } from '@/core/services/sync/accountStore';
import { useSiteRows } from './useSiteRows';

export interface SiteOnlineState {
  kind: 'local' | 'cloud' | 'unknown';
  online: boolean;
  suspended: boolean;
  siteUrl: string | null;
  goingOnline: boolean;
}

export const GOING_ONLINE_WINDOW_MS = 90_000;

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

/** The online state for one local site id, from its row and the account store's remote sites. */
export function useSiteOnlineState(siteId: string): SiteOnlineState {
  const { rows } = useSiteRows();
  const remoteSites = useAccountStore((state) => state.remoteSites);
  const billing = useAccountStore((state) => state.billing);

  const row = rows.find((entry) => entry.localSiteId === siteId);
  if (!row) return { kind: 'unknown', online: false, suspended: false, siteUrl: null, goingOnline: false };
  if (row.kind !== 'cloud' || !row.remoteSiteId) return deriveSiteOnlineState(undefined, false, Date.now());

  const remote = remoteSites?.find((entry) => entry.id === row.remoteSiteId);
  const suspended = billing?.state === 'suspended' || row.status?.label === 'Suspended';
  return deriveSiteOnlineState(remote, suspended, Date.now());
}
