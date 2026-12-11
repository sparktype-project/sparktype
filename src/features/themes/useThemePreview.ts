import { useEffect, useState } from 'react';
import { loadThemePreview, type ThemePreview } from '@/core/services/themePreview';

/** The preview (palette and thumbnail address) of a theme, or null while it loads or if it can't. */
export function useThemePreview(siteId: string | undefined, themeId: string | undefined): ThemePreview | null {
  const [preview, setPreview] = useState<ThemePreview | null>(null);

  useEffect(() => {
    if (!siteId || !themeId) return;
    let cancelled = false;
    let loaded: ThemePreview | null = null;

    void loadThemePreview(siteId, themeId)
      .then((result) => {
        if (cancelled) return result?.dispose();
        loaded = result;
        setPreview(result);
      })
      .catch(() => { if (!cancelled) setPreview(null); });

    return () => {
      cancelled = true;
      loaded?.dispose();
      setPreview(null);
    };
  }, [siteId, themeId]);

  return preview;
}
