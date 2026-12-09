import { useCallback, useMemo } from 'react';
import { Link, useLocation, useParams } from 'react-router-dom';
import { ArrowLeft, ExternalLink, Eye } from 'lucide-react';
import { useAppStore } from '@/core/state/useAppStore';
import type { AppStore } from '@/core/state/useAppStore';
import { Button } from '@/core/components/ui/button';
import { cn } from '@/core/libraries/utils';
import { AccountMenu } from './AccountMenu';
import { QuickAddMenu } from './QuickAddMenu';
import { SiteSearch } from './search/SiteSearch';
import { getPreviewPath } from './previewPath';
import { useSiteStatus } from './useSiteStatus';

/** The header every site screen shows unless the screen supplies its own (the editor does). */
export default function AppHeaderContent() {
  const { siteId = '' } = useParams<{ siteId: string }>();
  const location = useLocation();
  const site = useAppStore(useCallback((state: AppStore) => state.getSiteById(siteId), [siteId]));
  const status = useSiteStatus(siteId);

  const previewPath = useMemo(() => {
    const homepageFile = site?.contentFiles?.find((file) => file.frontmatter.homepage === true);
    const homepageSlug = homepageFile
      ? homepageFile.path.replace(/^content\//, '').replace(/\.md$/, '')
      : null;
    return getPreviewPath(siteId, location.pathname, homepageSlug);
  }, [site?.contentFiles, siteId, location.pathname]);

  if (!site) return null;

  return (
    <div className="flex w-full items-center gap-3">
      <div className="flex min-w-0 items-center gap-3">
        <Button asChild variant="ghost" size="sm" className="gap-1.5 px-2">
          <Link to="/">
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            Sites
          </Link>
        </Button>
        <span className="truncate text-sm font-semibold">{site.manifest.title}</span>
        {status.kind !== 'loading' && (
          <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <span
              aria-hidden="true"
              className={cn('h-2 w-2 rounded-full', status.kind === 'published' ? 'bg-green-600' : 'bg-muted-foreground/50')}
            />
            {status.label}
          </span>
        )}
      </div>

      <div className="flex flex-1 justify-center">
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

        {status.liveUrl ? (
          <Button asChild variant="ghost" size="sm" className="gap-1.5" aria-label="View site">
            <a href={status.liveUrl} target="_blank" rel="noreferrer">
              <span className="hidden md:inline">View site</span>
              <ExternalLink className="h-4 w-4" aria-hidden="true" />
            </a>
          </Button>
        ) : (
          <Button type="button" variant="ghost" size="sm" className="gap-1.5" disabled aria-disabled="true" aria-label="View site">
            <span className="hidden md:inline">View site</span>
            <ExternalLink className="h-4 w-4" aria-hidden="true" />
          </Button>
        )}

        <AccountMenu siteId={siteId} />
      </div>
    </div>
  );
}
