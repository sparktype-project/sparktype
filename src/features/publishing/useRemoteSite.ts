/**
 * The cloud record for a local site, looked up the way the sites page does it: the sync state
 * stores the remote id, and the account store holds the remote site.
 *
 * `loading` is true until the stored sync state has been read, so a flow does not mistake an
 * unread cloud site for a local one and redirect.
 */
import { useEffect, useState } from 'react';
import { useAccountStore } from '@/core/services/sync/accountStore';
import { servicesSyncState } from '@/core/services/sync/syncState';
import type { RemoteSite } from '@/core/services/sync/serviceClient';

export interface RemoteSiteLookup {
  loading: boolean;
  remoteSiteId: string | null;
  remote: RemoteSite | null;
}

export function useRemoteSite(siteId: string): RemoteSiteLookup {
  const remoteSites = useAccountStore((state) => state.remoteSites);
  const [state, setState] = useState<{ loading: boolean; remoteSiteId: string | null }>({
    loading: true,
    remoteSiteId: null,
  });

  useEffect(() => {
    let cancelled = false;
    setState({ loading: true, remoteSiteId: null });

    servicesSyncState
      .get(siteId)
      .then((stored) => {
        if (!cancelled) setState({ loading: false, remoteSiteId: stored?.remoteSiteId ?? null });
      })
      .catch(() => {
        if (!cancelled) setState({ loading: false, remoteSiteId: null });
      });

    return () => {
      cancelled = true;
    };
  }, [siteId]);

  const remote = state.remoteSiteId
    ? (remoteSites?.find((entry) => entry.id === state.remoteSiteId) ?? null)
    : null;

  return { loading: state.loading, remoteSiteId: state.remoteSiteId, remote };
}
