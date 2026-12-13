// src/pages/sites/SiteLayout.tsx

import { useEffect, useCallback, useState, type ReactNode } from 'react';
import { Navigate, Outlet, useParams, useLocation } from 'react-router-dom';

// State Management
import { useAppStore } from '@/core/state/useAppStore';
import { type AppStore } from '@/core/state/useAppStore';

// UI and Icons
import { cn } from '@/core/libraries/utils';

// Header Components
import { SiteHeader } from '@/features/shell/SiteHeader';
import { HeaderContext } from '@/core/contexts/HeaderContext.shared';
import AppHeaderContent from '@/features/shell/AppHeaderContent';
import { SiteSidebar } from '@/features/shell/SiteSidebar';
import Loader from '@/core/components/ui/Loader';
import StorageNoticeBanner from '@/features/backup/StorageNoticeBanner';
import { useSiteOnlineState } from '@/features/sites/useSiteOnlineState';
import { useForeignCloudSite } from '@/features/sites/useForeignCloudSite';
import { requestThumbnail } from '@/core/services/thumbnails/thumbnailQueue';

/**
 * A simple loading component displayed while the core site data is being fetched.
 */
function SiteLayoutLoader() {
    return (
        <Loader />
    );
}

export default function SiteLayout() {
  const { siteId } = useParams<{ siteId: string }>();
  const { pathname } = useLocation();
  const [headerContent, setHeaderContent] = useState<ReactNode>(null);

  const site = useAppStore(useCallback((state: AppStore) => siteId ? state.getSiteById(siteId) : undefined, [siteId]));
  const loadSite = useAppStore((state: AppStore) => state.loadSite);
  const setActiveSiteId = useAppStore((state: AppStore) => state.setActiveSiteId);

  useEffect(() => {
    if (siteId) {
      setActiveSiteId(siteId);
      if (!site || !site.contentFiles) {
        loadSite(siteId);
      }
    }
    return () => {
      setActiveSiteId(null);
    };
  }, [siteId, site, loadSite, setActiveSiteId]);

  // Leaving the site (not moving between its screens) is when its thumbnail is refreshed.
  useEffect(() => {
    if (!siteId) return;
    return () => requestThumbnail(siteId);
  }, [siteId]);

  const isLocalSite = useSiteOnlineState(siteId ?? '').kind === 'local';
  const ownership = useForeignCloudSite(siteId);

  // Another account's cloud copy is not this person's to open.
  if (ownership === 'foreign') return <Navigate to="/" replace />;
  if (ownership === 'checking') return <SiteLayoutLoader />;

  if (!site || !site.contentFiles) {
    return <SiteLayoutLoader />;
  }
    
  // The page editor is the full width: its way back is the Pages link in its header.
  const showSidebar = !pathname.startsWith(`/sites/${siteId}/edit/content`);

  return (
    <HeaderContext.Provider value={{ setHeaderContent }}>
      <div className="relative flex h-screen overflow-hidden">
        {showSidebar && siteId && <SiteSidebar siteId={siteId} pathname={pathname} />}

        {/* The header and the page share the column beside the sidebar; the header never spans it. */}
        <div className={cn('flex min-w-0 flex-1 flex-col', showSidebar && 'md:ml-[220px]')}>
          <SiteHeader>{headerContent || <AppHeaderContent />}</SiteHeader>
          {isLocalSite && siteId ? (
            <StorageNoticeBanner sites={[{ siteId, title: site.manifest.title }]} />
          ) : null}
          <main className={cn('flex-1 overflow-hidden', showSidebar && 'pb-16 md:pb-0')}>
            <Outlet />
          </main>
        </div>
      </div>
    </HeaderContext.Provider>
  );
}
