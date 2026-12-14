/**
 * The address of a site's stored thumbnail image, or `null` when it has none yet (the card shows
 * a placeholder). Follows new captures for that site and gives its object URL back when done.
 */
import { useEffect, useState } from 'react';
import { getThumbnail } from '@/core/services/thumbnails/siteThumbnail.store';
import { onThumbnailChange } from '@/core/services/thumbnails/thumbnailQueue';

export function useSiteThumbnail(siteId: string | undefined): string | null {
  const [url, setUrl] = useState<string | null>(null);

  useEffect(() => {
    // The previous site's image must not show while this one loads.
    setUrl(null);
    if (!siteId) return;

    let cancelled = false;
    let current: string | null = null;
    let latest = 0;

    const load = async () => {
      const mine = ++latest;
      let stored;
      try {
        stored = await getThumbnail(siteId);
      } catch {
        return; // no thumbnail is shown, which is the placeholder
      }
      // A newer read has started, or the hook has moved on: this result is out of date.
      if (cancelled || mine !== latest) return;
      const next = stored ? URL.createObjectURL(stored.blob) : null;
      if (current) URL.revokeObjectURL(current);
      current = next;
      setUrl(next);
    };

    void load();
    const off = onThumbnailChange((changed) => {
      if (changed === siteId) void load();
    });

    return () => {
      cancelled = true;
      off();
      if (current) URL.revokeObjectURL(current);
    };
  }, [siteId]);

  return url;
}
