/**
 * Account state for Sparktype Cloud: who is signed in, the billing summary that gates cloud
 * actions, and the cloud sites the account owns.
 *
 * The store is the one place the account surface asks the service, so screens select from it
 * instead of each calling `me()`. A refresh runs at app start and on window focus or `online`, at
 * most once every 15 seconds, and concurrent callers share one request.
 *
 * A failed refresh never throws away good data: offline and server failures keep the previous
 * billing summary and site list, and only an explicit `unauthorized` signs out. Signing out
 * clears the account, the development token and each connected site's sync status; local site
 * data is never touched. A sign-out the service does not confirm throws and keeps the signed-in
 * state, so the caller can say that it did not happen.
 */
import { create } from 'zustand';
import { getServiceClient, setDevToken } from '@/features/sync/engineInstance';
import type { AccountClient, BillingSummary } from './accountTypes';
import type { RemoteSite } from './serviceClient';
import { ServiceError } from './serviceClient';
import { useServicesSyncStore } from './servicesSyncStore';
import { servicesSyncState } from './syncState';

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
  remoteStatus: RemoteStatus;
  /** When the account was last checked with the service, in milliseconds; null before the first check. */
  lastCheckedAt: number | null;
}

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
  /** Sign out on the service and locally. Local site data is untouched. */
  signOut(): Promise<void>;
  /** Record a 401 seen elsewhere (a sync cycle, another call) without asking the service. */
  markSignedOut(): void;
}

export const ACCOUNT_REFRESH_MIN_INTERVAL_MS = 15_000;

export const initialAccountState: AccountData = {
  status: 'unknown',
  email: null,
  billing: null,
  remoteSites: null,
  remoteStatus: 'idle',
  lastCheckedAt: null,
};

/**
 * The client the store asks unless a test injects one. The cast is about merge order only:
 * E1 adds `getBilling` and `signOut` to the real client.
 */
function realAccountClient(): AccountClient {
  return getServiceClient() as unknown as AccountClient;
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

type SetAccount = (partial: Partial<AccountData>) => void;

function signedOutData(): Partial<AccountData> {
  return {
    status: 'signed-out',
    email: null,
    billing: null,
    remoteSites: null,
    remoteStatus: 'idle',
    lastCheckedAt: Date.now(),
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
): Promise<void> {
  let user: { id: string; email: string };
  try {
    user = await client.me();
  } catch (error) {
    if (!isCurrent()) return;

    if (isUnauthorized(error)) {
      set(signedOutData());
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

  set({ status: 'signed-in', email: user.email, lastCheckedAt: Date.now() });
  // Only show the loading state on a first load; a focus refresh must not blank an existing list.
  if (get().remoteSites === null) set({ remoteStatus: 'loading' });

  const [billing, sites] = await Promise.allSettled([client.getBilling(), client.listSites()]);

  if (!isCurrent()) return;

  // One failing half must not hide the other: billing keeps its previous value, and a failed
  // site list keeps the rows already on screen while marking the load as failed.
  const patch: Partial<AccountData> = {};
  if (billing.status === 'fulfilled') patch.billing = billing.value;
  if (sites.status === 'fulfilled') {
    patch.remoteSites = sites.value;
    patch.remoteStatus = 'ready';
  } else {
    patch.remoteStatus = 'error';
  }
  set(patch);
}

export const useAccountStore = create<AccountStore>()((set, get) => ({
  ...initialAccountState,

  refresh(options = {}) {
    const startRefresh = (): Promise<void> => {
      const epoch = accountEpoch;
      const isCurrent = () => epoch === accountEpoch;
      const run: Promise<void> = refreshFromService(getAccountClient(), set, get, isCurrent)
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
    set({ remoteStatus: 'loading' });

    try {
      const remoteSites = await client.listSites();
      set({ remoteSites, remoteStatus: 'ready', lastCheckedAt: Date.now() });
    } catch (error) {
      if (isUnauthorized(error)) {
        get().markSignedOut();
        return;
      }
      set({ remoteStatus: 'error' });
    }
  },

  async signOut() {
    try {
      await getAccountClient().signOut();
    } catch (error) {
      // The service never confirmed. Clearing the account here would leave the person looking
      // signed out while the session cookie still works, so keep the signed-in state and let the
      // caller say that signing out did not happen.
      throw error instanceof ServiceError ? error : new ServiceError('offline');
    }

    // Anything a refresh started before this point must not write after it.
    invalidateRefreshes();

    try {
      await setDevToken(null);
    } catch {
      // `setDevToken` clears the in-memory token before it writes; storage can be unavailable.
    }

    set(signedOutData());

    try {
      const siteIds = await servicesSyncState.listSiteIds();
      const { setStatus } = useServicesSyncStore.getState();
      for (const siteId of siteIds) {
        setStatus(siteId, { status: 'signed-out', detail: undefined });
      }
    } catch {
      // Without stored sync state there is nothing to mark.
    }
  },

  markSignedOut() {
    invalidateRefreshes();
    set(signedOutData());
  },
}));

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
