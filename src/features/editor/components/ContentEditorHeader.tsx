// src/features/editor/components/ContentEditorHeader.tsx

import { useCallback, useMemo, type ReactNode } from 'react';
import { Link, useLocation, useParams } from 'react-router-dom';

import { useAppStore } from '@/core/state/useAppStore';
import type { AppStore } from '@/core/state/useAppStore';
import { Button } from '@/core/components/ui/button';
import { ArrowLeft, Eye, PanelRight } from 'lucide-react';
import { getPreviewPath } from '@/features/shell/previewPath';

interface ContentEditorHeaderProps {
  /** The page's Publish / Unpublish / Update controls. */
  actions?: ReactNode;
  /** The page state shown on the left, in place of the site title. */
  status?: ReactNode;
  /** A link back to the screen the editor was opened from. */
  backTo?: { to: string; label: string };
  /** Opens and closes the Page settings drawer. */
  onToggleDrawer?: () => void;
  drawerOpen?: boolean;
}

/**
 * The content editor's header: back, the page state, then Preview, the page actions and the
 * Page settings toggle. It deliberately has no site-level publishing controls; a whole site is
 * taken online and offline from the site itself, not from a page.
 */
export default function ContentEditorHeader({
  actions,
  status,
  backTo,
  onToggleDrawer,
  drawerOpen,
}: ContentEditorHeaderProps) {
  const { siteId = '' } = useParams<{ siteId: string }>();
  const location = useLocation();

  const site = useAppStore(useCallback((state: AppStore) => state.getSiteById(siteId), [siteId]));

  // Preview the open page, or the homepage away from content pages.
  const viewLink = useMemo(() => {
    const homepageFile = site?.contentFiles?.find((file) => file.frontmatter.homepage === true);
    const homepageSlug = homepageFile
      ? homepageFile.path.replace(/^content\//, '').replace(/\.md$/, '')
      : null;
    return getPreviewPath(siteId, location.pathname, homepageSlug);
  }, [location.pathname, siteId, site]);

  if (!site) {
    return <div className="flex-1 text-lg text-muted-foreground">Loading...</div>;
  }

  const target = backTo ?? { to: `/sites/${siteId}/pages`, label: 'Pages' };

  return (
    <>
      <div className="flex items-center gap-2">
        <Button variant="ghost" size="sm" className="h-8 w-8 p-0 hover:cursor-pointer" asChild>
          <Link to={target.to} aria-label="Back to pages">
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          </Link>
        </Button>
      </div>

      <div className="flex-1 truncate text-sm text-muted-foreground">
        <div className="ml-4">
          {status ?? <span className="font-bold text-foreground">{site.manifest.title}</span>}
        </div>
      </div>

      <div className="flex items-center justify-end gap-2">
        {actions}

        <Button size="sm" variant="ghost" asChild className="gap-1.5" aria-label="Preview">
          <Link to={viewLink}>
            <Eye className="h-4 w-4 md:hidden" aria-hidden="true" />
            <span className="hidden md:inline">Preview</span>
          </Link>
        </Button>

        {onToggleDrawer && (
          <Button
            variant="ghost"
            size="sm"
            className={`h-8 w-8 p-0 hover:cursor-pointer ${drawerOpen ? 'bg-accent' : ''}`}
            onClick={onToggleDrawer}
            id="page-settings-toggle"
            aria-controls="page-settings-drawer"
            aria-label="Page settings"
            aria-expanded={!!drawerOpen}
          >
            <PanelRight className="h-5 w-5" />
          </Button>
        )}
      </div>
    </>
  );
}
