import { useEffect, useState } from 'react';
import type { LayoutManifest, Manifest } from '@/core/types';
import { getLayoutManifest } from '@/core/services/config/configHelpers.service';

/** The manifest of a page's layout, or null while it loads or when there is none. */
export function useLayoutManifest(
  siteId: string,
  manifest: Manifest | undefined,
  layoutId: string | undefined,
): LayoutManifest | null {
  const [layoutManifest, setLayoutManifest] = useState<LayoutManifest | null>(null);

  useEffect(() => {
    // The previous layout stays until the next one loads, so saving, which replaces the site's
    // manifest, does not take the field being typed in off the screen.
    let cancelled = false;
    async function load() {
      const next = manifest && layoutId ? await getLayoutManifest({ siteId, manifest }, layoutId) : null;
      if (!cancelled) setLayoutManifest(next);
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [siteId, manifest, layoutId]);

  // A field from another layout must not be edited here, even briefly.
  return layoutManifest?.id === layoutId ? layoutManifest : null;
}
