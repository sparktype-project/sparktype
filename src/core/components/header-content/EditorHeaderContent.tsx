// src/core/components/header-content/EditorHeaderContent.tsx

import { type ReactNode, useCallback, useEffect, useMemo, useState } from 'react';
import { useParams, Link, useLocation } from 'react-router-dom';

// State Management
import { useUIStore } from '@/core/state/uiStore';
import { useAppStore } from '@/core/state/useAppStore';
import { type AppStore } from '@/core/state/useAppStore';

// UI Components & Icons
import { Button } from '@/core/components/ui/button';
import { ArrowLeft, Eye, PanelLeft, PanelRight } from 'lucide-react';

// Components
import PublishDialog from '@/features/editor/components/publish/PublishDialog';
import ScheduleReadyIndicator from '@/features/editor/components/publish/ScheduleReadyIndicator';
import { SyncStatusIndicator } from '@/features/editor/components/SyncStatusIndicator';
import { ServicesSyncIndicator } from '@/features/sync/ServicesSyncIndicator';
import { TooltipTrigger, Tooltip, TooltipContent } from '@/core/components/ui/tooltip';
import { getPreviewPath } from '@/features/shell/previewPath';

interface EditorHeaderContentProps {
  actions?: ReactNode;
  /** The page state shown on the left, in place of the site title. */
  status?: ReactNode;
  siteId?: string;
  /** A link back to the screen the editor was opened from; replaces the page-tree toggle. */
  backTo?: { to: string; label: string };
  /** Opens and closes the Page settings drawer; when given it replaces the sidebar toggles. */
  onToggleDrawer?: () => void;
  drawerOpen?: boolean;
}

export default function EditorHeaderContent({ actions, status, siteId: propSiteId, backTo, onToggleDrawer, drawerOpen }: EditorHeaderContentProps) {
  const { siteId = propSiteId || '' } = useParams<{ siteId: string }>();
  const location = useLocation();
  const [isPublishOpen, setIsPublishOpen] = useState(false);

  // The dialog's progress is local to it, so it must not outlive the page it was opened on.
  useEffect(() => setIsPublishOpen(false), [location.pathname]);

  // Get site and UI state from the global stores
  const site = useAppStore(useCallback((state: AppStore) => state.getSiteById(siteId), [siteId]));
  const { toggleLeftSidebar, toggleRightSidebar, isLeftAvailable, isRightAvailable } = useUIStore((state) => state.sidebar);

  // Preview the open page, or the homepage away from content pages
  const viewLink = useMemo(() => {
    const homepageFile = site?.contentFiles?.find(f => f.frontmatter.homepage === true);
    const homepageSlug = homepageFile
      ? homepageFile.path.replace(/^content\//, '').replace(/\.md$/, '')
      : null;
    return getPreviewPath(siteId, location.pathname, homepageSlug);
  }, [location.pathname, siteId, site]);

  // Render a placeholder if site data isn't loaded yet
  if (!site) {
    return (
      <div className="flex-1 text-lg text-muted-foreground">Loading...</div>
    );
  }

  return (
    <>
      <div className="flex items-center gap-2">
        {backTo && (
          <Link to={backTo.to} className="flex items-center gap-2 rounded-sm px-1 py-1 text-sm hover:bg-accent">
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            {backTo.label}
          </Link>
        )}
        {/* Left sidebar toggle button */}
        {!backTo && isLeftAvailable && (
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="ghost"
                size="sm"
                className="h-8 w-8 p-0 hover:cursor-pointer"
                onClick={toggleLeftSidebar}
                aria-label="Pages"
              >
                <PanelLeft className="h-5 w-5" />
              </Button>
            </TooltipTrigger>
            <TooltipContent>
              <p>Pages</p>
            </TooltipContent>
          </Tooltip>

        )}
      </div>

      <div
        className="flex-1 text-sm text-muted-foreground truncate"
      >
        <div className="ml-4">
          {status ?? <span className="font-bold text-foreground">{site.manifest.title}</span>}
        </div>
      </div>

      <div className="flex items-center justify-end gap-2">
        {/* Context-specific actions (passed by the page) */}
        <div>
          {actions}
        </div>

        <ScheduleReadyIndicator siteId={siteId} refreshKey={isPublishOpen} onPublish={() => setIsPublishOpen(true)} />

        {/* GitHub sync status indicator */}
        <SyncStatusIndicator siteId={siteId} site={site} />

        {/* Sparktype Services sync status */}
        <div>
          <ServicesSyncIndicator siteId={siteId} />
        </div>



        <Button
          size="sm"
          variant="ghost"
          asChild
          className="gap-1.5"
          aria-label="Preview"
        >
          <Link to={viewLink}>
            <Eye className="h-4 w-4 md:hidden" aria-hidden="true" />
            <span className="hidden md:inline">Preview</span>
          </Link>
        </Button>

        <Button
          size="sm"
          className="rounded-full px-4"
          onClick={() => setIsPublishOpen(true)}
        >
          Publish
        </Button>
        <PublishDialog siteId={siteId} open={isPublishOpen} onOpenChange={setIsPublishOpen} />


        {/* Page settings drawer toggle */}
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
        {/* Right sidebar toggle button */}
        {!onToggleDrawer && isRightAvailable && (
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="ghost"
                size="sm"
                className="h-8 w-8 p-0 hover:cursor-pointer"
                onClick={toggleRightSidebar}
                aria-label="Page settings"
              >
                <PanelRight className="h-5 w-5" />
              </Button>
            </TooltipTrigger>
            <TooltipContent>
              <p>Page settings</p>
            </TooltipContent>
          </Tooltip>

        )}
      </div>
    </>
  );
}