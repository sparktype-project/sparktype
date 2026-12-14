/**
 * The signal a cloud call sends when the service refuses it with `403 terms_not_accepted`, and
 * the signal that acceptance happened.
 *
 * Only a cloud action the person started themselves may open the terms dialog. Background sync
 * pushes are refused all the time on an account with unaccepted terms, and a modal appearing over
 * the editor while they work locally is an interruption they never asked for: the sync engine
 * reports those as `background` and shows the block in the site's sync status instead.
 *
 * The module has no imports so neither the service client nor the store has to depend on the
 * other, and a listener that throws never changes the refusal the caller sees.
 */

/** Who caused a refusal: the person's own cloud action, or the background sync. */
export type TermsRefusalSource = 'user' | 'background';

type RefusalListener = (source: TermsRefusalSource) => void;
type AcceptanceListener = () => void;

const refusalListeners = new Set<RefusalListener>();
const acceptanceListeners = new Set<AcceptanceListener>();

/** Listen for a cloud call refused because the terms are not accepted. Returns the unsubscribe. */
export function onTermsNotAccepted(listener: RefusalListener): () => void {
  refusalListeners.add(listener);
  return () => {
    refusalListeners.delete(listener);
  };
}

/** Listen for acceptance, so work blocked by a refusal can be retried once. */
export function onTermsAccepted(listener: AcceptanceListener): () => void {
  acceptanceListeners.add(listener);
  return () => {
    acceptanceListeners.delete(listener);
  };
}

/** Report a cloud call refused with `403 terms_not_accepted`. */
export function reportTermsNotAccepted(source: TermsRefusalSource = 'user'): void {
  for (const listener of refusalListeners) {
    try {
      listener(source);
    } catch {
      // The refusal still belongs to the caller; a listener must not swallow or replace it.
    }
  }
}

/** Report that the current terms are accepted, so a blocked site can try again once. */
export function reportTermsAccepted(): void {
  for (const listener of acceptanceListeners) {
    try {
      listener();
    } catch {
      // One listener failing must not stop the others, or the acceptance itself.
    }
  }
}

/**
 * Report a caught error as a refusal when it is one. Used by the cloud actions a person starts
 * (creating or moving a site, checkout, publishing), which may open the dialog; returns whether
 * it reported, so a caller can skip its usual failure copy.
 */
export function reportTermsRefusal(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;
  if ((error as { code?: unknown }).code !== 'terms_not_accepted') return false;
  reportTermsNotAccepted('user');
  return true;
}
