/**
 * The sites page shell: the sidebar of filters beside the page, which renders its own header and
 * scrolls its own content. Same two-column pattern as the editor's `SiteLayout`.
 */
import { Outlet } from 'react-router-dom';
import { cloudSiteCount, useAccountStore } from '@/core/services/sync/accountStore';
import { SitesSidebar } from './SitesSidebar';
import { useSiteRows } from './useSiteRows';

export function SitesLayout() {
  const { counts } = useSiteRows();
  const status = useAccountStore((state) => state.status);
  const billing = useAccountStore((state) => state.billing);
  const remoteSites = useAccountStore((state) => state.remoteSites);

  const signedIn = status === 'signed-in';
  const max = billing?.limits.maxSites;
  const cloudUsage =
    signedIn && remoteSites !== null && typeof max === 'number'
      ? { used: cloudSiteCount({ status, billing, remoteSites }), max }
      : null;

  return (
    <div className="relative flex h-screen overflow-hidden">
      <SitesSidebar
        counts={{ all: counts.total, cloud: counts.cloud, local: counts.local }}
        signedIn={signedIn}
        cloudUsage={cloudUsage}
      />
      <div className="flex min-w-0 flex-1 flex-col md:ml-[220px]">
        <main className="flex-1 overflow-hidden pb-16 md:pb-0">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
