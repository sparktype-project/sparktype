import { resetIndexedDbForTests } from '@/test/support/storage';
import { readMetadata, writeMetadata } from '@/core/services/storage/siteStorage.service';
import { setDevToken } from '@/features/sync/engineInstance';
import type { BillingSummary } from '../accountTypes';
import {
  ACCOUNT_REFRESH_MIN_INTERVAL_MS,
  initialAccountState,
  onAccountSignedIn,
  setAccountClientGetter,
  settleCloudCacheWorkForTests,
  startAccountSync,
  useAccountStore,
} from '../accountStore';
import type { RemoteSite } from '../serviceClient';
import { ServiceError } from '../serviceClient';
import type { AuthAccount } from '../authClient';
import { useServicesSyncStore } from '../servicesSyncStore';
import { servicesSyncState } from '../syncState';
import type { ServicesSyncState } from '../syncState';

// The store's default client is the real one; tests always inject a fake, so loading the engine
// chain here would only slow them down. `setDevToken` is replaced so sign-out never writes.
vi.mock('@/features/sync/engineInstance', () => ({
  getServiceClient: vi.fn(() => {
    throw new Error('the real service client must not be used in these tests');
  }),
  setDevToken: vi.fn(async () => {}),
}));

const setDevTokenMock = vi.mocked(setDevToken);

const limits = (maxSites: number) => ({
  maxSites,
  maxStorageBytes: 5_368_709_120,
  maxCustomDomains: 3,
});

function billing(overrides: Partial<BillingSummary> = {}): BillingSummary {
  return {
    enforced: true,
    state: 'active',
    via: 'subscription',
    plan: 'cloud',
    limits: limits(10),
    graceUntil: null,
    currentPeriodEnd: null,
    canceledAt: null,
    usage: { storageBytes: 0, siteCount: 0 },
    ...overrides,
  };
}

function remoteSite(id: string): RemoteSite {
  return {
    id,
    name: `Site ${id}`,
    slug: 'site',
    currentRevision: 1,
    liveRevision: 1,
    online: false,
    onlineAt: null,
    url: 'https://site.sparktype.site',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    role: 'owner',
  };
}

function createFakeClient() {
  return {
    me: vi.fn(async (): Promise<{ id: string; email: string }> => ({
      id: 'user-1',
      email: 'person@example.test',
    })),
    listSites: vi.fn(async (): Promise<RemoteSite[]> => [remoteSite('remote-a')]),
    getSite: vi.fn(async (id: string): Promise<RemoteSite> => remoteSite(id)),
    getBilling: vi.fn(async (): Promise<BillingSummary> => billing()),
    signOut: vi.fn(async (): Promise<void> => {}),
    getAccount: vi.fn(async () => accountSummary()),
  };
}

function accountSummary(overrides: Partial<AuthAccount> = {}): AuthAccount {
  return {
    email: 'person@example.test',
    name: 'Person',
    emailVerified: true,
    hasPassword: true,
    recentSignIn: true,
    termsAccepted: true,
    termsVersion: '2026-12-13',
    marketingSubscribed: false,
    ...overrides,
  };
}

function syncStateFor(siteId: string): ServicesSyncState {
  return {
    siteId,
    remoteSiteId: `remote-${siteId}`,
    lastSyncedRevision: 1,
    baseIndex: { 'manifest.json': { hash: 'aa', size: 1 } },
    lastBuiltHash: null,
    pending: false,
    status: 'synced',
    lastError: null,
    lastSyncedAt: 1,
  };
}

const unauthorized = () => new ServiceError('unauthorized', 401);
const offline = () => new ServiceError('offline');
const serverError = () => new ServiceError('server', 502);

/** Let an un-awaited refresh run to completion between assertions. */
async function flushPromises(): Promise<void> {
  for (let index = 0; index < 10; index += 1) await Promise.resolve();
}

/**
 * Let a refresh finish its storage work (the cloud-cache reconcile reads IndexedDB, which needs
 * real timers) while `Date` is faked.
 */
function settle(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 40));
}

describe('useAccountStore', () => {
  beforeEach(async () => {
    await resetIndexedDbForTests();
    useAccountStore.setState({ ...initialAccountState });
    useServicesSyncStore.setState({ statuses: {} });
    setAccountClientGetter(null);
    setDevTokenMock.mockClear();
  });

  afterEach(async () => {
    vi.useRealTimers();
    setAccountClientGetter(null);
    await settleCloudCacheWorkForTests();
  });

  test('a signed-in refresh loads the email, billing and cloud sites', async () => {
    const client = createFakeClient();
    setAccountClientGetter(() => client);

    await useAccountStore.getState().refresh();

    const state = useAccountStore.getState();
    expect(state.status).toBe('signed-in');
    expect(state.email).toBe('person@example.test');
    expect(state.billing).toEqual(billing());
    expect(state.remoteSites).toEqual([remoteSite('remote-a')]);
    expect(state.remoteStatus).toBe('ready');
    expect(typeof state.lastCheckedAt).toBe('number');
    expect(client.me).toHaveBeenCalledTimes(1);
    expect(client.getBilling).toHaveBeenCalledTimes(1);
    expect(client.listSites).toHaveBeenCalledTimes(1);
  });

  test('a signed-in refresh loads the terms and marketing state', async () => {
    const client = createFakeClient();
    client.getAccount.mockResolvedValueOnce(
      accountSummary({ termsAccepted: false, termsVersion: '2027-01-01', marketingSubscribed: true }),
    );
    setAccountClientGetter(() => client);

    await useAccountStore.getState().refresh();

    const state = useAccountStore.getState();
    expect(client.getAccount).toHaveBeenCalledTimes(1);
    expect(state.termsAccepted).toBe(false);
    expect(state.termsVersion).toBe('2027-01-01');
    expect(state.marketingSubscribed).toBe(true);
  });

  test('a failed account summary keeps the terms state already shown', async () => {
    const client = createFakeClient();
    setAccountClientGetter(() => client);
    await useAccountStore.getState().refresh();
    expect(useAccountStore.getState().termsAccepted).toBe(true);

    client.getAccount.mockRejectedValueOnce(serverError());
    client.getBilling.mockRejectedValueOnce(serverError());
    client.listSites.mockRejectedValueOnce(serverError());
    await useAccountStore.getState().refresh();

    expect(useAccountStore.getState().termsAccepted).toBe(true);
    expect(useAccountStore.getState().termsVersion).toBe('2026-12-13');
  });

  test('a refusal for the terms opens the dialog and keeps the account signed in', async () => {
    const client = createFakeClient();
    setAccountClientGetter(() => client);
    await useAccountStore.getState().refresh();

    useAccountStore.getState().markTermsRequired();

    const state = useAccountStore.getState();
    expect(state.status).toBe('signed-in');
    expect(state.termsAccepted).toBe(false);
    expect(state.termsBlockedCount).toBe(1);

    useAccountStore.getState().markTermsAccepted('2026-12-13');

    expect(useAccountStore.getState().termsAccepted).toBe(true);
    expect(useAccountStore.getState().termsVersion).toBe('2026-12-13');
  });

  test('a background refusal marks the terms without asking the dialog to open', async () => {
    const client = createFakeClient();
    setAccountClientGetter(() => client);
    await useAccountStore.getState().refresh();

    // The sync engine reports its refusal while the person is working locally. They did not ask
    // for anything, so the dismissed dialog must stay dismissed.
    useAccountStore.getState().markTermsRequired({ openDialog: false });

    const state = useAccountStore.getState();
    expect(state.termsAccepted).toBe(false);
    expect(state.termsBlockedCount).toBe(0);

    // A person's own cloud action still asks for the dialog.
    useAccountStore.getState().markTermsRequired();
    expect(useAccountStore.getState().termsBlockedCount).toBe(1);
  });

  test('a refresh that started before acceptance cannot un-accept the terms', async () => {
    const client = createFakeClient();
    setAccountClientGetter(() => client);
    await useAccountStore.getState().refresh();

    let releaseSummary: (summary: AuthAccount) => void = () => {};
    client.getAccount.mockReturnValueOnce(
      new Promise<AuthAccount>((resolve) => {
        releaseSummary = resolve;
      }),
    );

    const refresh = useAccountStore.getState().refresh();
    // The person accepts while the stale summary is still in flight.
    useAccountStore.getState().markTermsAccepted('2027-01-01');
    releaseSummary(accountSummary({ termsAccepted: false, termsVersion: '2026-12-13' }));
    await refresh;

    const state = useAccountStore.getState();
    expect(state.termsAccepted).toBe(true);
    expect(state.termsVersion).toBe('2027-01-01');
  });

  test('a 401 signs out and clears billing and cloud sites', async () => {
    const client = createFakeClient();
    setAccountClientGetter(() => client);

    // Start from a loaded account so the test proves the 401 clears existing data too.
    await useAccountStore.getState().refresh();
    expect(useAccountStore.getState().remoteSites).toHaveLength(1);

    client.me.mockRejectedValueOnce(unauthorized());
    await useAccountStore.getState().refresh();

    const state = useAccountStore.getState();
    expect(state.status).toBe('signed-out');
    expect(state.email).toBeNull();
    expect(state.billing).toBeNull();
    expect(state.remoteSites).toBeNull();
    expect(state.remoteStatus).toBe('idle');
    expect(typeof state.lastCheckedAt).toBe('number');
  });

  test('a billing failure does not hide the cloud site list', async () => {
    const client = createFakeClient();
    setAccountClientGetter(() => client);
    client.getBilling.mockRejectedValueOnce(serverError());

    await useAccountStore.getState().refresh();

    const state = useAccountStore.getState();
    expect(state.status).toBe('signed-in');
    expect(state.billing).toBeNull();
    expect(state.remoteSites).toEqual([remoteSite('remote-a')]);
    expect(state.remoteStatus).toBe('ready');
  });

  test('a later billing failure keeps the billing summary already shown', async () => {
    const client = createFakeClient();
    setAccountClientGetter(() => client);
    await useAccountStore.getState().refresh();

    client.getBilling.mockRejectedValueOnce(serverError());
    await useAccountStore.getState().refresh();

    expect(useAccountStore.getState().billing).toEqual(billing());
    expect(useAccountStore.getState().remoteStatus).toBe('ready');
  });

  test('a site list failure keeps billing and marks the remote list as failed', async () => {
    const client = createFakeClient();
    setAccountClientGetter(() => client);
    client.listSites.mockRejectedValueOnce(serverError());

    await useAccountStore.getState().refresh();

    const state = useAccountStore.getState();
    expect(state.status).toBe('signed-in');
    expect(state.billing).toEqual(billing());
    expect(state.remoteSites).toBeNull();
    expect(state.remoteStatus).toBe('error');
  });

  test('a later site list failure keeps the rows already loaded', async () => {
    const client = createFakeClient();
    setAccountClientGetter(() => client);
    await useAccountStore.getState().refresh();

    client.listSites.mockRejectedValueOnce(offline());
    await useAccountStore.getState().refresh();

    const state = useAccountStore.getState();
    expect(state.remoteSites).toEqual([remoteSite('remote-a')]);
    expect(state.remoteStatus).toBe('error');
  });

  test('an offline refresh keeps a signed-in account and its data', async () => {
    const client = createFakeClient();
    setAccountClientGetter(() => client);
    await useAccountStore.getState().refresh();

    client.me.mockRejectedValueOnce(offline());
    await useAccountStore.getState().refresh();

    const state = useAccountStore.getState();
    expect(state.status).toBe('signed-in');
    expect(state.email).toBe('person@example.test');
    expect(state.billing).toEqual(billing());
    expect(state.remoteSites).toEqual([remoteSite('remote-a')]);
  });

  test('an offline refresh with no prior sign-in becomes unreachable', async () => {
    const client = createFakeClient();
    setAccountClientGetter(() => client);
    client.me.mockRejectedValueOnce(offline());

    await useAccountStore.getState().refresh();

    const state = useAccountStore.getState();
    expect(state.status).toBe('unreachable');
    expect(state.email).toBeNull();
    expect(state.billing).toBeNull();
    expect(state.remoteSites).toBeNull();
    expect(typeof state.lastCheckedAt).toBe('number');
  });

  test('an offline refresh after signing out becomes unreachable', async () => {
    const client = createFakeClient();
    setAccountClientGetter(() => client);

    client.me.mockRejectedValueOnce(unauthorized());
    await useAccountStore.getState().refresh();
    expect(useAccountStore.getState().status).toBe('signed-out');

    client.me.mockRejectedValueOnce(offline());
    await useAccountStore.getState().refresh();

    expect(useAccountStore.getState().status).toBe('unreachable');
  });

  test('concurrent refreshes share one request', async () => {
    const client = createFakeClient();
    setAccountClientGetter(() => client);

    let resolveMe!: (value: { id: string; email: string }) => void;
    client.me.mockImplementationOnce(
      () =>
        new Promise<{ id: string; email: string }>((resolve) => {
          resolveMe = resolve;
        }),
    );

    const first = useAccountStore.getState().refresh();
    const second = useAccountStore.getState().refresh();

    expect(second).toBe(first);
    expect(client.me).toHaveBeenCalledTimes(1);

    resolveMe({ id: 'user-1', email: 'person@example.test' });
    await first;

    expect(useAccountStore.getState().status).toBe('signed-in');
    expect(client.me).toHaveBeenCalledTimes(1);
  });

  test('a forced refresh waits for an in-flight signed-out answer and asks again', async () => {
    const client = createFakeClient();
    setAccountClientGetter(() => client);

    let rejectMe!: (error: unknown) => void;
    client.me.mockImplementationOnce(
      () =>
        new Promise<{ id: string; email: string }>((_resolve, reject) => {
          rejectMe = reject;
        }),
    );

    // A refresh started before the sign-in cookie existed.
    const first = useAccountStore.getState().refresh();
    // The sign-in completes and forces a fresh answer.
    const forced = useAccountStore.getState().refresh({ force: true });

    expect(client.me).toHaveBeenCalledTimes(1);

    rejectMe(unauthorized());
    await first;
    await forced;

    expect(client.me).toHaveBeenCalledTimes(2);
    expect(useAccountStore.getState().status).toBe('signed-in');
    expect(useAccountStore.getState().email).toBe('person@example.test');
  });

  test('refreshRemoteSites loads the list and marks it ready', async () => {
    const client = createFakeClient();
    setAccountClientGetter(() => client);

    await useAccountStore.getState().refreshRemoteSites();

    const state = useAccountStore.getState();
    expect(state.remoteSites).toEqual([remoteSite('remote-a')]);
    expect(state.remoteStatus).toBe('ready');
    expect(state.status).toBe('unknown');
  });

  test('refreshRemoteSites keeps the list when the reload fails', async () => {
    const client = createFakeClient();
    setAccountClientGetter(() => client);
    await useAccountStore.getState().refreshRemoteSites();

    client.listSites.mockRejectedValueOnce(serverError());
    await useAccountStore.getState().refreshRemoteSites();

    const state = useAccountStore.getState();
    expect(state.remoteSites).toEqual([remoteSite('remote-a')]);
    expect(state.remoteStatus).toBe('error');
  });

  test('refreshRemoteSites signs out on a 401', async () => {
    const client = createFakeClient();
    setAccountClientGetter(() => client);
    await useAccountStore.getState().refresh();

    client.listSites.mockRejectedValueOnce(unauthorized());
    await useAccountStore.getState().refreshRemoteSites();

    const state = useAccountStore.getState();
    expect(state.status).toBe('signed-out');
    expect(state.billing).toBeNull();
    expect(state.remoteSites).toBeNull();
  });

  test('markSignedOut clears the account without asking the service', async () => {
    const client = createFakeClient();
    setAccountClientGetter(() => client);
    await useAccountStore.getState().refresh();

    useAccountStore.getState().markSignedOut();

    const state = useAccountStore.getState();
    expect(state.status).toBe('signed-out');
    expect(state.email).toBeNull();
    expect(state.billing).toBeNull();
    expect(state.remoteSites).toBeNull();
    expect(state.remoteStatus).toBe('idle');
    expect(client.me).toHaveBeenCalledTimes(1);
  });

  test('signOut clears the account and the dev token and purges every cloud site', async () => {
    const client = createFakeClient();
    setAccountClientGetter(() => client);
    await useAccountStore.getState().refresh();

    await servicesSyncState.save(syncStateFor('site-a'));
    await servicesSyncState.save(syncStateFor('site-b'));
    useServicesSyncStore.getState().setStatus('site-a', { status: 'synced' });
    useServicesSyncStore.getState().setStatus('site-b', { status: 'offline' });

    // A local site's manifest, in the store `localFileSystem.service` saves to.
    await writeMetadata('siteManifests', 'site-a', { siteId: 'site-a', title: 'Local site' });

    await useAccountStore.getState().signOut();

    expect(client.signOut).toHaveBeenCalledTimes(1);
    expect(setDevTokenMock).toHaveBeenCalledWith(null);

    const state = useAccountStore.getState();
    expect(state.status).toBe('signed-out');
    expect(state.email).toBeNull();
    expect(state.billing).toBeNull();
    expect(state.remoteSites).toBeNull();
    expect(state.remoteStatus).toBe('idle');

    // Every cloud site is purged from the device, with its sync record and status.
    expect(useServicesSyncStore.getState().statuses).toEqual({});
    await expect(readMetadata('siteManifests', 'site-a')).resolves.toBeNull();
    await expect(servicesSyncState.listSiteIds()).resolves.toEqual([]);
  });

  test('a failed sign-out request throws, keeps the signed-in account and does not report success', async () => {
    const client = createFakeClient();
    setAccountClientGetter(() => client);
    await useAccountStore.getState().refresh();
    client.signOut.mockRejectedValueOnce(offline());

    await expect(useAccountStore.getState().signOut()).rejects.toMatchObject({
      name: 'ServiceError',
      code: 'offline',
    });

    const state = useAccountStore.getState();
    expect(state.status).toBe('signed-in');
    expect(state.email).toBe('person@example.test');
    expect(state.remoteSites).toEqual([remoteSite('remote-a')]);
    // The token stays because the session still exists; nothing was cleared behind the person.
    expect(setDevTokenMock).not.toHaveBeenCalled();
  });

  test('a non-service sign-out failure is reported as a connection problem', async () => {
    const client = createFakeClient();
    setAccountClientGetter(() => client);
    await useAccountStore.getState().refresh();
    client.signOut.mockRejectedValueOnce(new Error('boom'));

    const error = await useAccountStore.getState().signOut().catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(ServiceError);
    expect((error as ServiceError).code).toBe('offline');

    expect(useAccountStore.getState().status).toBe('signed-in');
    expect(setDevTokenMock).not.toHaveBeenCalled();
  });

  test('a refresh that resolves after a sign-out never restores the account', async () => {
    const client = createFakeClient();
    setAccountClientGetter(() => client);
    await useAccountStore.getState().refresh();

    let resolveMe!: (value: { id: string; email: string }) => void;
    client.me.mockImplementationOnce(
      () =>
        new Promise<{ id: string; email: string }>((resolve) => {
          resolveMe = resolve;
        }),
    );

    const refreshing = useAccountStore.getState().refresh();
    await useAccountStore.getState().signOut();

    resolveMe({ id: 'user-1', email: 'person@example.test' });
    await refreshing;
    await flushPromises();

    const state = useAccountStore.getState();
    expect(state.status).toBe('signed-out');
    expect(state.email).toBeNull();
    expect(state.billing).toBeNull();
    expect(state.remoteSites).toBeNull();
  });

  test('a refresh that resolves after markSignedOut never restores the account', async () => {
    const client = createFakeClient();
    setAccountClientGetter(() => client);
    await useAccountStore.getState().refresh();

    let resolveMe!: (value: { id: string; email: string }) => void;
    client.me.mockImplementationOnce(
      () =>
        new Promise<{ id: string; email: string }>((resolve) => {
          resolveMe = resolve;
        }),
    );

    const refreshing = useAccountStore.getState().refresh();
    useAccountStore.getState().markSignedOut();

    resolveMe({ id: 'user-1', email: 'person@example.test' });
    await refreshing;
    await flushPromises();

    const state = useAccountStore.getState();
    expect(state.status).toBe('signed-out');
    expect(state.remoteSites).toBeNull();
  });

  test('a stale refresh is discarded even when it fails', async () => {
    const client = createFakeClient();
    setAccountClientGetter(() => client);
    await useAccountStore.getState().refresh();

    let rejectMe!: (error: unknown) => void;
    client.me.mockImplementationOnce(
      () =>
        new Promise<{ id: string; email: string }>((_resolve, reject) => {
          rejectMe = reject;
        }),
    );

    const refreshing = useAccountStore.getState().refresh();
    await useAccountStore.getState().signOut();

    rejectMe(offline());
    await refreshing;
    await flushPromises();

    expect(useAccountStore.getState().status).toBe('signed-out');
  });

  test('onAccountSignedIn reports a confirmed sign-in and not a 401', async () => {
    const client = createFakeClient();
    setAccountClientGetter(() => client);
    const listener = vi.fn();
    const stop = onAccountSignedIn(listener);

    try {
      await useAccountStore.getState().refresh();
      expect(listener).toHaveBeenCalledTimes(1);

      client.me.mockRejectedValueOnce(unauthorized());
      await useAccountStore.getState().refresh();
      expect(listener).toHaveBeenCalledTimes(1);
    } finally {
      stop();
    }
  });

  test('startAccountSync runs onSignedIn after its first successful refresh and stops with it', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const client = createFakeClient();
    setAccountClientGetter(() => client);
    const onSignedIn = vi.fn();

    const stop = startAccountSync({ onSignedIn });
    await settle();
    expect(onSignedIn).toHaveBeenCalledTimes(1);

    stop();

    vi.advanceTimersByTime(ACCOUNT_REFRESH_MIN_INTERVAL_MS);
    window.dispatchEvent(new Event('focus'));
    await settle();
    expect(onSignedIn).toHaveBeenCalledTimes(1);
  });

  test('focus and online refresh at most once per 15 seconds, and stop removes both', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const client = createFakeClient();
    setAccountClientGetter(() => client);

    const stop = startAccountSync();
    await settle();
    expect(client.me).toHaveBeenCalledTimes(1);

    // Within the 15 seconds after the app-start load: ignored.
    window.dispatchEvent(new Event('focus'));
    await settle();
    expect(client.me).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(ACCOUNT_REFRESH_MIN_INTERVAL_MS);
    window.dispatchEvent(new Event('focus'));
    await settle();
    expect(client.me).toHaveBeenCalledTimes(2);

    // An `online` straight after that focus is inside the window again.
    window.dispatchEvent(new Event('online'));
    await settle();
    expect(client.me).toHaveBeenCalledTimes(2);

    vi.advanceTimersByTime(ACCOUNT_REFRESH_MIN_INTERVAL_MS);
    window.dispatchEvent(new Event('online'));
    await settle();
    expect(client.me).toHaveBeenCalledTimes(3);

    stop();
    vi.advanceTimersByTime(ACCOUNT_REFRESH_MIN_INTERVAL_MS);
    window.dispatchEvent(new Event('focus'));
    window.dispatchEvent(new Event('online'));
    await settle();
    expect(client.me).toHaveBeenCalledTimes(3);
  });
});
