/**
 * Netlify REST client for the publishing provider. The browser calls Netlify directly: the API
 * sends `Access-Control-Allow-Origin: *`, so the token never passes through our servers.
 *
 * Retries: a 429 waits for `Retry-After`; a 5xx or a dropped connection (`TypeError`) waits a
 * little longer each time. Every request stops after 5 attempts. Creating a site or a deploy is
 * not retried after a 5xx or dropped connection, because the first attempt may have worked and
 * a retry could create a second one. A 429 is always safe to retry: Netlify did nothing.
 */

const API_BASE = 'https://api.netlify.com/api/v1';
const MAX_ATTEMPTS = 5;
const BACKOFF_BASE_MS = 1_000;
/** Netlify's rate limit window is a minute, so no wait needs to be longer. */
const MAX_RETRY_AFTER_MS = 60_000;

const TOKEN_REJECTED_MESSAGE = "Netlify didn't accept this API token. Check it in Publishing settings.";
const NETLIFY_TROUBLE_MESSAGE = 'Netlify is having trouble right now. Try again in a few minutes.';
const NAME_TAKEN_MESSAGE = 'That site name is already taken on Netlify. Choose another name in Publishing settings.';

export interface NetlifyDeploy {
  id: string;
  state: string;
  /** SHA-1s of the files Netlify still needs. */
  required: string[];
  url?: string;
  errorMessage?: string;
}

/** A Netlify response other than 2xx, carrying Netlify's own message when it sent one. */
export class NetlifyApiError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = 'NetlifyApiError';
    this.status = status;
  }
}

/** Netlify site names: lowercase letters, digits and single hyphens, at most 63 characters. */
export function sanitizeSiteName(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9-]/g, '-')
    .replace(/-+/g, '-')
    .substring(0, 63)
    .replace(/^-+|-+$/g, '');
}

interface RawDeploy {
  id: string;
  state: string;
  required?: string[] | null;
  deploy_ssl_url?: string | null;
  deploy_url?: string | null;
  error_message?: string | null;
}

interface RequestOptions {
  body?: BodyInit;
  contentType?: string;
  /** False for requests that create something, where repeating a lost request could duplicate it. */
  idempotent?: boolean;
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

const backoff = (attempt: number) => BACKOFF_BASE_MS * 2 ** (attempt - 1);

/**
 * Seconds or an HTTP date, at most a minute. A missing header falls back to the usual backoff;
 * one that can't be read waits the full minute.
 */
function retryAfterMs(header: string | null, attempt: number): number {
  if (!header) return backoff(attempt);
  const seconds = Number(header);
  if (Number.isFinite(seconds) && seconds >= 0) return Math.min(seconds * 1_000, MAX_RETRY_AFTER_MS);
  const date = Date.parse(header);
  if (!Number.isNaN(date)) return Math.min(Math.max(0, date - Date.now()), MAX_RETRY_AFTER_MS);
  return MAX_RETRY_AFTER_MS;
}

/** Netlify's error bodies are usually `{"code":…,"message":"…"}`. Anything else is never shown. */
async function errorFrom(response: Response): Promise<NetlifyApiError> {
  const { status } = response;
  if (status === 401) return new NetlifyApiError(401, TOKEN_REJECTED_MESSAGE);
  // Server errors and rate limits that outlasted the retries: nothing the person can fix.
  if (status >= 500 || status === 429) return new NetlifyApiError(status, NETLIFY_TROUBLE_MESSAGE);

  let detail = '';
  try {
    const parsed = JSON.parse(await response.text()) as { message?: unknown; error?: unknown } | null;
    const message = parsed?.message ?? parsed?.error;
    if (typeof message === 'string') detail = message.trim().slice(0, 200);
  } catch {
    // Not JSON, or unreadable: show the status only.
  }
  const base = detail
    ? `Netlify returned an error (${status}): ${detail.replace(/[.\s]+$/, '')}`
    : `Netlify returned an error (${status})`;
  return new NetlifyApiError(status, `${base}. Check your Publishing settings and try again.`);
}

/** Escapes each segment of a site path for the upload URL, keeping the slashes. */
function encodeFilePath(path: string): string {
  return path.replace(/^\/+/, '').split('/').map(encodeURIComponent).join('/');
}

function toDeploy(raw: RawDeploy): NetlifyDeploy {
  const url = raw.deploy_ssl_url || raw.deploy_url || undefined;
  return {
    id: raw.id,
    state: raw.state,
    required: raw.required ?? [],
    ...(url && { url }),
    ...(raw.error_message && { errorMessage: raw.error_message }),
  };
}

export class NetlifyApiClient {
  private readonly apiToken: string;

  constructor(apiToken: string) {
    this.apiToken = apiToken;
  }

  async verifyToken(): Promise<void> {
    await this.request('GET', '/user');
  }

  async createSite(name?: string): Promise<{ id: string; name: string }> {
    const cleaned = name ? sanitizeSiteName(name) : '';
    const response = await this.request('POST', '/sites', {
      body: JSON.stringify(cleaned ? { name: cleaned } : {}),
      contentType: 'application/json',
      idempotent: false,
    }).catch((error: unknown) => {
      if (error instanceof NetlifyApiError && error.status === 422) throw new NetlifyApiError(422, NAME_TAKEN_MESSAGE);
      throw error;
    });
    const site = (await response.json()) as { id: string; name: string };
    return { id: site.id, name: site.name };
  }

  async createDeploy(siteId: string, files: Record<string, string>): Promise<NetlifyDeploy> {
    const response = await this.request('POST', `/sites/${encodeURIComponent(siteId)}/deploys`, {
      body: JSON.stringify({ files, async: true }),
      contentType: 'application/json',
      idempotent: false,
    });
    return toDeploy((await response.json()) as RawDeploy);
  }

  async getDeploy(siteId: string, deployId: string): Promise<NetlifyDeploy> {
    const response = await this.request(
      'GET',
      `/sites/${encodeURIComponent(siteId)}/deploys/${encodeURIComponent(deployId)}`,
    );
    return toDeploy((await response.json()) as RawDeploy);
  }

  async uploadFile(deployId: string, path: string, body: string | Uint8Array): Promise<void> {
    await this.request('PUT', `/deploys/${encodeURIComponent(deployId)}/files/${encodeFilePath(path)}`, {
      // Site files are never backed by a SharedArrayBuffer, so the view is a valid BodyInit.
      body: body as string | Uint8Array<ArrayBuffer>,
      contentType: 'application/octet-stream',
    });
  }

  private async request(method: string, path: string, options: RequestOptions = {}): Promise<Response> {
    const { body, contentType, idempotent = true } = options;
    const headers: Record<string, string> = { Authorization: `Bearer ${this.apiToken}` };
    if (contentType) headers['Content-Type'] = contentType;

    for (let attempt = 1; ; attempt++) {
      const lastAttempt = attempt >= MAX_ATTEMPTS;
      let response: Response;
      try {
        response = await fetch(`${API_BASE}${path}`, { method, headers, body });
      } catch (error) {
        if (!(error instanceof TypeError) || !idempotent || lastAttempt) {
          throw new Error("Couldn't reach Netlify. Check your connection and try again.", { cause: error });
        }
        await sleep(backoff(attempt));
        continue;
      }

      if (response.ok) return response;

      if (response.status === 429 && !lastAttempt) {
        await sleep(retryAfterMs(response.headers.get('Retry-After'), attempt));
        continue;
      }
      if (response.status >= 500 && idempotent && !lastAttempt) {
        await sleep(backoff(attempt));
        continue;
      }
      throw await errorFrom(response);
    }
  }
}
