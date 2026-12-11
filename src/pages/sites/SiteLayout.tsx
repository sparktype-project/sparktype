// src/pages/sites/SiteLayout.tsx

import { useEffect, useCallback, useState, type ReactNode } from 'react';
import { Outlet, useParams, useLocation } from 'react-router-dom';

// State Management
import { useAppStore } from '@/core/state/useAppStore';
import { type AppStore } from '@/core/state/useAppStore';

// UI and Icons
import { cn } from '@/core/libraries/utils';

// Header Components
import UnifiedHeader from '@/core/components/UnifiedHeader';
import { HeaderContext } from '@/core/contexts/HeaderContext.shared';
import AppHeaderContent from '@/features/shell/AppHeaderContent';
import { SiteSidebar } from '@/features/shell/SiteSidebar';
import Loader from '@/core/components/ui/Loader';
import StorageNoticeBanner from '@/features/backup/StorageNoticeBanner';
import { useSiteOnlineState } from '@/features/sites/useSiteOnlineState';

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

  const isLocalSite = useSiteOnlineState(siteId ?? '').kind === 'local';

  if (!site || !site.contentFiles) {
    return <SiteLayoutLoader />;
  }
    
  // The page editor is the full width: its way back is the Pages link in its header.
  const showSidebar = !pathname.startsWith(`/sites/${siteId}/edit/content`);

  return (
    <HeaderContext.Provider value={{ setHeaderContent }}>
      <div className="flex h-screen flex-col">
        {/* Global UnifiedHeader for all site pages */}
        <UnifiedHeader showLogo={false}>
          {headerContent || <AppHeaderContent />}
        </UnifiedHeader>
        {isLocalSite && siteId ? (
          <StorageNoticeBanner sites={[{ siteId, title: site.manifest.title }]} />
        ) : null}
          {showSidebar && siteId && <SiteSidebar siteId={siteId} pathname={pathname} />}

          <main className={cn('flex-1 overflow-hidden', showSidebar && 'pb-16 md:pb-0 md:ml-56')}>
            <Outlet />
          </main>
      </div>
    </HeaderContext.Provider>
  );
}
