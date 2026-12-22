/**
 * Account state for Sparktype Cloud: who is signed in, the billing summary that gates cloud
 * actions, and the cloud sites the account owns.
 *
 * The store is the one place the account surface asks the service, so screens select from it
 * instead of each calling `me()`. A refresh runs at app start and on window focus or `online`, at
 * most once every 15 seconds, and concurrent callers share one request.
 *
 * A failed refresh never throws away good data: offline and server failures keep the previous
 * billing summary and site list, and only an explicit `unauthorized` signs out.
 *
 * Cloud sites live in IndexedDB as ordinary local sites with a sync record, so they belong to the
 * account that linked them. Signing out clears the account, the development token and the sync
 * status, and purges every cloud site from this device (`cloudCache.ts`); sites with no sync
 * record are local-only and are never touched. Sign-out first refuses while a cloud site has
 * changes that have not synced, so the caller can offer to sync or discard them. A sign-out the
 * service does not confirm throws, purges nothing and keeps the signed-in state, so the caller
 * can say that it did not happen.
 *
 * Each sync record carries the `ownerId` of the account that linked it. A refresh that learns who
 * is signed in keeps that account's records, stamps owner-less ones the account's site list
 * proves are its own, and purges the rest, so one account's sites never show to the next.
 */
import { create } from 'zustand';
import { getServiceClient, setDevToken } from '@/features/sync/engineInstance';
import { getAuthClient } from './authClient';
import type { AccountClient, BillingSummary } from './accountTypes';
import { onTermsNotAccepted, reportTermsAccepted } from './termsGate';
import type { RemoteSite } from './serviceClient';
import { ServiceError } from './serviceClient';
import {
  cloudSiteName,
  purgeCloudSites,
  reportSiteRemoved,
} from './cloudCache';
import { useServicesSyncStore } from './servicesSyncStore';
import { withSiteSyncLock } from './syncEngine';
import { servicesSyncState, syncRole, currentSyncRecordGeneration, syncRecordGeneration } from './syncState';
import { useAppStore } from '@/core/state/useAppStore';
import { getManifestById } from '@/core/services/localFileSystem.service';

export type AccountStatus = 'unknown' | 'signed-out' | 'signed-in' | 'unreachable';
export type RemoteStatus = 'idle' | 'loading' | 'ready' | 'error';

/** The account fields the pure helpers read. */
export interface AccountSnapshot {
  status: AccountStatus;
  billing: BillingSummary | null;
  remoteSites: RemoteSite[] | null;
}

export interface AccountData extends AccountSnapshot {
  email: string | null;
  /** The signed-in account's id, the value cloud sync records store as `ownerId`. */
  userId: string | null;
  remoteStatus: RemoteStatus;
  /** When the account was last checked with the service, in milliseconds; null before the first check. */
  lastCheckedAt: number | null;
  /**
   * Whether the current terms version is accepted; `null` until the account summary is read.
   * `false` opens the terms dialog and the service refuses cloud writes until it is accepted.
   */
  termsAccepted: boolean | null;
  /** The version the service asks for, recorded when the dialog accepts it. */
  termsVersion: string | null;
  /** The marketing choice, shown by the account page toggle. Never inferred from the terms. */
  marketingSubscribed: boolean | null;
  /**
   * Bumped by every cloud call the service refused for the terms. The dialog reopens on a new
   * value even after the person dismissed it, so a refusal never passes without an explanation.
   */
  termsBlockedCount: number;
}

/** A cloud site whose changes have not reached the service. */
export interface UnsyncedSite {
  siteId: string;
  name: string;
}

export type SignOutResult =
  | {
      ok: true;
      /** Cloud sites that could not be removed from this device; empty when the purge was clean. */
      purgeFailed: string[];
    }
  | { ok: false; reason: 'unsynced'; sites: UnsyncedSite[] };

export type AccountClientGetter = () => AccountClient;

export interface AccountStore extends AccountData {
  /**
   * Ask `me()`, then load billing and cloud sites. One request is in flight at a time. Never
   * throws: an unreachable service becomes `unreachable` (or keeps the signed-in state).
   *
   * `force` is for the moment a session cookie has just been set (a password sign-in): an
   * in-flight refresh that started before the cookie would answer signed-out, so wait for it
   * and then ask again.
   */
  refresh(options?: { force?: boolean }): Promise<void>;
  /** Reload only the cloud site list, e.g. after creating or deleting a site. */
  refreshRemoteSites(): Promise<void>;
  /**
   * Sign out on the service, then purge this account's cloud sites from the device. Resolves with
   * `{ ok: false, reason: 'unsynced' }` and does nothing when a cloud site has changes that have
   * not synced or is in conflict; `discardUnsynced` skips that check. Throws when the service
   * does not confirm the sign-out.
   */
  signOut(options?: { discardUnsynced?: boolean }): Promise<SignOutResult>;
  /**
   * The account was deleted on the service, which has already revoked every session. Clear
   * exactly what a confirmed sign-out clears - the account, the development token, the sync
   * statuses and every cloud site on this device - without a sign-out request the service would
   * refuse. The caller must have settled unsynced changes first: this purges them.
   */
  forgetDeletedAccount(): Promise<{ ok: true; purgeFailed: string[] }>;
  /** Record a 401 seen elsewhere (a sync cycle, another call) without asking the service. */
  markSignedOut(): void;
  /**
   * Record that a cloud call was refused because the terms are not accepted. A cloud action the
   * person started opens the terms dialog (`openDialog` defaults to true); a background sync
   * refusal only marks the state, so a dismissed dialog is never reopened over their work.
   */
  markTermsRequired(options?: { openDialog?: boolean }): void;
  /** Ask for the terms dialog where no refusal carries the request, e.g. a blocked sync badge. */
  openTermsDialog(): void;
  /**
   * Record that the terms dialog accepted `version`, so the dialog closes and work the service
   * refused for the terms can be retried.
   */
  markTermsAccepted(version: string): void;
}

export const ACCOUNT_REFRESH_MIN_INTERVAL_MS = 15_000;

export const initialAccountState: AccountData = {
  status: 'unknown',
  email: null,
  userId: null,
  billing: null,
  remoteSites: null,
  remoteStatus: 'idle',
  lastCheckedAt: null,
  termsAccepted: null,
  termsVersion: null,
  marketingSubscribed: null,
  termsBlockedCount: 0,
};

/**
 * The client the store asks unless a test injects one. The cast is about merge order only:
 * E1 adds `getBilling` and `signOut` to the real client.
 */
function realAccountClient(): AccountClient {
  const service = getServiceClient();
  return {
    me: () => service.me(),
    listSites: () => service.listSites(),
    getSite: (id: string) => service.getSite(id),
    getBilling: () => service.getBilling(),
    signOut: () => service.signOut(),
    // The account summary (and the terms fields) live on the auth client, not the cloud API.
    getAccount: () => getAuthClient().getAccount(),
  };
}

let clientGetter: AccountClientGetter = realAccountClient;

/** Replace the client getter (tests); `null` restores the real Sparktype Services client. */
export function setAccountClientGetter(getter: AccountClientGetter | null): void {
  clientGetter = getter ?? realAccountClient;
}

function getAccountClient(): AccountClient {
  return clientGetter();
}

/** One refresh in flight: a focus event during an app-start load joins that load. */
let refreshInFlight: Promise<void> | null = null;

/**
 * Bumped by a sign-out or a `markSignedOut`. A refresh captures it before its first request and
 * drops every result once it has moved, so a slow refresh that started while signed in cannot
 * restore the account after the person signed out.
 */
let accountEpoch = 0;

/**
 * Bumped by every cloud site list request. A response whose id is no longer the latest belongs to
 * an older request and is ignored, so two overlapping refreshes cannot apply out of order.
 */
let siteListRequest = 0;

/**
 * Bumped by every acceptance. A refresh that started before the person accepted may still answer
 * `termsAccepted: false` (the service had not recorded it yet); without this its stale summary
 * would reopen the dialog they had just closed.
 */
let termsEpoch = 0;

type SignedInListener = () => void;

const signedInListeners = new Set<SignedInListener>();

/** Notified after a refresh confirmed a signed-in account, e.g. to retry queued cleanups. */
export function onAccountSignedIn(listener: SignedInListener): () => void {
  signedInListeners.add(listener);
  return () => {
    signedInListeners.delete(listener);
  };
}

function notifySignedIn(): void {
  for (const listener of signedInListeners) {
    try {
      listener();
    } catch {
      // A listener must never break the refresh that notified it.
    }
  }
}

/**
 * Invalidate every refresh in flight. The request itself keeps running, but its epoch no longer
 * matches and it writes nothing; clearing `refreshInFlight` lets the next call start afresh.
 */
function invalidateRefreshes(): void {
  accountEpoch += 1;
  refreshInFlight = null;
}

/**
 * Cloud-cache work (the owner backfill and the sign-out purge) runs one task at a time, so a
 * slow refresh cannot stamp or delete a record while a sign-out purges the same sites.
 */
let cloudCacheQueue: Promise<unknown> = Promise.resolve();

/** Resolves once queued cloud-cache work has finished (tests wait for it before resetting storage). */
export function settleCloudCacheWorkForTests(): Promise<unknown> {
  return cloudCacheQueue;
}

function runCloudCacheTask<T>(task: () => Promise<T>): Promise<T> {
  const result = cloudCacheQueue.then(task, task);
  cloudCacheQueue = result.catch(() => undefined);
  return result;
}

/**
 * Make the local cloud sites match the signed-in account: keep its records, stamp owner-less
 * records its site list proves are its own, purge the rest, and purge any site the account edits
 * that a successful list no longer includes. `isCurrent` is checked before each write, and a
 * stale refresh keeps everything. An owner's record is never purged just for being missing.
 *
 * A missing editor record is only removed after `getSite` confirms the service no longer has it
 * (`not_found`); an offline or server failure keeps the local copy and its unsynced changes.
 * A record saved after the list request started is never judged by that list at all.
 */
async function reconcileCloudCache(
  client: AccountClient,
  userId: string,
  remoteSites: RemoteSite[],
  isCurrent: () => boolean,
  listRecordGeneration: number,
): Promise<void> {
  const remoteIds = new Set(remoteSites.map((site) => site.id));
  const removedEditorSites = new Map<string, string>();
  const confirmedRemoved = new Set<string>();

  for (const siteId of await servicesSyncState.listSiteIds()) {
    if (!isCurrent()) return;
    await withSiteSyncLock(siteId, async () => {
      // Read inside the lock: a sync cycle may have saved the record since the listing.
      const record = await servicesSyncState.get(siteId);
      if (!isCurrent() || !record) return;

      const sameAccount = !record.ownerId || record.ownerId === userId;
      if (syncRole(record) === 'editor' && sameAccount && !remoteIds.has(record.remoteSiteId)) {
        // A record created or opened after this list request started is newer than the list.
        if (syncRecordGeneration(siteId) > listRecordGeneration) return;

        let removed = false;
        try {
          await client.getSite(record.remoteSiteId);
        } catch (error) {
          removed = error instanceof ServiceError && error.code === 'not_found';
        }
        if (!isCurrent()) return;
        if (removed) {
          confirmedRemoved.add(siteId);
          removedEditorSites.set(siteId, await cloudSiteName(siteId));
        }
        return;
      }

      if (record.ownerId || !remoteIds.has(record.remoteSiteId)) return;
      await servicesSyncState.save({ ...record, ownerId: userId });
    });
  }

  const result = await purgeCloudSites({
    keep: (record) => {
      if (!isCurrent()) return true;
      if (syncRole(record) === 'editor') {
        if (record.ownerId && record.ownerId !== userId) return false;
        // An editor's local copy goes only once the service has confirmed the site is gone,
        // even when it holds changes that have not synced.
        return !confirmedRemoved.has(record.siteId);
      }
      return record.ownerId === userId || (!record.ownerId && remoteIds.has(record.remoteSiteId));
    },
  });

  for (const siteId of result.purged) {
    const name = removedEditorSites.get(siteId);
    if (name !== undefined) reportSiteRemoved(name);
  }
}

/** Cloud sites with changes that have not synced, or in conflict. */
export async function findUnsyncedCloudSites(): Promise<UnsyncedSite[]> {
  const unsynced: UnsyncedSite[] = [];
  const { statuses } = useServicesSyncStore.getState();

  for (const siteId of await servicesSyncState.listSiteIds()) {
    const record = await servicesSyncState.get(siteId);
    if (!record) continue;

    const inConflict = record.status === 'conflict' || statuses[siteId]?.status === 'conflict';
    if (!record.pending && !inConflict) continue;

    // The app store may not have loaded this site yet; the stored manifest is the fallback.
    let title = useAppStore.getState().getSiteById(siteId)?.manifest.title?.trim();
    if (!title) {
      try {
        title = (await getManifestById(siteId))?.title?.trim();
      } catch {
        title = undefined;
      }
    }
    unsynced.push({ siteId, name: title || siteId });
  }

  return unsynced;
}

/**
 * The session ended without a sign-out (it expired, or another tab signed out), or the app opened
 * signed out. Remove the cloud sites whose copy the service already holds. A site with changes
 * that have not synced stays, because nothing else holds them; the next account's refresh purges
 * it if that account is not its owner, and its owner can sign back in and sync it.
 */
function purgeSyncedCloudSitesAfterSessionEnd(): void {
  void runCloudCacheTask(() =>
    purgeCloudSites({ keep: (record) => record.pending || record.status === 'conflict' }),
  ).catch(() => undefined);
}

type SetAccount = (partial: Partial<AccountData>) => void;

function signedOutData(): Partial<AccountData> {
  return {
    status: 'signed-out',
    email: null,
    userId: null,
    billing: null,
    remoteSites: null,
    remoteStatus: 'idle',
    lastCheckedAt: Date.now(),
    termsAccepted: null,
    termsVersion: null,
    marketingSubscribed: null,
    termsBlockedCount: 0,
  };
}

function isUnauthorized(error: unknown): boolean {
  return error instanceof ServiceError && error.code === 'unauthorized';
}

/**
 * Load the account from the service. `isCurrent` is checked after every await: a result that
 * belongs to a refresh started before a sign-out is dropped rather than written.
 */
async function refreshFromService(
  client: AccountClient,
  set: SetAccount,
  get: () => AccountData,
  isCurrent: () => boolean,
  termsEpochAtStart: number,
): Promise<void> {
  let user: { id: string; email: string };
  try {
    user = await client.me();
  } catch (error) {
    if (!isCurrent()) return;

    if (isUnauthorized(error)) {
      set(signedOutData());
      // Also the app-start case: a browser that is already signed out holds whatever the last
      // account left behind.
      purgeSyncedCloudSitesAfterSessionEnd();
      return;
    }

    // Offline, a service problem or a malformed response: keep whatever was loaded before. A
    // person who was signed in stays signed in; anyone else is simply unreachable for now.
    set({
      status: get().status === 'signed-in' ? 'signed-in' : 'unreachable',
      lastCheckedAt: Date.now(),
    });
    return;
  }

  if (!isCurrent()) return;

  set({ status: 'signed-in', email: user.email, userId: user.id, lastCheckedAt: Date.now() });
  // Only show the loading state on a first load; a focus refresh must not blank an existing list.
  if (get().remoteSites === null) set({ remoteStatus: 'loading' });

  const listRequestId = ++siteListRequest;
  const listRecordGeneration = currentSyncRecordGeneration();
  const isListCurrent = () => isCurrent() && listRequestId === siteListRequest;

  const [billing, sites, summary] = await Promise.allSettled([
    client.getBilling(),
    client.listSites(),
    client.getAccount(),
  ]);

  if (!isCurrent()) return;

  // One failing half must not hide the other: billing keeps its previous value, and a failed
  // site list keeps the rows already on screen while marking the load as failed.
  const patch: Partial<AccountData> = {};
  if (billing.status === 'fulfilled') patch.billing = billing.value;
  if (summary.status === 'fulfilled') {
    const acceptedMeanwhile = termsEpochAtStart !== termsEpoch;
    if (!(acceptedMeanwhile && get().termsAccepted === true)) {
      patch.termsAccepted = summary.value.termsAccepted;
      patch.termsVersion = summary.value.termsVersion || null;
    }
    patch.marketingSubscribed = summary.value.marketingSubscribed;
  }
  if (sites.status === 'fulfilled') {
    if (isListCurrent()) {
      patch.remoteSites = sites.value;
      patch.remoteStatus = 'ready';
    }
  } else if (isListCurrent()) {
    patch.remoteStatus = 'error';
  }
  set(patch);

  // Without the site list there is no way to tell whose an owner-less record is, so purge nothing.
  if (sites.status !== 'fulfilled' || !isListCurrent()) return;

  try {
    await runCloudCacheTask(() =>
      reconcileCloudCache(client, user.id, sites.value, isListCurrent, listRecordGeneration),
    );
  } catch {
    // Storage trouble: keep the records and try again on the next refresh.
  }
}

export const useAccountStore = create<AccountStore>()((set, get) => {
  /**
   * Clear the account from this device: the development token, every cloud site and its sync
   * record, the sync statuses and the account data. A confirmed sign-out and a deleted account
   * both end here; only the deleted account skips the sign-out request, because the service has
   * already revoked every session.
   */
  const clearLocalAccount = async (): Promise<string[]> => {
    // Anything a refresh started before this point must not write after it.
    invalidateRefreshes();

    try {
      await setDevToken(null);
    } catch {
      // `setDevToken` clears the in-memory token before it writes; storage can be unavailable.
    }

    const purgeOnce = async (): Promise<string[]> => {
      try {
        const purged = await runCloudCacheTask(() => purgeCloudSites());
        return purged.failed.map((failure) => failure.siteId);
      } catch {
        // Without stored sync state there is nothing to purge.
        return [];
      }
    };

    let purgeFailed = await purgeOnce();
    if (purgeFailed.length > 0) {
      // A failed site keeps its sync record, so one more pass usually clears a transient storage
      // failure. The caller still hears about anything left: the account is gone from the service,
      // and a leftover copy on this device is what a different account could see.
      purgeFailed = await purgeOnce();
    }

    set(signedOutData());

    try {
      // Sites the purge could not remove stay marked as signed out.
      const siteIds = await servicesSyncState.listSiteIds();
      const { setStatus } = useServicesSyncStore.getState();
      for (const siteId of siteIds) {
        setStatus(siteId, { status: 'signed-out', detail: undefined });
      }
    } catch {
      // Without stored sync state there is nothing to mark.
    }

    return purgeFailed;
  };

  return {
    ...initialAccountState,

    refresh(options = {}) {
      const startRefresh = (): Promise<void> => {
        const epoch = accountEpoch;
        const isCurrent = () => epoch === accountEpoch;
        // Captured before the first request, so an acceptance while it is in flight is seen even
        // when the service answered the summary before the person clicked.
        const termsEpochAtStart = termsEpoch;
        const run: Promise<void> = refreshFromService(
          getAccountClient(),
          set,
          get,
          isCurrent,
          termsEpochAtStart,
        )
          .then(() => {
            if (isCurrent() && get().status === 'signed-in') notifySignedIn();
          })
          .finally(() => {
            if (refreshInFlight === run) refreshInFlight = null;
          });

        refreshInFlight = run;
        return run;
      };

      if (!refreshInFlight) return startRefresh();
      if (!options.force) return refreshInFlight;

      // The in-flight request may have started before the new session cookie existed, so wait
      // for its answer and then ask again. A refresh someone else started meanwhile is fresh.
      const inFlight = refreshInFlight;
      const afterInFlight = (): Promise<void> =>
        refreshInFlight && refreshInFlight !== inFlight ? refreshInFlight : startRefresh();
      return inFlight.then(afterInFlight, afterInFlight);
    },

    async refreshRemoteSites() {
      const client = getAccountClient();
      const epoch = accountEpoch;
      const listRequestId = ++siteListRequest;
      const listRecordGeneration = currentSyncRecordGeneration();
      const isListCurrent = () => epoch === accountEpoch && listRequestId === siteListRequest;
      set({ remoteStatus: 'loading' });

      try {
        const remoteSites = await client.listSites();
        if (!isListCurrent()) return;
        set({ remoteSites, remoteStatus: 'ready', lastCheckedAt: Date.now() });

        const userId = get().userId;
        if (userId) {
          try {
            await runCloudCacheTask(() =>
              reconcileCloudCache(
                client,
                userId,
                remoteSites,
                () =>
                  isListCurrent() && get().userId === userId && get().status === 'signed-in',
                listRecordGeneration,
              ),
            );
          } catch {
            // Storage trouble: keep the records and try again on the next refresh.
          }
        }
      } catch (error) {
        if (!isListCurrent()) return;
        if (isUnauthorized(error)) {
          get().markSignedOut();
          return;
        }
        set({ remoteStatus: 'error' });
      }
    },

    async signOut(options = {}) {
      if (!options.discardUnsynced) {
        const sites = await findUnsyncedCloudSites();
        if (sites.length > 0) return { ok: false, reason: 'unsynced', sites };
      }

      try {
        await getAccountClient().signOut();
      } catch (error) {
        // The service never confirmed. Clearing the account here would leave the person looking
        // signed out while the session cookie still works, so keep the signed-in state and let the
        // caller say that signing out did not happen.
        throw error instanceof ServiceError ? error : new ServiceError('offline');
      }

      const purgeFailed = await clearLocalAccount();
      return { ok: true, purgeFailed };
    },

    async forgetDeletedAccount() {
      const purgeFailed = await clearLocalAccount();
      return { ok: true, purgeFailed };
    },

    markSignedOut() {
      invalidateRefreshes();
      set(signedOutData());

      purgeSyncedCloudSitesAfterSessionEnd();
    },

    markTermsRequired(options = {}) {
      // A signed-out store has no account to accept for; a 403 can arrive before the first
      // refresh has finished, so `unknown` still counts as signed in for this purpose.
      if (get().status === 'signed-out') return;
      set((state) => ({
        termsAccepted: false,
        termsBlockedCount:
          options.openDialog === false
            ? state.termsBlockedCount
            : state.termsBlockedCount + 1,
      }));
    },

    openTermsDialog() {
      get().markTermsRequired();
    },

    markTermsAccepted(version) {
      termsEpoch += 1;
      set({ termsAccepted: true, termsVersion: version });
      // Whatever the service refused for the terms can be tried once more now.
      reportTermsAccepted();
    },
  };
});

// A cloud action the person started, refused for the terms, opens the dialog wherever they are
// working. A background sync refusal only marks the state: the site's sync status says it is
// blocked, and no modal interrupts local editing. Registered once: the store is the app's single
// account surface.
onTermsNotAccepted((source) => {
  useAccountStore.getState().markTermsRequired({ openDialog: source === 'user' });
});

/**
 * Start the account refresh loop: once now, then on window focus and when the browser comes back
 * online, at most once per 15 seconds. `onSignedIn` runs after each refresh that confirmed a
 * signed-in account. Returns the function that stops it.
 */
export function startAccountSync(options: { onSignedIn?: () => void } = {}): () => void {
  let lastRefreshAt = 0;
  const stopListening = options.onSignedIn ? onAccountSignedIn(options.onSignedIn) : null;

  const refreshIfDue = () => {
    const now = Date.now();
    if (now - lastRefreshAt < ACCOUNT_REFRESH_MIN_INTERVAL_MS) return;
    lastRefreshAt = now;
    void useAccountStore.getState().refresh();
  };

  const onFocus = () => refreshIfDue();
  const onOnline = () => refreshIfDue();

  // The app-start load counts towards the throttle, so a focus event straight after it is ignored.
  lastRefreshAt = Date.now();
  void useAccountStore.getState().refresh();

  window.addEventListener('focus', onFocus);
  window.addEventListener('online', onOnline);

  return () => {
    window.removeEventListener('focus', onFocus);
    window.removeEventListener('online', onOnline);
    stopListening?.();
  };
}

export type CloudSiteRefusalReason = 'signed-out' | 'payment-needed' | 'suspended' | 'site-limit';

export type CanCreateCloudSiteResult =
  | { ok: true }
  | { ok: false; reason: CloudSiteRefusalReason };

/**
 * Whether this account may start a new cloud site. Billing is only consulted when the service
 * enforces it. `past_due` inside the grace window still works, per the product model.
 */
export function canCreateCloudSite(account: AccountSnapshot): CanCreateCloudSiteResult {
  if (account.status !== 'signed-in') return { ok: false, reason: 'signed-out' };

  const billing = account.billing;
  if (billing?.enforced) {
    if (billing.state === 'suspended' || billing.state === 'canceled') {
      return { ok: false, reason: 'suspended' };
    }
    if (billing.state === 'none') return { ok: false, reason: 'payment-needed' };
  }

  const maxSites = billing?.limits?.maxSites;
  const siteCount = account.remoteSites?.length ?? 0;
  if (typeof maxSites === 'number' && siteCount >= maxSites) {
    return { ok: false, reason: 'site-limit' };
  }

  return { ok: true };
}

export type BillingBanner =
  | null
  | { kind: 'past-due'; graceUntil: string | null }
  | { kind: 'suspended' };

/** The banner the sites page and editor show, if any. Ignored while billing is not enforced. */
export function billingBanner(account: AccountSnapshot): BillingBanner {
  const billing = account.billing;
  if (!billing?.enforced) return null;

  if (billing.state === 'suspended' || billing.state === 'canceled') {
    return { kind: 'suspended' };
  }
  if (billing.state === 'past_due') {
    return { kind: 'past-due', graceUntil: billing.graceUntil };
  }

  return null;
}

/** How many cloud sites the account owns; 0 before the list has loaded. */
export function cloudSiteCount(account: AccountSnapshot): number {
  return account.remoteSites?.length ?? 0;
}
