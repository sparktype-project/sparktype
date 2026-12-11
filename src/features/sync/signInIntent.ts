/**
 * What the person was doing when they asked for a sign-in link, so the flow can pick up
 * where it left off after the link is opened.
 *
 * A magic link usually opens in a different tab, so the intent lives in `localStorage`
 * rather than `sessionStorage`. It expires after 15 minutes so an abandoned intent cannot
 * hijack a later sign-in. Storage can be unavailable or hold junk; every read and write
 * tolerates that and never throws.
 */

export type SignInIntent =
  | { type: 'create-cloud'; name?: string; slug?: string }
  | { type: 'move-to-cloud'; localSiteId: string; slug?: string };

export const SIGN_IN_INTENT_STORAGE_KEY = 'sparktype:sign-in-intent';
export const SIGN_IN_INTENT_TTL_MS = 15 * 60 * 1000;

interface StoredIntent {
  intent: SignInIntent;
  savedAt: number;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function storage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function normalizeIntent(value: unknown): SignInIntent | null {
  if (!isRecord(value)) return null;

  if (value.type === 'create-cloud') {
    return {
      type: 'create-cloud',
      ...(typeof value.name === 'string' ? { name: value.name } : {}),
      ...(typeof value.slug === 'string' ? { slug: value.slug } : {}),
    };
  }

  if (value.type === 'move-to-cloud' && typeof value.localSiteId === 'string') {
    return {
      type: 'move-to-cloud',
      localSiteId: value.localSiteId,
      ...(typeof value.slug === 'string' ? { slug: value.slug } : {}),
    };
  }

  return null;
}

function readStored(): StoredIntent | null {
  const store = storage();
  if (!store) return null;

  try {
    const raw = store.getItem(SIGN_IN_INTENT_STORAGE_KEY);
    if (!raw) return null;

    const parsed: unknown = JSON.parse(raw);
    if (!isRecord(parsed)) return null;
    if (typeof parsed.savedAt !== 'number' || !Number.isFinite(parsed.savedAt)) return null;

    const intent = normalizeIntent(parsed.intent);
    if (!intent) return null;

    return { intent, savedAt: parsed.savedAt };
  } catch {
    return null;
  }
}

export function rememberIntent(intent: SignInIntent): void {
  const store = storage();
  if (!store) return;

  const payload: StoredIntent = { intent, savedAt: Date.now() };

  try {
    store.setItem(SIGN_IN_INTENT_STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // Storage can be full or blocked; losing the intent is better than breaking sign-in.
  }
}

export function clearIntent(): void {
  const store = storage();
  if (!store) return;

  try {
    store.removeItem(SIGN_IN_INTENT_STORAGE_KEY);
  } catch {
    // Ignore: a storage that refuses removal still holds no usable intent for us.
  }
}

export function peekIntent(): SignInIntent | null {
  const stored = readStored();
  if (!stored) return null;

  if (Date.now() - stored.savedAt > SIGN_IN_INTENT_TTL_MS) {
    clearIntent();
    return null;
  }

  return stored.intent;
}

/** Read the intent and remove it, so returning twice cannot replay the same step. */
export function takeIntent(): SignInIntent | null {
  const intent = peekIntent();
  clearIntent();
  return intent;
}
