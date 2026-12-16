/**
 * The public service configuration from `GET /v1/public-config`.
 *
 * The endpoint needs no auth and currently carries one field: whether sign-up is open to
 * everyone or invite only. Anything that goes wrong — network failure, a non-200 answer, a
 * malformed body — fails closed to `invite`, so the editor shows the coming-soon state rather
 * than a sign-up form the service would silently ignore.
 *
 * The answer is cached for the page session: every screen that asks shares one request and one
 * result. `setPublicConfigClient` resets the cache for tests.
 */
import { DEFAULT_SERVICE_URL } from './serviceClient';

export type SignUpMode = 'open' | 'invite';

export interface PublicConfig {
  signUp: SignUpMode;
}

export interface PublicConfigClient {
  getPublicConfig(): Promise<PublicConfig>;
}

/** The fail-closed answer: a guest sign-up is invite only until the service says otherwise. */
export const INVITE_ONLY_CONFIG: PublicConfig = { signUp: 'invite' };

function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

/** The configured service URL, or the production default. */
function serviceBaseUrl(): string {
  return import.meta.env.VITE_SPARKTYPE_SERVICE_URL || DEFAULT_SERVICE_URL;
}

export function createPublicConfigClient(options: {
  baseUrl: string;
  fetchImpl?: typeof fetch;
}): PublicConfigClient {
  const baseUrl = options.baseUrl.replace(/\/+$/, '');
  const fetchImpl: typeof fetch =
    options.fetchImpl ?? ((input, init) => globalThis.fetch(input, init));

  return {
    async getPublicConfig() {
      try {
        const response = await fetchImpl(`${baseUrl}/v1/public-config`, {
          method: 'GET',
          // Public config: no session cookie or bearer token is needed or sent.
          credentials: 'omit',
        });
        if (!response.ok) return { ...INVITE_ONLY_CONFIG };

        const text = await response.text();
        const body = asRecord(text.trim() ? (JSON.parse(text) as unknown) : null);
        if (body?.signUp === 'open' || body?.signUp === 'invite') {
          return { signUp: body.signUp };
        }
        return { ...INVITE_ONLY_CONFIG };
      } catch {
        return { ...INVITE_ONLY_CONFIG };
      }
    },
  };
}

let client: PublicConfigClient | null = null;
let cachedConfig: PublicConfig | null = null;
let inFlight: Promise<PublicConfig> | null = null;

const realPublicConfigClient = (): PublicConfigClient =>
  createPublicConfigClient({ baseUrl: serviceBaseUrl() });

/** The client every screen asks unless a test has injected a fake. */
export function getPublicConfigClient(): PublicConfigClient {
  if (!client) client = realPublicConfigClient();
  return client;
}

/** Replace the public-config client (tests) and clear the session cache; `null` restores real. */
export function setPublicConfigClient(next: PublicConfigClient | null): void {
  client = next;
  cachedConfig = null;
  inFlight = null;
}

/** Clear the cached answer without replacing the client. */
export function resetPublicConfigCache(): void {
  cachedConfig = null;
  inFlight = null;
}

/** The cached answer, if one has been loaded already. */
export function cachedPublicConfig(): PublicConfig | null {
  return cachedConfig;
}

/**
 * Load the public config once per session. Concurrent callers share the request, and a failure
 * resolves to `invite`; the result (success or fail-closed) is cached.
 */
export async function loadPublicConfig(): Promise<PublicConfig> {
  if (cachedConfig) return cachedConfig;

  if (!inFlight) {
    inFlight = getPublicConfigClient()
      .getPublicConfig()
      .catch((): PublicConfig => ({ ...INVITE_ONLY_CONFIG }))
      .then((config) => {
        // A fake or malformed client answer must fail closed too.
        const safe: PublicConfig =
          config?.signUp === 'open' ? { signUp: 'open' } : { ...INVITE_ONLY_CONFIG };
        cachedConfig = safe;
        inFlight = null;
        return safe;
      });
  }

  return inFlight;
}
