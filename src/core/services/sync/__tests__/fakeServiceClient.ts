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
  PendingInvite,
  PrepareMissing,
  RemoteRevision,
  RemoteSite,
  RevisionAuthor,
  ServiceClient,
  SiteInvite,
  SiteMember,
  SiteMembers,
  SiteRole,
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
  | 'downloadBlobs'
  | 'listRevisions'
  | 'listMembers'
  | 'invite'
  | 'resendInvite'
  | 'cancelInvite'
  | 'removeMember'
  | 'leaveSite'
  | 'listInvites'
  | 'acceptInvite'
  | 'declineInvite';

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
  createdAt?: string;
  author?: RevisionAuthor | null;
}

export interface FakeAddSiteOptions {
  role?: SiteRole;
  ownerName?: string;
  ownerId?: string;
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
  addSite(name: string, options?: FakeAddSiteOptions): RemoteSite;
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

interface FakeStoredInvite extends SiteInvite {
  siteId: string;
  inviterName: string;
}

export function createFakeServiceClient(): FakeServiceClient {
  const sites = new Map<string, FakeSite>();
  const siteOwners = new Map<string, string>();
  const siteEditors = new Map<string, Set<string>>();
  const membersBySite = new Map<string, Map<string, SiteMember>>();
  const invitesById = new Map<string, FakeStoredInvite>();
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
    listRevisions: 0,
    listMembers: 0,
    invite: 0,
    resendInvite: 0,
    cancelInvite: 0,
    removeMember: 0,
    leaveSite: 0,
    listInvites: 0,
    acceptInvite: 0,
    declineInvite: 0,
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
  let inviteCounter = 0;
  let clock = 0;

  function now(): string {
    return new Date(Date.UTC(2026, 0, 1, 0, 0, clock++)).toISOString();
  }

  function roleFor(siteId: string): SiteRole {
    if (siteOwners.get(siteId) === user.id) return 'owner';
    return siteEditors.get(siteId)?.has(user.id) ? 'editor' : 'owner';
  }

  function isVisible(siteId: string): boolean {
    return siteOwners.get(siteId) === user.id || Boolean(siteEditors.get(siteId)?.has(user.id));
  }

  function siteView(site: RemoteSite): RemoteSite {
    const role = roleFor(site.id);
    const copy: RemoteSite = { ...site, role };
    if (role === 'editor' && site.ownerName) copy.ownerName = site.ownerName;
    else delete copy.ownerName;
    return copy;
  }

  function addSite(name: string, options: FakeAddSiteOptions = {}): RemoteSite {
    siteCounter += 1;
    const timestamp = now();
    const role = options.role ?? 'owner';
    const ownerId = options.ownerId ?? (role === 'editor' ? 'fake-owner' : user.id);
    const ownerName = options.ownerName ?? (role === 'editor' ? 'Site owner' : undefined);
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
      role: 'owner',
      ...(ownerName ? { ownerName } : {}),
    };
    sites.set(site.id, { site, revisions: [] });
    siteOwners.set(site.id, ownerId);
    if (role === 'editor') {
      siteEditors.set(site.id, new Set([user.id]));
      const member: SiteMember = {
        userId: user.id,
        name: user.email.split('@')[0] || user.id,
        email: user.email,
        addedAt: timestamp,
      };
      membersBySite.set(site.id, new Map([[member.userId, member]]));
    }
    return siteView(site);
  }

  function siteMembers(siteId: string): Map<string, SiteMember> {
    let members = membersBySite.get(siteId);
    if (!members) {
      members = new Map();
      membersBySite.set(siteId, members);
    }
    return members;
  }

  function siteInvites(siteId: string): FakeStoredInvite[] {
    return [...invitesById.values()].filter((invite) => invite.siteId === siteId);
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
          .filter((entry) => isVisible(entry.site.id))
          .map((entry) => siteView(entry.site)),
      );
    },

    createSite(name, slug) {
      return invoke('createSite', [name, slug], () => {
        siteCreations.push(slug === undefined ? { name } : { name, slug });
        return addSite(name);
      });
    },

    getSite(id) {
      return invoke('getSite', [id], () => siteView(findSite(id).site));
    },

    setSiteOnline(id, online) {
      return invoke('setSiteOnline', [id, online], () => {
        const entry = findSite(id);
        entry.site.online = online;
        entry.site.onlineAt = online ? now() : null;
        return siteView(entry.site);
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

        const created = now();
        const revision = (site.site.currentRevision ?? 0) + 1;
        site.revisions.push({
          number: revision,
          trees: cloneTrees(input.trees),
          message: input.message,
          createdAt: created,
          author: null,
        });
        site.site = { ...site.site, currentRevision: revision, updatedAt: created };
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

    listRevisions(siteId) {
      return invoke('listRevisions', [siteId], (): RemoteRevision[] => {
        const entry = findSite(siteId);
        return [...entry.revisions]
          .sort((left, right) => right.number - left.number)
          .map((revision) => ({
            number: revision.number,
            parent: revision.number > 1 ? revision.number - 1 : null,
            message: revision.message ?? null,
            fileCount: countTreeFiles(revision.trees),
            totalBytes: treeIndexes(revision.trees).reduce(
              (total, index) =>
                total + Object.values(index).reduce((sum, file) => sum + file.size, 0),
              0,
            ),
            hasBuilt: Boolean(revision.trees.built),
            live: revision.number === entry.site.liveRevision,
            createdAt: revision.createdAt ?? entry.site.updatedAt,
            author: revision.author ?? null,
          }));
      });
    },

    listMembers(siteId) {
      return invoke('listMembers', [siteId], (): SiteMembers => {
        findSite(siteId);
        return {
          editors: [...siteMembers(siteId).values()].map((member) => ({ ...member })),
          invites: siteInvites(siteId)
            .sort((left, right) => left.sentAt.localeCompare(right.sentAt))
            .map(({ id, email, sentAt, expiresAt }) => ({ id, email, sentAt, expiresAt })),
          limit: 3,
        };
      });
    },

    invite(siteId, email) {
      return invoke('invite', [siteId, email], () => {
        const entry = findSite(siteId);
        inviteCounter += 1;
        const sentAt = now();
        const expiresAt = new Date(Date.parse(sentAt) + 14 * 24 * 60 * 60 * 1000).toISOString();
        const stored: FakeStoredInvite = {
          id: `fake-invite-${inviteCounter}`,
          siteId,
          email: email.trim().toLowerCase(),
          sentAt,
          expiresAt,
          inviterName: siteOwners.get(siteId) === user.id ? user.email.split('@')[0] : 'Site owner',
        };
        invitesById.set(stored.id, stored);
        void entry;
        return {
          id: stored.id,
          email: stored.email,
          sentAt: stored.sentAt,
          expiresAt: stored.expiresAt,
        };
      });
    },

    resendInvite(siteId, inviteId) {
      return invoke('resendInvite', [siteId, inviteId], () => {
        findSite(siteId);
        const invite = invitesById.get(inviteId);
        if (!invite || invite.siteId !== siteId) throw new ServiceError('not_found', 404);
        invite.sentAt = now();
        invite.expiresAt = new Date(Date.parse(invite.sentAt) + 14 * 24 * 60 * 60 * 1000).toISOString();
      });
    },

    cancelInvite(siteId, inviteId) {
      return invoke('cancelInvite', [siteId, inviteId], () => {
        findSite(siteId);
        const invite = invitesById.get(inviteId);
        if (!invite || invite.siteId !== siteId) throw new ServiceError('not_found', 404);
        invitesById.delete(inviteId);
      });
    },

    removeMember(siteId, userId) {
      return invoke('removeMember', [siteId, userId], () => {
        findSite(siteId);
        const members = siteMembers(siteId);
        if (!members.has(userId)) throw new ServiceError('not_found', 404);
        members.delete(userId);
        siteEditors.get(siteId)?.delete(userId);
      });
    },

    leaveSite(siteId) {
      return invoke('leaveSite', [siteId], () => {
        findSite(siteId);
        const members = siteMembers(siteId);
        if (!members.has(user.id)) throw new ServiceError('not_found', 404);
        members.delete(user.id);
        siteEditors.get(siteId)?.delete(user.id);
      });
    },

    listInvites() {
      return invoke('listInvites', [], (): PendingInvite[] => {
        const email = user.email.trim().toLowerCase();
        return [...invitesById.values()]
          .filter((invite) => invite.email === email)
          .map((invite) => ({
            id: invite.id,
            siteName: sites.get(invite.siteId)?.site.name ?? '',
            inviterName: invite.inviterName,
            expiresAt: invite.expiresAt,
          }));
      });
    },

    acceptInvite(inviteId) {
      return invoke('acceptInvite', [inviteId], () => {
        const invite = invitesById.get(inviteId);
        if (!invite) throw new ServiceError('not_found', 404);
        if (invite.email !== user.email.trim().toLowerCase()) {
          throw new ServiceError('not_found', 404);
        }
        if (Date.parse(invite.expiresAt) <= Date.parse(now())) {
          throw new ServiceError('invite_expired', 410);
        }
        const site = findSite(invite.siteId);
        const member: SiteMember = {
          userId: user.id,
          name: user.email.split('@')[0] || user.id,
          email: user.email,
          addedAt: now(),
        };
        siteMembers(invite.siteId).set(member.userId, member);
        let editors = siteEditors.get(invite.siteId);
        if (!editors) {
          editors = new Set();
          siteEditors.set(invite.siteId, editors);
        }
        editors.add(user.id);
        invitesById.delete(inviteId);
        return siteView(site.site);
      });
    },

    declineInvite(inviteId) {
      return invoke('declineInvite', [inviteId], () => {
        if (!invitesById.has(inviteId)) throw new ServiceError('not_found', 404);
        invitesById.delete(inviteId);
      });
    },
  };
}
