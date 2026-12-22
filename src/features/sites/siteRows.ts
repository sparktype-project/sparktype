/**
 * The model behind the sites page: one row per site, with its status, sync label, updated text
 * and available actions.
 *
 * Pure by design: no React, no stores, no I/O and no clock reads. The caller maps the app's
 * local site summaries, sync state, the `listSites` response and the account store into the
 * inputs below, and passes `now`, so every rule here is table-testable.
 */

import type { RemoteSite, SiteRole } from '@/core/services/sync/serviceClient';
import { isHttpUrl } from '@/core/services/sync/safeUrl';
import { isForeignOwner, type SyncStatus } from '@/core/services/sync/syncState';

/** What the page needs to know about a site stored in this browser. */
export interface LocalSiteSummary {
  /** The local site id (`manifest.siteId`). */
  id: string;
  /** The display name (`manifest.title`). */
  name: string;
  /** Last edit time when the app can supply one; not stored on the manifest today. */
  updatedAt?: string | number | Date;
  /** Total size on this device when it can be measured; no per-site size is stored today. */
  sizeBytes?: number;
  /** How many pages the site has, counting nested ones. */
  pageCount?: number;
}

/** The part of a site's sync state the row needs. */
export interface SiteSyncState {
  remoteSiteId: string;
  /** The account that linked the site, when the sync record stores one. */
  ownerId?: string;
  /** The signed-in account's role on the cloud site; a missing role means `owner`. */
  role?: SiteRole;
  status: SyncStatus;
  lastSyncedAt?: number;
  lastError?: string;
}

/** A site from `GET /v1/sites`, as the service client returns it. */
export type { RemoteSite };

export interface AccountSummary {
  status: 'unknown' | 'signed-out' | 'signed-in' | 'unreachable';
  billingBanner: null | { kind: 'past-due' | 'suspended' };
}

export interface BuildSiteRowsInput {
  localSites: LocalSiteSummary[];
  syncStates: Record<string, SiteSyncState>;
  /** `null` means not loaded, signed out, or the list could not be fetched. */
  remoteSites: RemoteSite[] | null;
  account: AccountSummary;
  /** The signed-in account's id; `null` while signed out or not yet known. */
  userId?: string | null;
  now: Date;
}

export interface SiteRowAddress {
  /** The address as shown, with no protocol. */
  label: string;
  href: string;
}

export type SiteRowStatusTone = 'live' | 'progress' | 'neutral' | 'error' | 'offline';

export interface SiteRowStatus {
  label: string;
  tone: SiteRowStatusTone;
  note?: string;
}

export interface SiteRowSync {
  label: string;
  tone: 'warning' | 'error';
}

export interface SiteRowActions {
  open: boolean;
  visit: boolean;
  settings: boolean;
  downloadLocalCopy: boolean;
  moveToCloud: boolean;
  export: boolean;
  delete: boolean;
  takeOnline: boolean;
  takeOffline: boolean;
}

export type SiteRowKind = 'local' | 'cloud' | 'cloud-remote-only';

export interface SiteRow {
  /** Stable across reloads: the local id for local rows, the remote id for cloud rows. */
  key: string;
  kind: SiteRowKind;
  localSiteId?: string;
  remoteSiteId?: string;
  name: string;
  /** The signed-in account's role on a cloud site; local rows have no role. */
  role?: SiteRole;
  /** The owner's display name for a shared (editor) site. */
  ownerName?: string;
  address?: SiteRowAddress;
  subline?: string;
  status?: SiteRowStatus;
  sync?: SiteRowSync;
  /** Whether the service reports the cloud site online. Absent for local rows and unknown sites. */
  online?: boolean;
  /** The site's public address, once the service gives one and it is safe to link. */
  siteUrl?: string;
  updatedText: string;
  actions: SiteRowActions;
}

/** How long a site that just went online is shown as "Going live". */
export const GOING_ONLINE_WINDOW_MS = 90_000;

export type SiteFilter = 'all' | 'cloud' | 'local';

export interface SiteRowFilter {
  filter: SiteFilter;
  query: string;
}

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
/** `example.com`, `www.example.com:8080`: a host the service sent without its protocol. */
const BARE_HOST = /^[a-z0-9][a-z0-9.-]*(?::\d+)?$/i;

function toTime(value: string | number | Date | null | undefined): number | null {
  if (value === null || value === undefined) return null;
  const time =
    value instanceof Date
      ? value.getTime()
      : typeof value === 'number'
        ? value
        : Date.parse(value);
  return Number.isFinite(time) ? time : null;
}

function ago(count: number, unit: string): string {
  return `${count} ${unit}${count === 1 ? '' : 's'} ago`;
}

/**
 * A plain-words age: "just now", "5 minutes ago", "yesterday", "last week". Invalid or missing
 * times give an empty string so callers do not render "Edited " with nothing after it.
 */
export function relativeTime(then: string | number | Date | null | undefined, now: Date): string {
  const time = toTime(then);
  if (time === null) return '';

  const diff = now.getTime() - time;
  if (diff < MINUTE) return 'just now';
  if (diff < HOUR) return ago(Math.floor(diff / MINUTE), 'minute');
  if (diff < DAY) return ago(Math.floor(diff / HOUR), 'hour');

  const days = Math.floor(diff / DAY);
  if (days === 1) return 'yesterday';
  if (days < 7) return ago(days, 'day');
  if (days < 14) return 'last week';
  if (days < 30) return ago(Math.floor(days / 7), 'week');
  if (days < 365) return ago(Math.floor(days / 30), 'month');
  return 'over a year ago';
}

function formatBytes(bytes: number): string {
  const trim = (value: string) => (value.endsWith('.0') ? value.slice(0, -2) : value);
  if (bytes >= 1024 * 1024) return `${trim((bytes / (1024 * 1024)).toFixed(1))} MB`;
  if (bytes >= 1024) return `${trim((bytes / 1024).toFixed(1))} KB`;
  return `${Math.round(bytes)} B`;
}

/**
 * The address a row links to, or nothing at all.
 *
 * The URL comes from the service, so only `http:` and `https:` addresses become a link: a
 * `javascript:` or `data:` URL has no place in an `href`, and a row without an address simply
 * has no link and no Visit action.
 */
function addressOf(remote: RemoteSite): SiteRowAddress | undefined {
  const raw = remote.url?.trim();
  const slug = remote.slug?.trim();
  // The slug is a single address label; anything else could point the link at another host.
  const slugAddress =
    slug && /^[a-z0-9][a-z0-9-]*$/i.test(slug) ? `https://${slug}.sparktype.site` : '';
  // A bare host is an address without its protocol; anything else is used as it came, so a
  // dangerous or relative value is rejected rather than turned into an https address.
  const candidate = raw ? (BARE_HOST.test(raw) ? `https://${raw}` : raw) : slugAddress;
  if (!candidate || !isHttpUrl(candidate)) return undefined;

  const parsed = new URL(candidate.trim());
  const label = `${parsed.host}${parsed.pathname}`.replace(/\/+$/, '');
  return label ? { label, href: candidate } : undefined;
}

function localActions(): SiteRowActions {
  return {
    open: true,
    visit: false,
    settings: false,
    downloadLocalCopy: false,
    moveToCloud: true,
    export: true,
    delete: true,
    takeOnline: false,
    takeOffline: false,
  };
}

function cloudActions(
  hasAddress: boolean,
  hasLocalCopy: boolean,
  status: SiteRowStatus | undefined,
  role: SiteRole,
): SiteRowActions {
  if (role === 'editor') {
    // An editor edits and publishes the site, but the owner keeps its address, online state and
    // the delete button. The address is hidden, so Visit has nothing to open either.
    return {
      open: true,
      visit: false,
      settings: hasLocalCopy,
      downloadLocalCopy: false,
      moveToCloud: false,
      export: false,
      delete: false,
      takeOnline: false,
      takeOffline: false,
    };
  }

  return {
    open: true,
    visit: hasAddress,
    // Settings needs the site on this device.
    settings: hasLocalCopy,
    downloadLocalCopy: hasLocalCopy,
    moveToCloud: false,
    export: false,
    // Deleting a cloud site removes it everywhere, including a site with no copy on this device.
    delete: true,
    takeOnline: status?.label === 'Unpublished',
    takeOffline: status?.label === 'Live' || status?.label === 'Going live',
  };
}

function cloudStatus(
  account: AccountSummary,
  remote: RemoteSite,
  now: Date,
  role: SiteRole,
): SiteRowStatus {
  // The owner's billing state is theirs alone; an editor must not learn about a suspension.
  if (role !== 'editor' && account.billingBanner?.kind === 'suspended') {
    return { label: 'Suspended', tone: 'error', note: 'Offline. Read only.' };
  }
  return statusFromOnline(remote, now);
}

function remoteOnlyStatus(
  account: AccountSummary,
  remote: RemoteSite,
  now: Date,
  role: SiteRole,
): SiteRowStatus {
  if (role !== 'editor' && account.billingBanner?.kind === 'suspended') {
    return { label: 'Suspended', tone: 'error', note: 'Offline. Read only.' };
  }
  return statusFromOnline(remote, now);
}

function statusFromOnline(remote: RemoteSite, now: Date): SiteRowStatus {
  if (remote.online !== true) return { label: 'Unpublished', tone: 'offline' };

  const onlineAt = toTime(remote.onlineAt);
  if (onlineAt !== null && now.getTime() - onlineAt < GOING_ONLINE_WINDOW_MS) {
    return { label: 'Going live', tone: 'progress', note: 'This can take a minute' };
  }
  return { label: 'Live', tone: 'live' };
}

function syncChip(
  account: AccountSummary,
  sync: SiteSyncState,
  role: SiteRole,
): SiteRowSync | undefined {
  if (sync.status === 'offline') {
    return { label: "Not synced, you're offline", tone: 'warning' };
  }
  if (sync.status === 'signed-out' || account.status === 'signed-out') {
    return { label: 'Sign in to sync', tone: 'warning' };
  }
  if (role !== 'editor' && account.billingBanner?.kind === 'suspended') {
    return { label: 'Not synced, payment needed', tone: 'warning' };
  }
  if (sync.status === 'conflict') {
    return { label: 'Needs your attention', tone: 'warning' };
  }
  if (sync.status === 'blocked') {
    return { label: 'Accept the terms to sync', tone: 'warning' };
  }
  if (sync.status === 'error') {
    return { label: 'Not synced', tone: 'error' };
  }
  return undefined;
}

function isOnlineStatus(status: SiteRowStatus | undefined): boolean {
  return status?.tone === 'live' || status?.tone === 'progress';
}

function editedText(then: string | number | Date | null | undefined, now: Date): string {
  const age = relativeTime(then, now);
  return age ? `Edited ${age}` : '';
}

function publishedText(
  then: string | number | Date | null | undefined,
  published: boolean,
  now: Date,
): string {
  const age = relativeTime(then, now);
  if (!age) return '';
  return `${published ? 'Published' : 'Edited'} ${age}`;
}

interface TimedRow {
  row: SiteRow;
  updated: number | null;
}

function localRow(local: LocalSiteSummary, now: Date): TimedRow {
  const size = local.sizeBytes;
  const count = local.pageCount;
  const subline =
    typeof count === 'number' && Number.isFinite(count) && count >= 0
      ? `${count} ${count === 1 ? 'page' : 'pages'}`
      : typeof size === 'number' && Number.isFinite(size) && size >= 0
        ? `On this device · ${formatBytes(size)}`
        : 'On this device';

  return {
    row: {
      key: `local:${local.id}`,
      kind: 'local',
      localSiteId: local.id,
      name: local.name,
      subline,
      updatedText: editedText(local.updatedAt, now),
      actions: localActions(),
    },
    updated: toTime(local.updatedAt),
  };
}

function cloudRow(
  local: LocalSiteSummary,
  sync: SiteSyncState,
  remote: RemoteSite | undefined,
  account: AccountSummary,
  now: Date,
): TimedRow {
  const remoteUpdated = remote ? toTime(remote.updatedAt) : null;
  const localUpdated = toTime(local.updatedAt);
  const role: SiteRole = remote
    ? remote.role === 'editor'
      ? 'editor'
      : 'owner'
    : sync.role === 'editor'
      ? 'editor'
      : 'owner';
  const ownerName = role === 'editor' ? remote?.ownerName : undefined;
  const address = remote && role !== 'editor' ? addressOf(remote) : undefined;
  const status = remote ? cloudStatus(account, remote, now, role) : undefined;
  const syncState = syncChip(account, sync, role);
  const remoteSiteId = sync.remoteSiteId || undefined;
  const online = remote ? remote.online === true : undefined;
  const siteUrl = address?.href;
  // The latest edit is only live when the site is online, has a live revision and the last sync
  // did not fail; otherwise the row is showing local work that has not gone out.
  const published =
    Boolean(remote && remote.liveRevision != null && sync.status !== 'error') &&
    isOnlineStatus(status);

  return {
    row: {
      key: remoteSiteId ? `cloud:${remoteSiteId}` : `local:${local.id}`,
      kind: 'cloud',
      localSiteId: local.id,
      ...(remoteSiteId ? { remoteSiteId } : {}),
      name: local.name,
      role,
      ...(ownerName ? { ownerName } : {}),
      ...(address ? { address } : {}),
      ...(status ? { status } : {}),
      ...(syncState ? { sync: syncState } : {}),
      ...(online !== undefined ? { online } : {}),
      ...(siteUrl ? { siteUrl } : {}),
      // Without the remote record there is no publish time, so fall back to the local edit time.
      updatedText:
        remoteUpdated !== null
          ? publishedText(remoteUpdated, published, now)
          : editedText(local.updatedAt, now),
      actions: cloudActions(Boolean(address), true, status, role),
    },
    updated: remoteUpdated ?? localUpdated,
  };
}

function remoteOnlyRow(remote: RemoteSite, account: AccountSummary, now: Date): TimedRow {
  const role: SiteRole = remote.role === 'editor' ? 'editor' : 'owner';
  const ownerName = role === 'editor' ? remote.ownerName : undefined;
  const address = role === 'editor' ? undefined : addressOf(remote);
  const status = remoteOnlyStatus(account, remote, now, role);
  const updated = toTime(remote.updatedAt);
  const siteUrl = address?.href;
  const published = remote.liveRevision != null && isOnlineStatus(status);

  return {
    row: {
      key: `cloud:${remote.id}`,
      kind: 'cloud-remote-only',
      remoteSiteId: remote.id,
      name: remote.name,
      role,
      ...(ownerName ? { ownerName } : {}),
      ...(address ? { address } : {}),
      subline: 'Not on this device yet',
      ...(status ? { status } : {}),
      online: remote.online === true,
      ...(siteUrl ? { siteUrl } : {}),
      updatedText: updated !== null ? publishedText(remote.updatedAt, published, now) : '',
      actions: cloudActions(Boolean(address), false, status, role),
    },
    updated,
  };
}

function compareRows(a: TimedRow, b: TimedRow): number {
  if (a.updated === null && b.updated === null) return compareNames(a, b);
  if (a.updated === null) return 1;
  if (b.updated === null) return -1;
  if (a.updated !== b.updated) return b.updated - a.updated;
  return compareNames(a, b);
}

function compareNames(a: TimedRow, b: TimedRow): number {
  return a.row.name.localeCompare(b.row.name);
}

/**
 * Every site as one row: local sites, cloud sites on this device (merged with their remote
 * record), cloud sites only in the account, and back again. Sorted by most recently updated,
 * with rows of unknown age last and ties by name.
 */
export function buildSiteRows({
  localSites,
  syncStates,
  remoteSites,
  account,
  userId = null,
  now,
}: BuildSiteRowsInput): SiteRow[] {
  const remoteById = new Map((remoteSites ?? []).map((site) => [site.id, site]));
  const mergedRemoteIds = new Set<string>();
  const rows: TimedRow[] = [];

  for (const local of localSites) {
    const sync = syncStates[local.id];
    // Another signed-in account's cloud copy: not listed, and its remote site is not this account's.
    if (isForeignOwner(sync?.ownerId, userId)) continue;
    if (!sync) {
      rows.push(localRow(local, now));
      continue;
    }

    const remote = sync.remoteSiteId ? remoteById.get(sync.remoteSiteId) : undefined;
    if (remote) mergedRemoteIds.add(remote.id);
    rows.push(cloudRow(local, sync, remote, account, now));
  }

  for (const remote of remoteSites ?? []) {
    if (mergedRemoteIds.has(remote.id)) continue;
    rows.push(remoteOnlyRow(remote, account, now));
  }

  return rows.sort(compareRows).map(({ row }) => row);
}

/** Every row kind that counts as a cloud site. */
export function countCloudSites(rows: SiteRow[]): number {
  return rows.filter((row) => row.kind !== 'local').length;
}

/**
 * Whether the account's billing banner belongs on the sites page. An account that only edits
 * someone else's sites is not the payer, so its billing state is never shown there.
 */
export function canSeeBillingBanner(rows: SiteRow[]): boolean {
  const cloudRows = rows.filter((row) => row.kind !== 'local');
  if (cloudRows.length === 0) return true;
  return cloudRows.some((row) => (row.role ?? 'owner') === 'owner');
}

/**
 * The list after the filter chip and the search field. A synced site is a cloud site, so the
 * local filter shows only unsynced sites. The search matches the name and the address label.
 */
export function filterRows(rows: SiteRow[], { filter, query }: SiteRowFilter): SiteRow[] {
  const needle = query.trim().toLowerCase();

  return rows.filter((row) => {
    if (filter === 'cloud' && row.kind === 'local') return false;
    if (filter === 'local' && row.kind !== 'local') return false;
    if (!needle) return true;
    return (
      row.name.toLowerCase().includes(needle) ||
      (row.address?.label.toLowerCase().includes(needle) ?? false)
    );
  });
}
