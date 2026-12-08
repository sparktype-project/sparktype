/**
 * Typed client for the Sparktype Services API.
 *
 * Every API request carries cookies (`credentials: "include"`) and, when a
 * development token is available, a `Bearer` token. Presigned object-store
 * requests carry neither: uploads send exactly the headers the service
 * returned and downloads send nothing but the request itself.
 *
 * Errors are mapped to a `ServiceError` with a fixed message per code so a
 * presigned URL or token can never leak through an error message.
 */
export type ServiceErrorCode =
  | 'stale'
  | 'missing_blobs'
  | 'too_large'
  | 'unauthorized'
  | 'not_found'
  | 'invalid'
  | 'server'
  | 'offline';

const ERROR_MESSAGES: Record<ServiceErrorCode, string> = {
  stale: 'The site changed on another device. Syncing again should fix it.',
  missing_blobs: 'Some files did not upload correctly.',
  too_large: 'This change is too large to sync.',
  unauthorized: 'You are signed out of Sparktype Services.',
  not_found: 'This site no longer exists in Sparktype Services.',
  invalid: 'Sparktype Services rejected the request.',
  server: 'Sparktype Services had a problem. Try again.',
  offline: 'You are offline.',
};

export class ServiceError extends Error {
  readonly code: ServiceErrorCode;
  readonly status?: number;

  constructor(code: ServiceErrorCode, status?: number) {
    super(ERROR_MESSAGES[code]);
    this.name = 'ServiceError';
    this.code = code;
    this.status = status;
  }
}

// matches TreeIndex in ./types (Task 1); unify after merge
type TreeIndex = Record<string, { hash: string; size: number }>;

export interface RemoteSite {
  id: string;
  name: string;
  currentRevision: number | null;
  createdAt: string;
  updatedAt: string;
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
  createSite(name: string): Promise<RemoteSite>;
  getSite(id: string): Promise<RemoteSite>;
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

async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const buffer = bytes.buffer.slice(
    bytes.byteOffset,
    bytes.byteOffset + bytes.byteLength,
  ) as ArrayBuffer;
  const digest = await globalThis.crypto.subtle.digest('SHA-256', buffer);
  return Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('');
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
    if (status === 409) return new ServiceError('stale', status);
    if (status === 413) return new ServiceError('too_large', status);
    if (status === 401) return new ServiceError('unauthorized', status);
    if (status === 404) return new ServiceError('not_found', status);
    if (status === 422) {
      const body = asRecord(await readJson(response));
      return body?.error === 'missing_blobs'
        ? new ServiceError('missing_blobs', status)
        : new ServiceError('invalid', status);
    }
    if (status >= 500) return new ServiceError('server', status);
    return new ServiceError('invalid', status);
  }

  async function apiRequest(
    path: string,
    init: { method?: 'GET' | 'POST'; body?: unknown } = {},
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
    if (typeof site.id !== 'string' || typeof site.name !== 'string') {
      throw new ServiceError('invalid');
    }
    return site as unknown as RemoteSite;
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
      const body = requireRecord(await apiRequest(`${API_PREFIX}/sites`));
      if (!Array.isArray(body.sites)) throw new ServiceError('invalid');
      return body.sites as RemoteSite[];
    },

    async createSite(name) {
      const body = await apiRequest(`${API_PREFIX}/sites`, {
        method: 'POST',
        body: { name },
      });
      return siteFromResponse(body);
    },

    async getSite(id) {
      const body = await apiRequest(`${API_PREFIX}/sites/${encodeURIComponent(id)}`);
      return siteFromResponse(body);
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
  };
}
