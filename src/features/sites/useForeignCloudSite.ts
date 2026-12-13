/**
 * Whether the site a route loads by id belongs to a different signed-in account. The site
 * layout redirects away from such a site, so a deep link or a stale tab cannot open another
 * account's cloud copy.
 */
import { useEffect, useState } from 'react';
import { useAccountStore } from '@/core/services/sync/accountStore';
import { isForeignCloudSite } from '@/core/services/sync/cloudCache';

export type ForeignCheck = 'checking' | 'foreign' | 'own';

export function useForeignCloudSite(siteId: string | undefined): ForeignCheck {
  const userId = useAccountStore((state) => state.userId);
  const [result, setResult] = useState<{ key: string; foreign: boolean } | null>(null);
  const key = `${siteId ?? ''}|${userId ?? ''}`;

  useEffect(() => {
    if (!siteId || !userId) return;
    let cancelled = false;

    isForeignCloudSite(siteId, userId)
      .then((foreign) => {
        if (!cancelled) setResult({ key, foreign });
      })
      .catch(() => {
        // Unreadable sync state: do not lock a person out of their own site.
        if (!cancelled) setResult({ key, foreign: false });
      });

    return () => {
      cancelled = true;
    };
  }, [siteId, userId, key]);

  if (!siteId || !userId) return 'own';
  if (result?.key !== key) return 'checking';
  return result.foreign ? 'foreign' : 'own';
}
