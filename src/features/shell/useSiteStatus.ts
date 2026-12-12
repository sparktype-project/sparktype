import { useCallback, useEffect, useState } from 'react';
import { useAppStore } from '@/core/state/useAppStore';
import type { AppStore } from '@/core/state/useAppStore';
import { readPublishHistory } from '@/core/services/publishing/history/publishHistory.service';
import { lastSuccessfulPublishAt } from '@/core/services/publishing/schedule/scheduleStatus';

export interface SiteStatus {
  kind: 'loading' | 'not-published' | 'published';
  label: '' | 'Not published' | 'Live';
  /** Where the live site is, once it has been published and has an address. */
  liveUrl: string | null;
}

/** Whether the site has been published, read from the publish history. */
export function useSiteStatus(siteId: string): SiteStatus {
  const baseUrl = useAppStore(
    useCallback((state: AppStore) => state.getSiteById(siteId)?.manifest.baseUrl, [siteId]),
  );
  const [published, setPublished] = useState<boolean | null>(null);

  useEffect(() => {
    let cancelled = false;
    setPublished(null);
    readPublishHistory(siteId)
      .then((history) => !cancelled && setPublished(lastSuccessfulPublishAt(history) !== null))
      .catch(() => !cancelled && setPublished(false));
    return () => {
      cancelled = true;
    };
  }, [siteId]);

  if (published === null) return { kind: 'loading', label: '', liveUrl: null };
  if (!published) return { kind: 'not-published', label: 'Not published', liveUrl: null };
  return { kind: 'published', label: 'Live', liveUrl: baseUrl || null };
}
