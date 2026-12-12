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
  reload: () => Promise<void>;
  /** Replace the cached account after a successful save, without another request. */
  setAccount: (account: AuthAccount) => void;
}

export function useAccount(): UseAccountResult {
  const [account, setAccountState] = useState<AuthAccount | null>(null);
  const [status, setStatus] = useState<AccountLoadStatus>('loading');
  const [error, setError] = useState<string | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const reload = useCallback(async () => {
    setStatus('loading');
    setError(null);

    try {
      const next = await getAuthClient().getAccount();
      if (!mountedRef.current) return;
      setAccountState(next);
      setStatus('ready');
    } catch (failure) {
      if (!mountedRef.current) return;

      if (failure instanceof AuthError && failure.kind === 'unauthorized') {
        setStatus('unauthorized');
        return;
      }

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
      setAccountState(next);
      setStatus('ready');
    },
  };
}
