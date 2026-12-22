/**
 * Typed client for the Sparktype Services API.
 *
 * Every API request carries cookies (`credentials: "include"`) and, when a
 * development token is available, a `Bearer` token. Presigned object-store
 * requests carry neither: uploads send exactly the headers the service
 * returned and downloads send nothing but the request itself.
 *
 * Errors are mapped to a `ServiceError` with a fixed message per code. The one
 * exception is the plain `message` field of a services API JSON error, which is
 * written for the person; presigned URLs and tokens never appear there, so they
 * can never leak through an error message.
 */
import { sha256Hex } from './hash';
import { isSafeNavigationUrl } from './safeUrl';
import type { TreeIndex } from './types';

export type SiteRole = 'owner' | 'editor';

export type ServiceErrorCode =
  | 'stale'
  | 'missing_blobs'
  | 'too_large'
  | 'upload_limit'
  | 'unauthorized'
  | 'not_found'
  | 'invalid'
  | 'server'
  | 'offline'
  | 'payment_required'
  | 'site_limit_reached'
  | 'suspended'
  | 'forbidden'
  | 'slug_taken'
  | 'slug_invalid'
  | 'not_ready'
  | 'email_not_verified'
  | 'terms_not_accepted'
  | 'owner_only'
  | 'owner_unavailable'
  | 'cloud_sites_not_allowed'
  | 'already_member'
  | 'already_invited'
  | 'editor_limit'
  | 'invite_limit'
  | 'resend_too_soon'
  | 'mail_failed'
  | 'invite_expired';

const ERROR_MESSAGES: Record<ServiceErrorCode, string> = {
  stale: 'The site changed on another device. Syncing again should fix it.',
  missing_blobs: 'Some files did not upload correctly.',
  too_large: 'This change is too large to sync.',
  upload_limit:
    'These changes are too large to upload at once. Editors can upload up to 500 MB of new files at a time.',
  unauthorized: 'You are signed out of Sparktype Services.',
  not_found: 'This site no longer exists in Sparktype Services.',
  invalid: 'Sparktype Services rejected the request.',
  server: 'Sparktype Services had a problem. Try again.',
  offline: 'You are offline.',
  payment_required: 'A Sparktype Cloud subscription is needed to do that.',
  site_limit_reached: 'This plan has no room for another site. Delete one to create another.',
  suspended: 'This account or site is suspended in Sparktype Services.',
  forbidden: 'You do not have access to do that in Sparktype Services.',
  slug_taken: 'That address is already taken. Try another one.',
  slug_invalid: 'That address cannot be used.',
  not_ready: 'The site is not ready to go online yet. Try again in a minute.',
  email_not_verified: 'Verify your email to continue.',
  terms_not_accepted: 'Accept the terms to use Sparktype Cloud.',
  owner_only: 'Only the site owner can do that.',
  owner_unavailable: "Changes can't be published right now. Contact the site owner",
  cloud_sites_not_allowed: "Cloud sites aren't available on this account yet.",
  already_member: 'That person is already an editor on this site.',
  already_invited: 'That person has already been invited to this site.',
  editor_limit: 'This site already has the most editors it can have.',
  invite_limit: 'This account has sent as many invitations as it can today.',
  resend_too_soon: 'Wait a minute before resending that invitation.',
  mail_failed: "The invitation couldn't be sent. Try again.",
  invite_expired: 'This invitation has expired.',
};

export class ServiceError extends Error {
  readonly code: ServiceErrorCode;
  readonly status?: number;
  /** The service's own suggested free address, when a slug is taken. */
  readonly suggestion?: string;

  constructor(
    code: ServiceErrorCode,
    status?: number,
    details: { message?: string; suggestion?: string } = {},
  ) {
    const message = details.message?.trim() ? details.message : ERROR_MESSAGES[code];
    super(message);
    this.name = 'ServiceError';
    this.code = code;
    this.status = status;
    if (details.suggestion !== undefined) this.suggestion = details.suggestion;
  }
}

/** The billing view from `GET /v1/billing`, shaped exactly as the services route sends it. */
export interface BillingSummary {
  enforced: boolean;
  state: 'none' | 'active' | 'past_due' | 'suspended' | 'canceled';
  via: 'subscription' | 'comp' | 'none';
  plan: string;
  limits: {
    maxSites: number;
    maxStorageBytes: number;
    maxCustomDomains: number;
    [key: string]: unknown;
  };
  graceUntil: string | null;
  currentPeriodEnd: string | null;
  canceledAt: string | null;
  usage: { storageBytes: number; siteCount: number; [key: string]: unknown };
}

export type SlugUnavailableReason = 'invalid' | 'reserved' | 'too_short' | 'taken';

/** The answer from `GET /v1/slugs/:slug`. */
export interface SlugCheck {
  available: boolean;
  reason?: SlugUnavailableReason;
  suggestion?: string;
}

export interface RemoteSite {
  id: string;
  name: string;
  /** The address label, without a protocol or the cloud domain. */
  slug: string;
  currentRevision: number | null;
  /** The revision being served now; `null` until the first publish goes live. */
  liveRevision: number | null;
  createdAt: string;
  updatedAt: string;
  /** The site's public URL, custom domain included when one is set. */
  url: string;
  /** Whether the owner has the site online. New sites start offline. */
  online: boolean;
  /** When the site last went online, or `null` while it is offline. */
  onlineAt: string | null;
  /** Whether the signed-in account owns the site or edits it as a member. */
  role: SiteRole;
  /** The owner's display name, sent for shared sites. */
  ownerName?: string;
}

export interface RevisionAuthor {
  name: string;
  isYou: boolean;
}

export interface RemoteRevision {
  number: number;
  parent: number | null;
  message: string | null;
  fileCount: number;
  totalBytes: number;
  hasBuilt: boolean;
  live: boolean;
  createdAt: string;
  /** Who pushed this revision; `null` for revisions written before authorship was recorded. */
  author: RevisionAuthor | null;
}

export interface SiteMember {
  userId: string;
  name: string;
  email: string;
  addedAt: string;
}

export interface SiteInvite {
  id: string;
  email: string;
  sentAt: string;
  expiresAt: string;
}

export interface SiteMembers {
  editors: SiteMember[];
  invites: SiteInvite[];
  limit: number;
}

export interface PendingInvite {
  id: string;
  siteName: string;
  inviterName: string;
  expiresAt: string;
}

export interface PrepareMissing {
  hash: string;
  size: number;
  uploadUrl: string;
  headers: Record<string, string>;
}

export interface Trees {
  source: TreeIndex;
  built?: TreeIndex;
}

export interface ServiceClient {
  me(): Promise<{ id: string; email: string }>;
  listSites(): Promise<RemoteSite[]>;
  createSite(name: string, slug?: string): Promise<RemoteSite>;
  getSite(id: string): Promise<RemoteSite>;
  /** Takes a site online or offline. Offline is never refused; online needs a live revision. */
  setSiteOnline(id: string, online: boolean): Promise<RemoteSite>;
  deleteSite(id: string): Promise<void>;
  getBilling(): Promise<BillingSummary>;
  /** Starts a Stripe checkout. `returnTo` is where the browser comes back to afterwards. */
  startCheckout(options?: { returnTo?: string }): Promise<{ url: string }>;
  openPortal(): Promise<{ url: string }>;
  checkSlug(slug: string): Promise<SlugCheck>;
  signOut(): Promise<void>;
  prepare(
    siteId: string,
    input: { baseRevision: number | null; trees: Trees },
  ): Promise<PrepareMissing[]>;
  uploadBlob(missing: PrepareMissing, bytes: Uint8Array): Promise<void>;
  commit(
    siteId: string,
    input: { baseRevision: number | null; trees: Trees; message?: string },
  ): Promise<{ revision: number; idempotent: boolean }>;
  getManifest(siteId: string, revision: number): Promise<Trees>;
  downloadBlobs(
    siteId: string,
    revision: number,
    hashes: string[],
  ): Promise<Map<string, Uint8Array>>;
  listRevisions(siteId: string): Promise<RemoteRevision[]>;
  listMembers(siteId: string): Promise<SiteMembers>;
  /** Invites an address to edit the site. The response never says whether it has an account. */
  invite(siteId: string, email: string): Promise<SiteInvite>;
  resendInvite(siteId: string, inviteId: string): Promise<void>;
  cancelInvite(siteId: string, inviteId: string): Promise<void>;
  removeMember(siteId: string, userId: string): Promise<void>;
  leaveSite(siteId: string): Promise<void>;
  /** Pending invitations addressed to the signed-in account. */
  listInvites(): Promise<PendingInvite[]>;
  acceptInvite(inviteId: string): Promise<RemoteSite>;
  declineInvite(inviteId: string): Promise<void>;
}

export const DEFAULT_SERVICE_URL = 'https://api.sparktype.org';

const API_PREFIX = '/v1';
const DOWNLOAD_BATCH_SIZE = 500;

function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

async function readJson(response: Response): Promise<unknown> {
  try {
    const text = await response.text();
    if (!text.trim()) return undefined;
    return JSON.parse(text) as unknown;
  } catch {
    // A non-JSON or empty body is not a parse error we want to surface.
    return undefined;
  }
}

export function createServiceClient(options: {
  baseUrl: string;
  getToken?: () => string | null;
  fetchImpl?: typeof fetch;
}): ServiceClient {
  const baseUrl = options.baseUrl.replace(/\/+$/, '');
  const getToken = options.getToken;
  const fetchImpl: typeof fetch =
    options.fetchImpl ?? ((input, init) => globalThis.fetch(input, init));

  function apiHeaders(hasBody: boolean): Record<string, string> {
    const headers: Record<string, string> = {};
    const token = getToken?.() ?? null;
    if (token) headers.Authorization = `Bearer ${token}`;
    if (hasBody) headers['Content-Type'] = 'application/json';
    return headers;
  }

  async function errorFromResponse(response: Response): Promise<ServiceError> {
    const status = response.status;
    const withCode =
      status === 400 ||
      status === 402 ||
      status === 403 ||
      status === 409 ||
      status === 410 ||
      status === 422 ||
      status === 429 ||
      status === 502;

    if (withCode) {
      const body = asRecord(await readJson(response));
      const code = typeof body?.error === 'string' ? body.error : undefined;
      const message =
        typeof body?.message === 'string' && body.message.trim() ? body.message : undefined;

      if (status === 400) return new ServiceError('invalid', status);
      if (status === 402) {
        return code === 'site_limit_reached'
          ? new ServiceError('site_limit_reached', status, { message })
          : new ServiceError('payment_required', status, { message });
      }
      if (status === 403) {
        if (code === 'email_not_verified') return new ServiceError('email_not_verified', status);
        if (code === 'terms_not_accepted') {
          // The refusal itself is all this layer says: only the cloud action the person started
          // may open the terms dialog, and only that layer knows it was theirs (see termsGate).
          return new ServiceError('terms_not_accepted', status);
        }
        if (code === 'owner_only') return new ServiceError('owner_only', status);
        if (code === 'owner_unavailable') return new ServiceError('owner_unavailable', status);
        if (code === 'cloud_sites_not_allowed') {
          return new ServiceError('cloud_sites_not_allowed', status);
        }
        return code === 'account_suspended' || code === 'site_suspended'
          ? new ServiceError('suspended', status, { message })
          : new ServiceError('forbidden', status);
      }
      if (status === 409) {
        if (code === 'not_ready') return new ServiceError('not_ready', status, { message });
        if (code === 'already_member') return new ServiceError('already_member', status);
        if (code === 'already_invited') return new ServiceError('already_invited', status);
        if (code === 'editor_limit') return new ServiceError('editor_limit', status);
        if (code !== 'slug_taken') return new ServiceError('stale', status);
        const suggestion =
          typeof body?.suggestion === 'string' && body.suggestion ? body.suggestion : undefined;
        return new ServiceError('slug_taken', status, { message, suggestion });
      }
      if (status === 410) {
        return code === 'invite_expired'
          ? new ServiceError('invite_expired', status)
          : new ServiceError('invalid', status);
      }
      if (status === 429) {
        if (code === 'invite_limit') return new ServiceError('invite_limit', status);
        if (code === 'resend_too_soon') return new ServiceError('resend_too_soon', status);
        return new ServiceError('invalid', status);
      }
      if (status === 502) {
        return code === 'mail_failed'
          ? new ServiceError('mail_failed', status)
          : new ServiceError('server', status);
      }
      if (code === 'missing_blobs') return new ServiceError('missing_blobs', status);
      if (code === 'slug_invalid') return new ServiceError('slug_invalid', status, { message });
      return new ServiceError('invalid', status);
    }
    if (status === 413) {
      const body = asRecord(await readJson(response));
      return body?.error === 'upload_limit'
        ? new ServiceError('upload_limit', status)
        : new ServiceError('too_large', status);
    }
    if (status === 401) return new ServiceError('unauthorized', status);
    if (status === 404) return new ServiceError('not_found', status);
    if (status >= 500) return new ServiceError('server', status);
    return new ServiceError('invalid', status);
  }

  /**
   * A link the editor will follow (`window.location`, an anchor). Only a parseable absolute
   * address is accepted, and only `https:` except for a local service: anything else could run
   * script, read a local file or leave the editor's origin.
   */
  async function urlFromResponse(body: unknown): Promise<{ url: string }> {
    const url = requireRecord(body).url;
    if (typeof url !== 'string') throw new ServiceError('invalid');

    const trimmed = url.trim();
    if (!isSafeNavigationUrl(trimmed)) throw new ServiceError('invalid');
    return { url: trimmed };
  }

  async function apiRequest(
    path: string,
    init: { method?: 'GET' | 'POST' | 'PUT' | 'DELETE'; body?: unknown } = {},
  ): Promise<unknown> {
    const hasBody = init.body !== undefined;
    let response: Response;
    try {
      response = await fetchImpl(`${baseUrl}${path}`, {
        method: init.method ?? 'GET',
        credentials: 'include',
        headers: apiHeaders(hasBody),
        body: hasBody ? JSON.stringify(init.body) : undefined,
      });
    } catch {
      throw new ServiceError('offline');
    }
    if (!response.ok) throw await errorFromResponse(response);
    return readJson(response);
  }

  function requireRecord(value: unknown): Record<string, unknown> {
    const record = asRecord(value);
    if (!record) throw new ServiceError('invalid');
    return record;
  }

  function siteFromResponse(body: unknown): RemoteSite {
    const site = requireRecord(requireRecord(body).site);
    return normaliseSite(site);
  }

  /** A site as the service sent it, with the online fields and role defaulted for older responses. */
  function normaliseSite(site: Record<string, unknown>): RemoteSite {
    if (typeof site.id !== 'string' || typeof site.name !== 'string') {
      throw new ServiceError('invalid');
    }
    const normalised = {
      ...(site as unknown as RemoteSite),
      role: site.role === 'editor' ? ('editor' as const) : ('owner' as const),
      online: site.online === true,
      onlineAt: typeof site.onlineAt === 'string' ? site.onlineAt : null,
    };
    if (typeof site.ownerName === 'string' && site.ownerName.trim()) {
      normalised.ownerName = site.ownerName;
    } else {
      delete normalised.ownerName;
    }
    return normalised;
  }

  function revisionFromResponse(value: unknown): RemoteRevision {
    const entry = requireRecord(value);
    if (typeof entry.number !== 'number') throw new ServiceError('invalid');
    let author: RevisionAuthor | null = null;
    if (entry.author !== null && entry.author !== undefined) {
      const raw = requireRecord(entry.author);
      if (typeof raw.name !== 'string' || typeof raw.isYou !== 'boolean') {
        throw new ServiceError('invalid');
      }
      author = { name: raw.name, isYou: raw.isYou };
    }
    return { ...(entry as unknown as RemoteRevision), author };
  }

  function siteInviteFromResponse(value: unknown): SiteInvite {
    const invite = requireRecord(value);
    if (
      typeof invite.id !== 'string' ||
      typeof invite.email !== 'string' ||
      typeof invite.sentAt !== 'string' ||
      typeof invite.expiresAt !== 'string'
    ) {
      throw new ServiceError('invalid');
    }
    return {
      id: invite.id,
      email: invite.email,
      sentAt: invite.sentAt,
      expiresAt: invite.expiresAt,
    };
  }

  function siteMemberFromResponse(value: unknown): SiteMember {
    const member = requireRecord(value);
    if (
      typeof member.userId !== 'string' ||
      typeof member.name !== 'string' ||
      typeof member.email !== 'string' ||
      typeof member.addedAt !== 'string'
    ) {
      throw new ServiceError('invalid');
    }
    return {
      userId: member.userId,
      name: member.name,
      email: member.email,
      addedAt: member.addedAt,
    };
  }

  function pendingInviteFromResponse(value: unknown): PendingInvite {
    const invite = requireRecord(value);
    if (
      typeof invite.id !== 'string' ||
      typeof invite.siteName !== 'string' ||
      typeof invite.inviterName !== 'string' ||
      typeof invite.expiresAt !== 'string'
    ) {
      throw new ServiceError('invalid');
    }
    return {
      id: invite.id,
      siteName: invite.siteName,
      inviterName: invite.inviterName,
      expiresAt: invite.expiresAt,
    };
  }

  async function downloadBlob(hash: string, url: string): Promise<Uint8Array> {
    let response: Response;
    try {
      response = await fetchImpl(url, { method: 'GET', credentials: 'omit' });
    } catch {
      throw new ServiceError('offline');
    }
    if (!response.ok) throw new ServiceError('server', response.status);

    let buffer: ArrayBuffer;
    try {
      buffer = await response.arrayBuffer();
    } catch {
      throw new ServiceError('server', response.status);
    }
    const bytes = new Uint8Array(buffer);
    if ((await sha256Hex(bytes)) !== hash.toLowerCase()) {
      throw new ServiceError('server', response.status);
    }
    return bytes;
  }

  return {
    async me() {
      const body = requireRecord(await apiRequest(`${API_PREFIX}/me`));
      const user = asRecord(body.user) ?? body;
      if (typeof user.id !== 'string' || typeof user.email !== 'string') {
        throw new ServiceError('invalid');
      }
      return { id: user.id, email: user.email };
    },

    async listSites() {
      const body = requireRecord(await apiRequest(`${API_PREFIX}/sites?shared=1`));
      if (!Array.isArray(body.sites)) throw new ServiceError('invalid');
      return body.sites.map((entry) => normaliseSite(requireRecord(entry)));
    },

    async createSite(name, slug) {
      const body = await apiRequest(`${API_PREFIX}/sites`, {
        method: 'POST',
        body: slug === undefined ? { name } : { name, slug },
      });
      return siteFromResponse(body);
    },

    async getSite(id) {
      const body = await apiRequest(`${API_PREFIX}/sites/${encodeURIComponent(id)}`);
      return siteFromResponse(body);
    },

    async setSiteOnline(id, online) {
      const body = await apiRequest(`${API_PREFIX}/sites/${encodeURIComponent(id)}/online`, {
        method: 'PUT',
        body: { online },
      });
      return siteFromResponse(body);
    },

    async deleteSite(id) {
      await apiRequest(`${API_PREFIX}/sites/${encodeURIComponent(id)}`, { method: 'DELETE' });
    },

    async getBilling() {
      const body = requireRecord(await apiRequest(`${API_PREFIX}/billing`));
      return body as unknown as BillingSummary;
    },

    async startCheckout(options) {
      const body = await apiRequest(`${API_PREFIX}/billing/checkout`, {
        method: 'POST',
        body: options?.returnTo === undefined ? undefined : { returnTo: options.returnTo },
      });
      return urlFromResponse(body);
    },

    async openPortal() {
      const body = await apiRequest(`${API_PREFIX}/billing/portal`, { method: 'POST' });
      return urlFromResponse(body);
    },

    async checkSlug(slug) {
      const body = requireRecord(
        await apiRequest(`${API_PREFIX}/slugs/${encodeURIComponent(slug)}`),
      );
      if (typeof body.available !== 'boolean') throw new ServiceError('invalid');
      const result: SlugCheck = { available: body.available };
      if (typeof body.reason === 'string') result.reason = body.reason as SlugUnavailableReason;
      if (typeof body.suggestion === 'string') result.suggestion = body.suggestion;
      return result;
    },

    async signOut() {
      // Better Auth's sign-out endpoint, under the same origin and cookies as the magic link.
      await apiRequest('/api/auth/sign-out', { method: 'POST' });
    },

    async prepare(siteId, input) {
      const body = requireRecord(
        await apiRequest(`${API_PREFIX}/sites/${encodeURIComponent(siteId)}/push/prepare`, {
          method: 'POST',
          body: input,
        }),
      );
      if (!Array.isArray(body.missing)) throw new ServiceError('invalid');
      return body.missing as PrepareMissing[];
    },

    async uploadBlob(missing, bytes) {
      let response: Response;
      try {
        response = await fetchImpl(missing.uploadUrl, {
          method: 'PUT',
          credentials: 'omit',
          headers: missing.headers,
          body: bytes as unknown as BodyInit,
        });
      } catch {
        throw new ServiceError('offline');
      }
      if (!response.ok) {
        const code: ServiceErrorCode =
          response.status === 400 || response.status === 403 ? 'missing_blobs' : 'server';
        throw new ServiceError(code, response.status);
      }
    },

    async commit(siteId, input) {
      const body = requireRecord(
        await apiRequest(`${API_PREFIX}/sites/${encodeURIComponent(siteId)}/push/commit`, {
          method: 'POST',
          body: input,
        }),
      );
      if (typeof body.revision !== 'number') throw new ServiceError('invalid');
      return { revision: body.revision, idempotent: body.idempotent === true };
    },

    async getManifest(siteId, revision) {
      const body = requireRecord(
        await apiRequest(
          `${API_PREFIX}/sites/${encodeURIComponent(siteId)}/revisions/${revision}`,
        ),
      );
      const trees = requireRecord(body.trees);
      const source = requireRecord(trees.source) as TreeIndex;
      const result: Trees = { source };
      if (trees.built !== undefined) {
        result.built = requireRecord(trees.built) as TreeIndex;
      }
      return result;
    },

    async downloadBlobs(siteId, revision, hashes) {
      const result = new Map<string, Uint8Array>();
      const unique = Array.from(new Set(hashes));

      for (let start = 0; start < unique.length; start += DOWNLOAD_BATCH_SIZE) {
        const batch = unique.slice(start, start + DOWNLOAD_BATCH_SIZE);
        const body = requireRecord(
          await apiRequest(
            `${API_PREFIX}/sites/${encodeURIComponent(siteId)}/revisions/${revision}/download`,
            { method: 'POST', body: { hashes: batch } },
          ),
        );
        const urls = requireRecord(body.urls);

        await Promise.all(
          batch.map(async (hash) => {
            const url = urls[hash];
            if (typeof url !== 'string' || !url) throw new ServiceError('missing_blobs');
            result.set(hash, await downloadBlob(hash, url));
          }),
        );
      }

      return result;
    },

    async listRevisions(siteId) {
      const body = requireRecord(
        await apiRequest(`${API_PREFIX}/sites/${encodeURIComponent(siteId)}/revisions`),
      );
      if (!Array.isArray(body.revisions)) throw new ServiceError('invalid');
      return body.revisions.map(revisionFromResponse);
    },

    async listMembers(siteId) {
      const body = requireRecord(
        await apiRequest(`${API_PREFIX}/sites/${encodeURIComponent(siteId)}/members`),
      );
      if (
        !Array.isArray(body.editors) ||
        !Array.isArray(body.invites) ||
        typeof body.limit !== 'number'
      ) {
        throw new ServiceError('invalid');
      }
      return {
        editors: body.editors.map(siteMemberFromResponse),
        invites: body.invites.map(siteInviteFromResponse),
        limit: body.limit,
      };
    },

    async invite(siteId, email) {
      const body = requireRecord(
        await apiRequest(`${API_PREFIX}/sites/${encodeURIComponent(siteId)}/members`, {
          method: 'POST',
          body: { email },
        }),
      );
      return siteInviteFromResponse(body.invite);
    },

    async resendInvite(siteId, inviteId) {
      await apiRequest(
        `${API_PREFIX}/sites/${encodeURIComponent(siteId)}/members/invites/${encodeURIComponent(inviteId)}/resend`,
        { method: 'POST' },
      );
    },

    async cancelInvite(siteId, inviteId) {
      await apiRequest(
        `${API_PREFIX}/sites/${encodeURIComponent(siteId)}/members/invites/${encodeURIComponent(inviteId)}`,
        { method: 'DELETE' },
      );
    },

    async removeMember(siteId, userId) {
      await apiRequest(
        `${API_PREFIX}/sites/${encodeURIComponent(siteId)}/members/${encodeURIComponent(userId)}`,
        { method: 'DELETE' },
      );
    },

    async leaveSite(siteId) {
      await apiRequest(
        `${API_PREFIX}/sites/${encodeURIComponent(siteId)}/members/me`,
        { method: 'DELETE' },
      );
    },

    async listInvites() {
      const body = requireRecord(await apiRequest(`${API_PREFIX}/invites`));
      if (!Array.isArray(body.invites)) throw new ServiceError('invalid');
      return body.invites.map(pendingInviteFromResponse);
    },

    async acceptInvite(inviteId) {
      const body = await apiRequest(
        `${API_PREFIX}/invites/${encodeURIComponent(inviteId)}/accept`,
        { method: 'POST' },
      );
      return siteFromResponse(body);
    },

    async declineInvite(inviteId) {
      await apiRequest(`${API_PREFIX}/invites/${encodeURIComponent(inviteId)}/decline`, {
        method: 'POST',
      });
    },
  };
}
