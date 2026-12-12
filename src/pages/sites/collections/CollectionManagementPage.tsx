

import { useMemo, useCallback, useState } from 'react';
import { Link, useParams, useNavigate } from 'react-router-dom';

// Global State
import { useAppStore } from '@/core/state/useAppStore';
import { EditorProvider } from '@/features/editor/contexts/EditorProvider';

// Services
import { getCollection } from '@/core/services/collections.service';

// UI Components
import { Button } from '@/core/components/ui/button';
import { ArrowLeft, ChevronRight, Loader2, Settings } from 'lucide-react';
import ScreenDrawer from '@/features/shell/ScreenDrawer';
import CollectionItemList from '@/features/editor/components/CollectionItemList';
import CollectionSettingsSidebar from '@/features/editor/components/CollectionSettingsSidebar';
import { CollectionErrorBoundary } from '@/features/editor/components/ErrorBoundary';

/**
 * Loading skeleton for collection management
 */
function CollectionLoadingSkeleton() {
  return (
    <div className="flex h-full w-full flex-col items-center justify-center gap-4 p-6">
      <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
      <p className="text-muted-foreground">Loading collection</p>
    </div>
  );
}

/**
 * Collection not found component
 */
function CollectionNotFound({ siteId, collectionId }: { siteId: string; collectionId: string }) {
  const navigate = useNavigate();

  return (
    <div className="flex h-full w-full flex-col items-center justify-center gap-4 p-6">
      <div className="text-center">
        <h2 className="text-2xl font-bold mb-2">Collection not found</h2>
        <p className="text-muted-foreground mb-6">
          The collection "{collectionId}" could not be found.
        </p>
        <Button onClick={() => navigate(`/sites/${siteId}/collections`)}>
          <ArrowLeft className="h-4 w-4 mr-2" />
          All collections
        </Button>
      </div>
    </div>
  );
}

/**
 * The internal component that contains the core collection management logic.
 */
function CollectionManagementPageInternal() {
  const { siteId = '', collectionId = '' } = useParams<{ siteId: string; collectionId: string }>();

  const site = useAppStore(useCallback((state) => state.getSiteById(siteId), [siteId]));
  const collection = useMemo(() => site ? getCollection(site.manifest, collectionId) : null, [site, collectionId]);

  const [settingsOpen, setSettingsOpen] = useState(false);

  if (!site) return <CollectionLoadingSkeleton />;
  if (!collection) return <CollectionNotFound siteId={siteId} collectionId={collectionId} />;

  const pageTitle = `${collection.name} | ${site.manifest.title || 'Sparktype'}`;

  return (
    <>
      <title>{pageTitle}</title>
      <div className="relative flex h-full w-full">
        <div className="min-w-0 flex-1 overflow-y-auto">
          <div className="mx-auto max-w-[1000px] p-6 md:p-10">
            <div className="mb-6">
              <nav aria-label="Breadcrumb" className="mb-1 flex items-center gap-1 text-sm text-muted-foreground">
                <Link to={`/sites/${siteId}/collections`} className="hover:text-foreground hover:underline">Collections</Link>
                <ChevronRight className="h-3 w-3" aria-hidden="true" />
              </nav>
              <div className="flex items-center justify-between">
                <h1 className="text-3xl font-bold">{collection.name}</h1>
                <Button
                  id="collection-settings-toggle"
                  variant="outline"
                  className="rounded-full"
                  aria-expanded={settingsOpen}
                  onClick={() => setSettingsOpen(true)}
                >
                  <Settings className="h-4 w-4" aria-hidden="true" />
                  Settings
                </Button>
              </div>
              {typeof collection.settings?.description === 'string' && (
                <p className="mt-1 text-muted-foreground">{collection.settings.description}</p>
              )}
            </div>
            <CollectionItemList siteId={siteId} collectionId={collectionId} />
          </div>
        </div>
        <ScreenDrawer
          open={settingsOpen}
          onOpenChange={setSettingsOpen}
          title="Collection settings"
          returnFocusId="collection-settings-toggle"
        >
          <CollectionSettingsSidebar siteId={siteId} collectionId={collectionId} />
        </ScreenDrawer>
      </div>
    </>
  );
}

export default function CollectionManagementPage() {
  return (<CollectionErrorBoundary><EditorProvider><CollectionManagementPageInternal /></EditorProvider></CollectionErrorBoundary>);
}