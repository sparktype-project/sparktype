

import { useMemo, useCallback, useState } from 'react';
import { Link, useParams, useNavigate } from 'react-router-dom';

// Global State
import { useAppStore } from '@/core/state/useAppStore';
import { EditorProvider } from '@/features/editor/contexts/EditorProvider';

// Services
import { getTagGroup } from '@/core/services/tagGroups.service';

// UI Components
import { Button } from '@/core/components/ui/button';
import { ArrowLeft, ChevronRight, Loader2, Settings } from 'lucide-react';
import ScreenDrawer from '@/features/shell/ScreenDrawer';
import TagGroupSettingsSidebar from '@/features/editor/components/TagGroupSettingsSidebar';
import TagList from '@/features/editor/components/TagList';
import { CollectionErrorBoundary } from '@/features/editor/components/ErrorBoundary';

/**
 * Loading skeleton for tag group management
 */
function TagGroupLoadingSkeleton() {
  return (
    <div className="flex h-full w-full flex-col items-center justify-center gap-4 p-6">
      <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
      <p className="text-muted-foreground">Loading tag group</p>
    </div>
  );
}

/**
 * Tag group not found component
 */
function TagGroupNotFound({ siteId, tagGroupId }: { siteId: string; tagGroupId: string }) {
  const navigate = useNavigate();

  return (
    <div className="flex h-full w-full flex-col items-center justify-center gap-4 p-6">
      <div className="text-center">
        <h2 className="text-2xl font-bold mb-2">Tag group not found</h2>
        <p className="text-muted-foreground mb-6">
          The tag group "{tagGroupId}" could not be found.
        </p>
        <Button onClick={() => navigate(`/sites/${siteId}/taggroups`)}>
          <ArrowLeft className="h-4 w-4 mr-2" />
          All tag groups
        </Button>
      </div>
    </div>
  );
}

/**
 * The internal component that contains the core tag group management logic.
 */
function TagGroupManagementPageInternal() {
  const { siteId = '', tagGroupId = '' } = useParams<{ siteId: string; tagGroupId: string }>();

  const site = useAppStore(useCallback((state) => state.getSiteById(siteId), [siteId]));
  const tagGroup = useMemo(() => site ? getTagGroup(site.manifest, tagGroupId) : null, [site, tagGroupId]);

  const [settingsOpen, setSettingsOpen] = useState(false);

  if (!site) return <TagGroupLoadingSkeleton />;
  if (!tagGroup) return <TagGroupNotFound siteId={siteId} tagGroupId={tagGroupId} />;

  const pageTitle = `Managing: ${tagGroup.name} | ${site.manifest.title || 'Sparktype'}`;

  return (
    <>
      <title>{pageTitle}</title>
      <div className="relative flex h-full w-full">
        <div className="min-w-0 flex-1 overflow-y-auto">
          <div className="mx-auto max-w-[1000px] p-6 md:p-10">
            <div className="mb-6">
              <nav aria-label="Breadcrumb" className="mb-1 flex items-center gap-1 text-sm text-muted-foreground">
                <Link to={`/sites/${siteId}/taggroups`} className="hover:text-foreground hover:underline">Tags</Link>
                <ChevronRight className="h-3 w-3" aria-hidden="true" />
              </nav>
              <div className="flex items-center justify-between">
                <h1 className="text-3xl font-bold">{tagGroup.name}</h1>
                <Button
                  id="taggroup-settings-toggle"
                  variant="outline"
                  className="rounded-full"
                  aria-expanded={settingsOpen}
                  onClick={() => setSettingsOpen(true)}
                >
                  <Settings className="h-4 w-4" aria-hidden="true" />
                  Settings
                </Button>
              </div>
              {tagGroup.description && (
                <p className="mt-1 text-muted-foreground">{tagGroup.description}</p>
              )}
            </div>
            <TagList siteId={siteId} tagGroupId={tagGroupId} />
          </div>
        </div>
        <ScreenDrawer
          open={settingsOpen}
          onOpenChange={setSettingsOpen}
          title="Tag group settings"
          returnFocusId="taggroup-settings-toggle"
        >
          <TagGroupSettingsSidebar siteId={siteId} tagGroupId={tagGroupId} />
        </ScreenDrawer>
      </div>
    </>
  );
}

export default function TagGroupManagementPage() {
  return (<CollectionErrorBoundary><EditorProvider><TagGroupManagementPageInternal /></EditorProvider></CollectionErrorBoundary>);
}