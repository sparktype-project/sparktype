/**
 * In-memory `ServiceClient` for tests.
 *
 * Keeps blobs by SHA-256 hex, one manifest per revision and a current revision per site, and
 * enforces compare-and-set on `prepare`/`commit` the way the real service does. A test can:
 * - read `calls` (one counter per service method) and `uploadedHashes` (every hash handed to
 *   `uploadBlob`, in order);
 * - seed, inspect or remove blob bytes with `putBlob`, `hasBlob` and `removeBlob`;
 * - read revisions with `getRevision` and `revisionCount`, and create a remote site with
 *   `addSite`;
 * - inject a failure per method through `failures`, e.g.
 *   `fake.failures.commit = () => { throw new ServiceError('missing_blobs'); }`. The failure
 *   runs after the call is counted and before the in-memory implementation.
 *
 * Ids and timestamps are deterministic so runs do not depend on the clock.
 */
import { ServiceError } from '../serviceClient';
import { AuthError } from '../authClient';
import type { AccountExport, AuthAccount } from '../authClient';
import type {
  BillingSummary,
  PrepareMissing,
  RemoteSite,
  ServiceClient,
  SlugCheck,
  Trees,
} from '../serviceClient';
import type { TreeIndex } from '../types';

/** Mirrors the service's 5000-file push limit. */
const MAX_FILES_PER_PUSH = 5000;

export type FakeServiceMethod =
  | 'me'
  | 'listSites'
  | 'createSite'
  | 'getSite'
  | 'deleteSite'
  | 'setSiteOnline'
  | 'getBilling'
  | 'startCheckout'
  | 'openPortal'
  | 'checkSlug'
  | 'signOut'
  | 'getAccount'
  | 'acceptTerms'
  | 'setMarketing'
  | 'requestExport'
  | 'getExport'
  | 'deleteAccount'
  | 'restoreAccount'
  | 'prepare'
  | 'uploadBlob'
  | 'commit'
  | 'getManifest'
  | 'downloadBlobs';

/** The billing view a fake answers when a test has not set its own. */
export function defaultBillingSummary(): BillingSummary {
  return {
    enforced: false,
    state: 'none',
    via: 'none',
    plan: 'cloud',
    limits: { maxSites: 10, maxStorageBytes: 5 * 1024 ** 3, maxCustomDomains: 3 },
    graceUntil: null,
    currentPeriodEnd: null,
    canceledAt: null,
    usage: { storageBytes: 0, siteCount: 0 },
  };
}

export interface FakeRevision {
  number: number;
  trees: Trees;
  message?: string;
}

export interface FakeSite {
  site: RemoteSite;
  revisions: FakeRevision[];
}

export interface FakeServiceClient extends ServiceClient {
  calls: Record<FakeServiceMethod, number>;
  uploadedHashes: string[];
  failures: Partial<Record<FakeServiceMethod, (...args: unknown[]) => void | Promise<void>>>;
  sites: Map<string, FakeSite>;
  /** The summary `getBilling` answers with; replace it to drive billing tests. */
  billing: BillingSummary;
  checkoutUrl: string;
  portalUrl: string;
  /** The `returnTo` from the most recent `startCheckout`, or null. */
  readonly lastCheckoutReturnTo: string | null;
  /** Seeded answers for `checkSlug`, consulted before `slugCallback`. */
  readonly slugAvailability: Map<string, SlugCheck>;
  /** Answers `checkSlug` for slugs missing from `slugAvailability`, when set. */
  slugCallback: ((slug: string) => SlugCheck | Promise<SlugCheck>) | null;
  /** Every slug passed to `checkSlug`, in order. */
  readonly slugChecks: string[];
  /** Every argument set passed to `createSite`, in order. */
  readonly siteCreations: Array<{ name: string; slug?: string }>;
  /** The account `me` answers with; sites created while it is set belong to it, and `listSites` shows only its own. */
  user: { id: string; email: string };
  /** The summary `getAccount` answers with; change its fields to drive terms and marketing tests. */
  readonly account: AuthAccount;
  /** Every version handed to `acceptTerms`, in order. */
  readonly acceptedTermsVersions: string[];
  /** Every value handed to `setMarketing`, in order. */
  readonly marketingChanges: boolean[];
  /** The latest export the account endpoints report; `requestExport` starts one. */
  exportState: AccountExport | null;
  /** The purge date `deleteAccount` answers with. */
  purgeAt: string;
  /** Whether the next `restoreAccount` behaves like a used or expired token. */
  restoreGone: boolean;
  /** Every address handed to `deleteAccount`, in order. */
  readonly deleteConfirmations: string[];
  /** Every token handed to `restoreAccount`, in order. */
  readonly restoreTokens: string[];
  /** Whether `signOut` has been called. */
  readonly signedOut: boolean;
  /** Whether the account has been deleted, and its sessions revoked. */
  readonly deleted: boolean;
  /** The summary `GET /v1/account` answers with. */
  getAccount(): Promise<AuthAccount>;
  /** Records the version as accepted, the way the service does. */
  acceptTerms(version: string): Promise<void>;
  /** Records the choice, the way the service does. */
  setMarketing(subscribed: boolean): Promise<void>;
  /** Starts an export in the `requested` state and returns it. */
  requestExport(): Promise<AccountExport>;
  /** The latest export, or null when none was requested. */
  getExport(): Promise<AccountExport | null>;
  /** Deletes the account, revoking its sessions, when the address matches. */
  deleteAccount(
    confirmEmail: string,
  ): Promise<{ status: 'locked' | 'already_pending'; purgeAt: string | null }>;
  /** Redeems a restore token; `restoreGone` makes it answer like a used link. */
  restoreAccount(token: string): Promise<void>;
  /** Creates a remote site with no revisions and returns it. */
  addSite(name: string): RemoteSite;
  /** Stores blob bytes as if they had been uploaded. */
  putBlob(hash: string, bytes: Uint8Array): void;
  hasBlob(hash: string): boolean;
  /** Drops a stored blob, e.g. to simulate lost or wrong-size uploads. */
  removeBlob(hash: string): void;
  /** The stored manifest for a revision, or `null` when it does not exist. */
  getRevision(siteId: string, revision: number): Trees | null;
  revisionCount(siteId: string): number;
}

function cloneIndex(index: TreeIndex): TreeIndex {
  const copy: TreeIndex = {};
  for (const [path, entry] of Object.entries(index)) {
    copy[path] = { hash: entry.hash, size: entry.size };
  }
  return copy;
}

function cloneTrees(trees: Trees): Trees {
  return trees.built
    ? { source: cloneIndex(trees.source), built: cloneIndex(trees.built) }
    : { source: cloneIndex(trees.source) };
}

function treeIndexes(trees: Trees): TreeIndex[] {
  return trees.built ? [trees.source, trees.built] : [trees.source];
}

function countTreeFiles(trees: Trees): number {
  return treeIndexes(trees).reduce((total, index) => total + Object.keys(index).length, 0);
}

function treeHashes(trees: Trees): string[] {
  const hashes: string[] = [];
  for (const index of treeIndexes(trees)) {
    for (const entry of Object.values(index)) {
      hashes.push(entry.hash);
    }
  }
  return hashes;
}

export function createFakeServiceClient(): FakeServiceClient {
  const sites = new Map<string, FakeSite>();
  const siteOwners = new Map<string, string>();
  let user = { id: 'fake-user', email: 'person@example.test' };
  const blobs = new Map<string, Uint8Array>();
  const calls: Record<FakeServiceMethod, number> = {
    me: 0,
    listSites: 0,
    createSite: 0,
    getSite: 0,
    deleteSite: 0,
    setSiteOnline: 0,
    getBilling: 0,
    startCheckout: 0,
    openPortal: 0,
    checkSlug: 0,
    signOut: 0,
    getAccount: 0,
    acceptTerms: 0,
    setMarketing: 0,
    requestExport: 0,
    getExport: 0,
    deleteAccount: 0,
    restoreAccount: 0,
    prepare: 0,
    uploadBlob: 0,
    commit: 0,
    getManifest: 0,
    downloadBlobs: 0,
  };
  const uploadedHashes: string[] = [];
  const failures: FakeServiceClient['failures'] = {};
  const slugAvailability = new Map<string, SlugCheck>();
  const slugChecks: string[] = [];
  const siteCreations: Array<{ name: string; slug?: string }> = [];
  const acceptedTermsVersions: string[] = [];
  const marketingChanges: boolean[] = [];
  const account: AuthAccount = {
    email: 'person@example.test',
    name: 'Person',
    emailVerified: true,
    hasPassword: true,
    recentSignIn: true,
    termsAccepted: true,
    termsVersion: '2026-12-13',
    marketingSubscribed: false,
  };

  let billing = defaultBillingSummary();
  let checkoutUrl = 'https://checkout.fake.invalid/session';
  let portalUrl = 'https://portal.fake.invalid/session';
  let lastCheckoutReturnTo: string | null = null;
  let slugCallback: FakeServiceClient['slugCallback'] = null;
  let signedOut = false;
  let exportState: AccountExport | null = null;
  let purgeAt = '2026-12-28T00:00:00.000Z';
  let restoreGone = false;
  let deleted = false;
  let exportCounter = 0;
  const deleteConfirmations: string[] = [];
  const restoreTokens: string[] = [];

  let siteCounter = 0;
  let clock = 0;

  function now(): string {
    return new Date(Date.UTC(2026, 0, 1, 0, 0, clock++)).toISOString();
  }

  function addSite(name: string): RemoteSite {
    siteCounter += 1;
    const timestamp = now();
    const site: RemoteSite = {
      id: `fake-site-${siteCounter}`,
      name,
      slug: `fake-site-${siteCounter}`,
      currentRevision: null,
      liveRevision: null,
      createdAt: timestamp,
      updatedAt: timestamp,
      url: `https://fake-site-${siteCounter}.sparktype.site`,
      online: false,
      onlineAt: null,
    };
    sites.set(site.id, { site, revisions: [] });
    siteOwners.set(site.id, user.id);
    return { ...site };
  }

  function findSite(siteId: string): FakeSite {
    const site = sites.get(siteId);
    if (!site) throw new ServiceError('not_found', 404);
    return site;
  }

  function findRevision(siteId: string, revision: number): FakeRevision {
    const site = findSite(siteId);
    const found = site.revisions.find((entry) => entry.number === revision);
    if (!found) throw new ServiceError('not_found', 404);
    return found;
  }

  function assertBase(site: FakeSite, baseRevision: number | null): void {
    if (baseRevision !== site.site.currentRevision) {
      throw new ServiceError('stale', 409);
    }
  }

  function assertWithinFileLimit(trees: Trees): void {
    if (countTreeFiles(trees) > MAX_FILES_PER_PUSH) {
      throw new ServiceError('too_large', 413);
    }
  }

  async function invoke<T>(
    method: FakeServiceMethod,
    args: unknown[],
    run: () => Promise<T> | T,
  ): Promise<T> {
    calls[method] += 1;
    const failure = failures[method];
    if (failure) await failure(...args);
    return run();
  }

  return {
    sites,
    calls,
    uploadedHashes,
    failures,
    get billing() {
      return billing;
    },
    set billing(next: BillingSummary) {
      billing = next;
    },
    get checkoutUrl() {
      return checkoutUrl;
    },
    set checkoutUrl(next: string) {
      checkoutUrl = next;
    },
    get portalUrl() {
      return portalUrl;
    },
    set portalUrl(next: string) {
      portalUrl = next;
    },
    get lastCheckoutReturnTo() {
      return lastCheckoutReturnTo;
    },
    slugAvailability,
    get slugCallback() {
      return slugCallback;
    },
    set slugCallback(next: FakeServiceClient['slugCallback']) {
      slugCallback = next;
    },
    slugChecks,
    siteCreations,
    account,
    acceptedTermsVersions,
    marketingChanges,
    get exportState() {
      return exportState;
    },
    set exportState(next: AccountExport | null) {
      exportState = next;
    },
    get purgeAt() {
      return purgeAt;
    },
    set purgeAt(next: string) {
      purgeAt = next;
    },
    get restoreGone() {
      return restoreGone;
    },
    set restoreGone(next: boolean) {
      restoreGone = next;
    },
    deleteConfirmations,
    restoreTokens,
    get deleted() {
      return deleted;
    },
    get user() {
      return user;
    },
    set user(next) {
      user = next;
    },
    get signedOut() {
      return signedOut;
    },
    addSite,
    putBlob(hash, bytes) {
      blobs.set(hash, new Uint8Array(bytes));
    },
    hasBlob(hash) {
      return blobs.has(hash);
    },
    removeBlob(hash) {
      blobs.delete(hash);
    },
    getRevision(siteId, revision) {
      try {
        return cloneTrees(findRevision(siteId, revision).trees);
      } catch {
        return null;
      }
    },
    revisionCount(siteId) {
      return sites.get(siteId)?.revisions.length ?? 0;
    },

    me() {
      return invoke('me', [], () => ({ ...user }));
    },

    listSites() {
      return invoke('listSites', [], () =>
        [...sites.values()]
          .filter((entry) => siteOwners.get(entry.site.id) === user.id)
          .map((entry) => ({ ...entry.site })),
      );
    },

    createSite(name, slug) {
      return invoke('createSite', [name, slug], () => {
        siteCreations.push(slug === undefined ? { name } : { name, slug });
        return addSite(name);
      });
    },

    getSite(id) {
      return invoke('getSite', [id], () => ({ ...findSite(id).site }));
    },

    setSiteOnline(id, online) {
      return invoke('setSiteOnline', [id, online], () => {
        const entry = findSite(id);
        entry.site.online = online;
        entry.site.onlineAt = online ? now() : null;
        return { ...entry.site };
      });
    },

    deleteSite(id) {
      return invoke('deleteSite', [id], () => {
        findSite(id);
        sites.delete(id);
      });
    },

    getBilling() {
      return invoke('getBilling', [], () => {
        const summary = billing;
        return { ...summary, limits: { ...summary.limits }, usage: { ...summary.usage } };
      });
    },

    startCheckout(options) {
      return invoke('startCheckout', [options], () => {
        lastCheckoutReturnTo = options?.returnTo ?? null;
        return { url: checkoutUrl };
      });
    },

    openPortal() {
      return invoke('openPortal', [], () => ({ url: portalUrl }));
    },

    async checkSlug(slug) {
      return invoke('checkSlug', [slug], async () => {
        slugChecks.push(slug);
        const seeded = slugAvailability.get(slug);
        if (seeded) return { ...seeded };
        if (slugCallback) return slugCallback(slug);
        return { available: true };
      });
    },

    signOut() {
      return invoke('signOut', [], () => {
        signedOut = true;
      });
    },

    getAccount() {
      return invoke('getAccount', [], () => ({ ...account }));
    },

    acceptTerms(version) {
      return invoke('acceptTerms', [version], () => {
        acceptedTermsVersions.push(version);
        account.termsAccepted = true;
        account.termsVersion = version;
      });
    },

    setMarketing(subscribed) {
      return invoke('setMarketing', [subscribed], () => {
        marketingChanges.push(subscribed);
        account.marketingSubscribed = subscribed;
      });
    },

    requestExport() {
      return invoke('requestExport', [], () => {
        exportCounter += 1;
        exportState = {
          id: `fake-export-${exportCounter}`,
          state: 'requested',
          readyAt: null,
          expiresAt: null,
          failureReason: null,
        };
        return { ...exportState };
      });
    },

    getExport() {
      return invoke('getExport', [], () => (exportState === null ? null : { ...exportState }));
    },

    deleteAccount(confirmEmail) {
      return invoke('deleteAccount', [confirmEmail], () => {
        deleteConfirmations.push(confirmEmail);
        if (confirmEmail.trim().toLowerCase() !== account.email.trim().toLowerCase()) {
          throw new AuthError('invalid', 422, { message: 'Type the address this account uses' });
        }
        deleted = true;
        // The service revokes every session, so nothing on this device may still act as signed in.
        signedOut = true;
        return { status: 'locked' as const, purgeAt };
      });
    },

    restoreAccount(token) {
      return invoke('restoreAccount', [token], () => {
        restoreTokens.push(token);
        if (restoreGone) throw new AuthError('restore_gone', 410);
      });
    },

    prepare(siteId, input) {
      return invoke('prepare', [siteId, input], () => {
        const site = findSite(siteId);
        assertBase(site, input.baseRevision);
        assertWithinFileLimit(input.trees);

        const missingByHash = new Map<string, number>();
        for (const index of treeIndexes(input.trees)) {
          for (const entry of Object.values(index)) {
            if (!blobs.has(entry.hash) && !missingByHash.has(entry.hash)) {
              missingByHash.set(entry.hash, entry.size);
            }
          }
        }

        const missing: PrepareMissing[] = [...missingByHash.entries()]
          .sort(([left], [right]) => left.localeCompare(right))
          .map(([hash, size]) => ({
            hash,
            size,
            uploadUrl: `https://upload.fake.invalid/${hash}`,
            headers: { 'x-amz-checksum-sha256': hash },
          }));
        return missing;
      });
    },

    uploadBlob(missing, bytes) {
      return invoke('uploadBlob', [missing, bytes], () => {
        uploadedHashes.push(missing.hash);
        blobs.set(missing.hash, new Uint8Array(bytes));
      });
    },

    commit(siteId, input) {
      return invoke('commit', [siteId, input], () => {
        const site = findSite(siteId);
        assertBase(site, input.baseRevision);
        assertWithinFileLimit(input.trees);

        for (const hash of treeHashes(input.trees)) {
          if (!blobs.has(hash)) throw new ServiceError('missing_blobs', 422);
        }

        const revision = (site.site.currentRevision ?? 0) + 1;
        site.revisions.push({ number: revision, trees: cloneTrees(input.trees), message: input.message });
        site.site = { ...site.site, currentRevision: revision, updatedAt: now() };
        return { revision, idempotent: false };
      });
    },

    getManifest(siteId, revision) {
      return invoke('getManifest', [siteId, revision], () =>
        cloneTrees(findRevision(siteId, revision).trees),
      );
    },

    downloadBlobs(siteId, revision, hashes) {
      return invoke('downloadBlobs', [siteId, revision, hashes], () => {
        const allowed = new Set(treeHashes(findRevision(siteId, revision).trees));
        const result = new Map<string, Uint8Array>();

        for (const hash of new Set(hashes)) {
          const bytes = blobs.get(hash);
          if (allowed.has(hash) && bytes) {
            result.set(hash, new Uint8Array(bytes));
          }
        }

        return result;
      });
    },
  };
}
