// src/pages/sites/SiteLayout.tsx

import { useEffect, useCallback, useState, type ReactNode } from 'react';
import { Link, Outlet, useParams, useLocation } from 'react-router-dom';

// State Management
import { useAppStore } from '@/core/state/useAppStore';
import { type AppStore } from '@/core/state/useAppStore';

// UI and Icons
import { cn } from '@/core/libraries/utils';
import { Edit3, Layers, ListTree, Settings } from 'lucide-react';

// Header Components
import UnifiedHeader from '@/core/components/UnifiedHeader';
import { HeaderContext } from '@/core/contexts/HeaderContext.shared';
import AppHeaderContent from '@/features/shell/AppHeaderContent';
import Loader from '@/core/components/ui/Loader';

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

  if (!site || !site.contentFiles) {
    return <SiteLayoutLoader />;
  }
    
  const isEditorActive = pathname.startsWith(`/sites/${siteId}/edit`);
  const isMenusActive = pathname.startsWith(`/sites/${siteId}/menus`);
  const isCollectionsActive = pathname.startsWith(`/sites/${siteId}/collections`);
  const isSettingsActive = pathname.startsWith(`/sites/${siteId}/settings`);

  const navItems = [
    { to: siteId ? `/sites/${siteId}/edit` : '#', title: 'Pages', icon: Edit3, isActive: isEditorActive },
    { to: siteId ? `/sites/${siteId}/menus` : '#', title: 'Menus', icon: ListTree, isActive: isMenusActive },
    { to: siteId ? `/sites/${siteId}/collections` : '#', title: 'Collections', icon: Layers, isActive: isCollectionsActive },
    { to: siteId ? `/sites/${siteId}/settings` : '#', title: 'Settings', icon: Settings, isActive: isSettingsActive },
  ];

  return (
    <HeaderContext.Provider value={{ setHeaderContent }}>
      <div className="flex h-screen flex-col">
        {/* Global UnifiedHeader for all site pages */}
        <UnifiedHeader showLogo={false}>
          {headerContent || <AppHeaderContent />}
        </UnifiedHeader>
         <aside className="fixed inset-x-0 bottom-0 z-30 flex h-16 w-full shrink-0 border-t md:border-t-0 md:border-r bg-background md:top-[45px] md:inset-y-0 md:left-0 md:h-full md:w-[50px]">
            <nav className="px-8 md:px-0 md:pt-3 flex w-full items-center justify-between gap-3 md:flex-col md:justify-start">
              {navItems.map((item) => {
                const IconComponent = item.icon;
                return (
                  <Link
                    key={item.to}
                    to={item.to}
                    title={item.title}
                    aria-label={item.title}
                    className={cn(
                      'flex h-[32px] w-[32px] items-center justify-center rounded-lg transition-colors overflow-hidden',
                      item.isActive
                        ? 'bg-accent text-accent-foreground'
                        : 'text-muted-foreground hover:bg-muted/50 hover:text-foreground'
                    )}
                  >

                    <IconComponent className="size-5" />
                  </Link>
                )
              })}
            </nav>
          </aside>
         

          <main className="flex-1 overflow-hidden pb-16 md:pb-0 md:ml-[50px]">
            <Outlet />
          </main>
      </div>
    </HeaderContext.Provider>
  );
}
