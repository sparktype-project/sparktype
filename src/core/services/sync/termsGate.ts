/**
 * The signal a cloud call sends when the service refuses it with `403 terms_not_accepted`.
 *
 * The service client reports it from its 403 mapping; the account store listens and asks the
 * terms dialog to open. It lives on its own so neither module has to import the other, and a
 * listener that throws never changes the refusal the caller sees.
 */
type Listener = () => void;

const listeners = new Set<Listener>();

/** Listen for a cloud call refused because the terms are not accepted. Returns the unsubscribe. */
export function onTermsNotAccepted(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Report a cloud call refused with `403 terms_not_accepted`. */
export function reportTermsNotAccepted(): void {
  for (const listener of listeners) {
    try {
      listener();
    } catch {
      // The refusal still belongs to the caller; a listener must not swallow or replace it.
    }
  }
}
