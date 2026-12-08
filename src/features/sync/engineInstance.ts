/**
 * The one sync engine the app uses, built from the real Sparktype Services client.
 *
 * The development token has to be readable synchronously because `createServiceClient` asks
 * for it on every request. It is therefore mirrored in a module variable, loaded once from
 * `syncToken` and kept in step by `setDevToken`. Nothing here logs the token.
 */
import { DEFAULT_SERVICE_URL, createServiceClient } from '@/core/services/sync/serviceClient';
import type { ServiceClient } from '@/core/services/sync/serviceClient';
import { registerSyncEngine } from '@/core/services/sync/engineRegistry';
import { createSyncEngine } from '@/core/services/sync/syncEngine';
import type { SyncEngine } from '@/core/services/sync/syncEngine';
import { syncToken } from '@/core/services/sync/syncState';
import { useAppStore } from '@/core/state/useAppStore';
import { editorSyncHooks } from './editorSyncBridge';

let devToken: string | null = null;
let tokenLoadStarted = false;
let client: ServiceClient | null = null;
let engine: SyncEngine | null = null;

/** The configured service URL, or the production default. */
export function getServiceBaseUrl(): string {
  return import.meta.env.VITE_SPARKTYPE_SERVICE_URL || DEFAULT_SERVICE_URL;
}

function loadStoredToken(): void {
  if (tokenLoadStarted) return;
  tokenLoadStarted = true;

  // IndexedDB can be unavailable or blocked; a missing token is fine, a throw here is not.
  void syncToken
    .get()
    .then((token) => {
      devToken = token;
    })
    .catch(() => {
      devToken = null;
    });
}

export function getServiceClient(): ServiceClient {
  loadStoredToken();

  if (!client) {
    client = createServiceClient({
      baseUrl: getServiceBaseUrl(),
      getToken: () => devToken,
    });
  }

  return client;
}

export function getSyncEngine(): SyncEngine {
  if (!engine) {
    engine = createSyncEngine({
      client: getServiceClient(),
      hooks: {
        ...editorSyncHooks,
        // A pull writes storage directly; the store must follow or the next save reverts it.
        refreshSite: (siteId) => useAppStore.getState().refreshSiteFromStorage(siteId),
      },
    });
    registerSyncEngine(engine);
  }

  return engine;
}

/** Set or clear the development token, in memory for the client and in the metadata store. */
export async function setDevToken(token: string | null): Promise<void> {
  const trimmed = token?.trim() ?? '';
  devToken = trimmed ? trimmed : null;

  if (devToken) await syncToken.set(devToken);
  else await syncToken.clear();
}
