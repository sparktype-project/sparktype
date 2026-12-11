/**
 * What the person was doing when they asked for a sign-in link, so the flow can pick up
 * where it left off after the link is opened.
 *
 * A magic link usually opens in a different tab, so the intent lives in `localStorage`
 * rather than `sessionStorage`. The record also says what the person is waiting on once they
 * have been sent away: `awaiting: 'magic-link'` after a link was emailed, `awaiting: 'checkout'`
 * just before the browser goes to Stripe. A record without `awaiting` is only the dialog state
 * behind a sign-in or checkout prompt and must never be resumed on its own: a stale one would
 * hijack an unrelated page load. It expires after 15 minutes so an abandoned intent cannot
 * either. Storage can be unavailable or hold junk; every read and write tolerates that and
 * never throws.
 */

export type SignInIntent =
  | { type: 'create-cloud'; name?: string; slug?: string }
  | { type: 'move-to-cloud'; localSiteId: string; slug?: string };

/** What the person is waiting on once they have been sent away from the editor. */
export type IntentAwaiting = 'magic-link' | 'checkout';

export const SIGN_IN_INTENT_STORAGE_KEY = 'sparktype:sign-in-intent';
export const SIGN_IN_INTENT_TTL_MS = 15 * 60 * 1000;

interface StoredIntent {
  intent: SignInIntent;
  savedAt: number;
  awaiting?: IntentAwaiting;
}

/** A stored intent with the step it is waiting on; `awaiting` is null for plain dialog state. */
export interface PendingIntent {
  intent: SignInIntent;
  awaiting: IntentAwaiting | null;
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

function normalizeAwaiting(value: unknown): IntentAwaiting | null {
  return value === 'magic-link' || value === 'checkout' ? value : null;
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

    const awaiting = normalizeAwaiting(parsed.awaiting);

    return { intent, savedAt: parsed.savedAt, ...(awaiting ? { awaiting } : {}) };
  } catch {
    return null;
  }
}

function writeStored(stored: StoredIntent): void {
  const store = storage();
  if (!store) return;

  try {
    store.setItem(SIGN_IN_INTENT_STORAGE_KEY, JSON.stringify(stored));
  } catch {
    // Storage can be full or blocked; losing the intent is better than breaking sign-in.
  }
}

/**
 * Store what the person is doing. Pass `awaiting` only when they are being sent away; the
 * dialog state behind a prompt has none, so it cannot be resumed later.
 */
export function rememberIntent(
  intent: SignInIntent,
  options: { awaiting?: IntentAwaiting } = {},
): void {
  const awaiting = normalizeAwaiting(options.awaiting);

  writeStored({
    intent,
    savedAt: Date.now(),
    ...(awaiting ? { awaiting } : {}),
  });
}

/**
 * Mark the stored intent as waiting on a link or a checkout. The timestamp restarts: the
 * 15 minute window is the life of the thing the person is waiting on, not of the dialog.
 * A missing intent is left missing.
 */
export function markIntentAwaiting(awaiting: IntentAwaiting): void {
  const stored = readStored();
  if (!stored) return;

  writeStored({ ...stored, awaiting, savedAt: Date.now() });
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

function readPending(): PendingIntent | null {
  const stored = readStored();
  if (!stored) return null;

  if (Date.now() - stored.savedAt > SIGN_IN_INTENT_TTL_MS) {
    clearIntent();
    return null;
  }

  return { intent: stored.intent, awaiting: stored.awaiting ?? null };
}

/** The intent and what it is waiting on, without consuming either. */
export function peekPendingIntent(): PendingIntent | null {
  return readPending();
}

/** The intent alone; prefer `peekPendingIntent` when the return has to be checked. */
export function peekIntent(): SignInIntent | null {
  return readPending()?.intent ?? null;
}

/** Read the intent and remove it, so returning twice cannot replay the same step. */
export function takeIntent(): SignInIntent | null {
  const intent = peekIntent();
  clearIntent();
  return intent;
}
