// src/App.tsx

import { Suspense, useEffect, useState, lazy } from 'react';
import { Routes, Route, Navigate, useParams } from 'react-router-dom';

// Global State and UI Management
import { useAppStore } from './core/state/useAppStore';
import { useInitialiseUIStore } from './core/hooks/useInitialiseUIStore';
import { Toaster } from "./core/components/ui/sonner";
import AuthGuard from './core/components/AuthGuard';
import BackupReminderToast from './features/backup/BackupReminderToast';
import Loader from './core/components/ui/Loader';
import { Button } from './core/components/ui/button';
import { getSyncEngine } from './features/sync/engineInstance';
import { startAccountSync } from './core/services/sync/accountStore';
import { PAGE_PUBLISH_ROUTE, SITE_PUBLISH_ROUTE } from './features/publishing/routes';
import { VerifyEmailDialogHost } from './features/sync/VerifyEmailDialogHost';
import { TermsDialogHost } from './features/sync/TermsDialog';
import { SitesLayout } from './features/sites/SitesLayout';
// --- Code-Splitting Page Imports using React.lazy ---
// This is a best practice to keep the initial bundle size small.
// Each page component is only loaded when its route is visited.

// Marketing and Site Management Pages
const HomePageDashboard = lazy(() => import('./pages/HomePageDashboard')); // app/sites/page.tsx
const AccountPage = lazy(() => import('./pages/AccountPage'));             // account
const RestoreAccountPage = lazy(() => import('./pages/RestoreAccountPage')); // the deletion email's link
const InvitePage = lazy(() => import('./features/sharing/InvitePage')); // an editor invitation email's link

// Site-Specific Layouts and Pages
const SiteLayout = lazy(() => import('./pages/sites/SiteLayout'));             // app/sites/[siteId]/layout.tsx
const EditContentPage = lazy(() => import('./pages/sites/edit/EditContentPage'));// app/sites/[siteId]/edit/content/[[...slug]]/page.tsx
const MenusPage = lazy(() => import('./pages/sites/menus/MenusPage'));
const PagesListPage = lazy(() => import('./pages/sites/pages/PagesListPage'));
const CollectionsListPage = lazy(() => import('./pages/sites/collections/CollectionsListPage'));
const CollectionManagementPage = lazy(() => import('./pages/sites/collections/CollectionManagementPage')); // app/sites/[siteId]/collections/[collectionId]/page.tsx
const TagGroupsListPage = lazy(() => import('./pages/sites/taggroups/TagGroupsListPage'));
const TagGroupManagementPage = lazy(() => import('./pages/sites/taggroups/TagGroupManagementPage')); // app/sites/[siteId]/taggroups/[tagGroupId]/page.tsx
const SettingsSectionLayout = lazy(() => import('@/pages/sites/settings/SettingsLayout')); // app/sites/[siteId]/settings/layout.tsx
const SiteSettingsPage = lazy(() => import('@/pages/sites/settings/SiteDetailsPage'));         // app/sites/[siteId]/settings/page.tsx
const ThemeSettingsPage = lazy(() => import('@/pages/sites/settings/ThemePage'));       // app/sites/[siteId]/settings/theme/page.tsx
const ColoursSettingsPage = lazy(() => import('@/pages/sites/settings/ColoursAndFontsPage')); // settings/colours
const HeaderFooterSettingsPage = lazy(() => import('@/pages/sites/settings/HeaderFooterPage')); // settings/header-footer
const ImageSettingsPage = lazy(() => import('@/pages/sites/settings/MediaPage'));       // app/sites/[siteId]/settings/images/page.tsx
const PublishingSettingsPage = lazy(() => import('@/pages/sites/settings/PublishingPage')); // app/sites/[siteId]/settings/publishing/page.tsx
const SecuritySettingsPage = lazy(() => import('@/pages/sites/settings/SecurityPage')); // app/sites/[siteId]/settings/security/page.tsx
const PeopleSettingsPage = lazy(() => import('@/pages/sites/settings/PeoplePage')); // app/sites/[siteId]/settings/people/page.tsx
const ViewSitePage = lazy(() => import('@/pages/sites/view/ViewSitePage'));                     // app/sites/[siteId]/view/[[...slug]]/page.tsx
const PublishPageFlow = lazy(() => import('@/features/publishing/PublishPageFlow'));
const PublishSiteFlow = lazy(() => import('@/features/publishing/PublishSiteFlow'));


/** `/sites/:siteId/edit` with no page: the Pages screen is where a person picks one. */
function RedirectToPages() {
  const { siteId = '' } = useParams<{ siteId: string }>();
  return <Navigate to={`/sites/${siteId}/pages`} replace />;
}

export default function App() {
  // This initialization logic is ported directly from your RootLayout.
  useInitialiseUIStore();
  const initialize = useAppStore(state => state.initialize);
  const isInitialized = useAppStore(state => state.isInitialized);
  const initError = useAppStore(state => state.initError);
  const retryInitialize = useAppStore(state => state.retryInitialize);
  const clearInitError = useAppStore(state => state.clearInitError);
  const [clientMounted, setClientMounted] = useState(false);

  useEffect(() => {
    setClientMounted(true);
    if (!isInitialized) {
      initialize();
    }
  }, [initialize, isInitialized]);

  // Start Sparktype Services sync once the store is ready. The engine degrades to offline
  // states when IndexedDB or the network is unavailable, and a failure here must never break
  // app start or unmount. The account refresh runs beside it so cloud screens can read sign-in
  // and billing state without each asking the service.
  useEffect(() => {
    if (!isInitialized) return;

    let stopSync: (() => void) | null = null;
    let stopAccount: (() => void) | null = null;
    try {
      stopSync = getSyncEngine().start();
    } catch {
      stopSync = null;
    }
    try {
      // A signed-in account can retry the remote sites an earlier failed connect left behind.
      stopAccount = startAccountSync({
        onSignedIn: () => {
          try {
            void getSyncEngine()
              .retryPendingRemoteDeletes()
              .catch(() => undefined);
          } catch {
            // A cleanup retry must never break the account refresh that asked for it.
          }
        },
      });
    } catch {
      stopAccount = null;
    }

    return () => {
      try {
        stopSync?.();
      } catch {
        // Stopping is best effort.
      }
      try {
        stopAccount?.();
      } catch {
        // Stopping is best effort.
      }
    };
  }, [isInitialized]);

  const showLoading = clientMounted && !isInitialized;

  if (showLoading) {
    return <Loader fullScreen />;
  }

  if (initError) {
    return (
      <div className="min-h-screen flex items-center justify-center p-6 bg-background">
        <div className="max-w-xl w-full rounded-xl border bg-card p-6 space-y-4 shadow-sm">
          <div className="space-y-2">
            <h1 className="text-2xl font-semibold">Local storage needs attention</h1>
            <p className="text-sm text-muted-foreground">{initError}</p>
          </div>

          <div className="rounded-lg border bg-muted/40 p-4 text-sm text-muted-foreground space-y-2">
            <p>Recommended recovery steps:</p>
            <p>1. Close every open `app.sparktype.org` tab in this browser.</p>
            <p>2. Reopen a single tab and try again.</p>
            <p>3. If it still works in incognito but not here, this profile&apos;s IndexedDB is likely blocked or corrupted.</p>
          </div>

          <div className="flex flex-wrap gap-3">
            <Button onClick={retryInitialize}>Retry loading sites</Button>
            <Button variant="outline" onClick={() => window.location.reload()}>
              Reload page
            </Button>
            <Button variant="ghost" onClick={clearInitError}>
              Continue with app shell
            </Button>
          </div>
        </div>
      </div>
    );
  }

   return (
    <>
            <Suspense fallback={<Loader fullScreen />}>
              <Routes>
          

          <Route element={<SitesLayout />}>
            <Route path="/" element={<HomePageDashboard />} />
          </Route>
          <Route path="/account" element={<AuthGuard><AccountPage /></AuthGuard>} />
          {/* Public: a pending deletion refuses every session, and the token is the credential. */}
          <Route path="/restore" element={<RestoreAccountPage />} />
          {/* Public: the invitation page signs the person in or up before accepting. */}
          <Route path="/invite/:id" element={<InvitePage />} />
          <Route path="/sites/:siteId" element={<SiteLayout />}>

          <Route index element={<RedirectToPages />} />

          <Route path="view/*" element={<ViewSitePage />} />
            
          <Route path="edit" element={<RedirectToPages />} />
          <Route path="edit/*" element={<AuthGuard><EditContentPage /></AuthGuard>} />

          <Route path={PAGE_PUBLISH_ROUTE} element={<AuthGuard><PublishPageFlow /></AuthGuard>} />
          <Route path={SITE_PUBLISH_ROUTE} element={<AuthGuard><PublishSiteFlow /></AuthGuard>} />

          <Route path="pages" element={<AuthGuard><PagesListPage /></AuthGuard>} />

          <Route path="menus" element={<AuthGuard><MenusPage /></AuthGuard>} />

          <Route path="collections" element={<AuthGuard><CollectionsListPage /></AuthGuard>} />
          <Route path="collections/:collectionId" element={<AuthGuard><CollectionManagementPage /></AuthGuard>} />
          
          <Route path="taggroups" element={<AuthGuard><TagGroupsListPage /></AuthGuard>} />
          <Route path="taggroups/:tagGroupId" element={<AuthGuard><TagGroupManagementPage /></AuthGuard>} />
            
          <Route path="collection/:collectionId/:slug" element={<ViewSitePage />} />

            <Route path="settings" element={<AuthGuard><SettingsSectionLayout /></AuthGuard>}>
              <Route index element={<SiteSettingsPage />} />
              <Route path="theme" element={<ThemeSettingsPage />} />
              <Route path="colours" element={<ColoursSettingsPage />} />
              <Route path="header-footer" element={<HeaderFooterSettingsPage />} />
              <Route path="images" element={<ImageSettingsPage />} />
              <Route path="publishing" element={<PublishingSettingsPage />} />
              <Route path="security" element={<SecuritySettingsPage />} />
              <Route path="people" element={<PeopleSettingsPage />} />
              <Route path="sync" element={<Navigate to="../publishing" replace />} />
            </Route>
          </Route>
          
          <Route path="*" element={<div>404 - Page Not Found</div>} />
              </Routes>
            </Suspense>
            <Toaster richColors position="top-center" />
            <BackupReminderToast />
            <VerifyEmailDialogHost />
            <TermsDialogHost />
    </>
  );
}
