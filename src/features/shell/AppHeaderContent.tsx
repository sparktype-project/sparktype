import { useCallback, useMemo, useState } from 'react';
import { Link, useLocation, useParams } from 'react-router-dom';
import { ArrowLeft, ExternalLink, Eye } from 'lucide-react';
import { useAppStore } from '@/core/state/useAppStore';
import type { AppStore } from '@/core/state/useAppStore';
import { Button } from '@/core/components/ui/button';
import PublishDialog from '@/features/editor/components/publish/PublishDialog';
import { useSiteOnlineState } from '@/features/sites/useSiteOnlineState';
import { AccountMenu } from './AccountMenu';
import { QuickAddMenu } from './QuickAddMenu';
import { SiteSearch } from './search/SiteSearch';
import { SiteStatusBadge } from './SiteStatusBadge';
import { getPreviewPath } from './previewPath';

/** The header every site screen shows unless the screen supplies its own (the editor does). */
export default function AppHeaderContent() {
  const { siteId = '' } = useParams<{ siteId: string }>();
  const location = useLocation();
  const site = useAppStore(useCallback((state: AppStore) => state.getSiteById(siteId), [siteId]));
  const onlineState = useSiteOnlineState(siteId);
  const [isPublishOpen, setIsPublishOpen] = useState(false);

  const previewPath = useMemo(() => {
    const homepageFile = site?.contentFiles?.find((file) => file.frontmatter.homepage === true);
    const homepageSlug = homepageFile
      ? homepageFile.path.replace(/^content\//, '').replace(/\.md$/, '')
      : null;
    return getPreviewPath(siteId, location.pathname, homepageSlug);
  }, [site?.contentFiles, siteId, location.pathname]);

  if (!site) return null;

  const isLocal = onlineState.kind === 'local';
  const viewSiteHref = onlineState.kind === 'cloud' && onlineState.online ? onlineState.siteUrl : null;

  return (
    <div className="flex w-full items-center gap-3">
      <div className="flex min-w-0 flex-1 items-center gap-3 md:flex-none">
        <Button asChild variant="ghost" size="sm" className="gap-1.5 px-2 md:hidden">
          <Link to="/">
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            <span className="max-sm:sr-only">Sites</span>
          </Link>
        </Button>
        <span className="truncate text-sm font-semibold">{site.manifest.title}</span>
        <span className="max-sm:hidden"><SiteStatusBadge siteId={siteId} /></span>
      </div>

      <div className="flex md:flex-1 md:justify-center">
        <SiteSearch siteId={siteId} />
      </div>

      <div className="flex items-center gap-1">
        <QuickAddMenu siteId={siteId} />

        <Button asChild variant="ghost" size="sm" className="gap-1.5" aria-label="Preview">
          <Link to={previewPath}>
            <Eye className="h-4 w-4 md:hidden" aria-hidden="true" />
            <span className="hidden md:inline">Preview</span>
          </Link>
        </Button>

        {viewSiteHref ? (
          <Button asChild variant="ghost" size="sm" className="gap-1.5" aria-label="View site">
            <a href={viewSiteHref} target="_blank" rel="noreferrer">
              <span className="hidden md:inline">View site</span>
              <ExternalLink className="h-4 w-4" aria-hidden="true" />
            </a>
          </Button>
        ) : null}

        {isLocal ? (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="gap-1.5"
            onClick={() => setIsPublishOpen(true)}
          >
            Publish site
          </Button>
        ) : null}

        <AccountMenu siteId={siteId} />
      </div>

      {isLocal ? (
        <PublishDialog siteId={siteId} open={isPublishOpen} onOpenChange={setIsPublishOpen} />
      ) : null}
    </div>
  );
}
