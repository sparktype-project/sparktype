/**
 * The signed-in person's account details for `/account`.
 *
 * `GET /v1/account` is the only source: email, display name, whether the email is verified and
 * whether the account has a password. The hook never throws; a 401 is `unauthorized` (the page
 * offers sign-in), anything else keeps the previous account and says the load failed.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { AuthError, getAuthClient, type AuthAccount } from '@/core/services/sync/authClient';

export type AccountLoadStatus = 'loading' | 'ready' | 'error' | 'unauthorized';

export interface UseAccountResult {
  account: AuthAccount | null;
  status: AccountLoadStatus;
  error: string | null;
  /** Reload the account. `silent` keeps the current status so focus and layout do not move. */
  reload: (options?: { silent?: boolean }) => Promise<void>;
  /** Replace the cached account after a successful save, without another request. */
  setAccount: (account: AuthAccount) => void;
}

export function useAccount(): UseAccountResult {
  const [account, setAccountState] = useState<AuthAccount | null>(null);
  const [status, setStatus] = useState<AccountLoadStatus>('loading');
  const [error, setError] = useState<string | null>(null);
  const mountedRef = useRef(true);
  /** Only the newest request may write; a slow earlier answer is dropped. */
  const requestIdRef = useRef(0);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const reload = useCallback(async (options: { silent?: boolean } = {}) => {
    const requestId = requestIdRef.current + 1;
    requestIdRef.current = requestId;

    if (!options.silent) {
      setStatus('loading');
      setError(null);
    }

    try {
      const next = await getAuthClient().getAccount();
      if (!mountedRef.current || requestId !== requestIdRef.current) return;
      setAccountState(next);
      setStatus('ready');
      setError(null);
    } catch (failure) {
      if (!mountedRef.current || requestId !== requestIdRef.current) return;

      if (failure instanceof AuthError && failure.kind === 'unauthorized') {
        setStatus('unauthorized');
        return;
      }

      // A silent refresh exists to confirm a save; it never blanks a page that already has data.
      if (options.silent) return;

      setStatus('error');
      setError(
        failure instanceof AuthError
          ? failure.message
          : "We couldn't load your account. Check your connection and try again.",
      );
    }
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  return {
    account,
    status,
    error,
    reload,
    setAccount: (next) => {
      // A save is newer than any request already in flight.
      requestIdRef.current += 1;
      setAccountState(next);
      setStatus('ready');
    },
  };
}
