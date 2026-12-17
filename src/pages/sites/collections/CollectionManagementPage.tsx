

import { useMemo, useCallback, useState } from 'react';
import { Link, useParams, useNavigate } from 'react-router-dom';

// Global State
import { useAppStore } from '@/core/state/useAppStore';
import { EditorProvider } from '@/features/editor/contexts/EditorProvider';

// Services
import { getCollection } from '@/core/services/collections.service';
import { getListingPages } from '@/core/services/collectionPage.service';
import { toast } from 'sonner';

// UI Components
import { Button } from '@/core/components/ui/button';
import { ArrowLeft, ChevronRight, Loader2, Settings } from 'lucide-react';
import ScreenDrawer from '@/features/shell/ScreenDrawer';
import CollectionItemList from '@/features/editor/components/CollectionItemList';
import CollectionSettingsSidebar from '@/features/editor/components/CollectionSettingsSidebar';
import NewPageDialog from '@/features/editor/components/NewPageDialog';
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
  const navigate = useNavigate();

  const site = useAppStore(useCallback((state) => state.getSiteById(siteId), [siteId]));
  const createCollectionPage = useAppStore((state) => state.createCollectionPage);
  const collection = useMemo(() => site ? getCollection(site.manifest, collectionId) : null, [site, collectionId]);
  const listings = useMemo(
    () => (site ? getListingPages(site, collectionId) : []),
    [site, collectionId],
  );

  const [settingsOpen, setSettingsOpen] = useState(false);
  const [newPageOpen, setNewPageOpen] = useState(false);
  const [isAddingPage, setIsAddingPage] = useState(false);

  if (!site) return <CollectionLoadingSkeleton />;
  if (!collection) return <CollectionNotFound siteId={siteId} collectionId={collectionId} />;

  const handleAddPage = async () => {
    if (isAddingPage) return;
    setIsAddingPage(true);
    try {
      const result = await createCollectionPage(siteId, { collectionId });
      if (result.ok) {
        navigate(`/sites/${siteId}/edit/content/${result.slug}`);
        return;
      }
      if (result.reason === 'address-taken') {
        toast.error(
          `A page at /${collectionId} already exists. Add a page from Pages and choose another address.`,
        );
      } else {
        toast.error('Failed to create page.');
      }
    } catch (error) {
      toast.error(`Failed to create page: ${(error as Error).message}`);
    } finally {
      setIsAddingPage(false);
    }
  };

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
            {listings.length === 0 ? (
              <div className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-lg border p-4">
                <p className="text-sm text-muted-foreground">
                  No page shows this collection yet. Add one to list its items on your site.
                </p>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => void handleAddPage()}
                  disabled={isAddingPage}
                >
                  Add page
                </Button>
              </div>
            ) : (
              <div className="mb-6 flex flex-wrap items-center gap-2 text-sm">
                <span className="text-muted-foreground">Shown on</span>
                <span className="flex flex-wrap items-center gap-1">
                  {listings.map((page, index) => (
                    <span key={page.path} className="inline-flex items-center gap-1">
                      {index > 0 && <span aria-hidden="true">,</span>}
                      <Link
                        to={`/sites/${siteId}/edit/content/${page.slug}`}
                        className="text-foreground hover:underline"
                      >
                        {page.title}
                      </Link>
                    </span>
                  ))}
                </span>
                <Button
                  type="button"
                  variant="link"
                  className="h-auto p-0"
                  onClick={() => setNewPageOpen(true)}
                >
                  Add another page
                </Button>
              </div>
            )}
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
      <NewPageDialog
        siteId={siteId}
        open={newPageOpen}
        onOpenChange={setNewPageOpen}
        initial={{ kind: 'collection', collectionId }}
      />
    </>
  );
}

export default function CollectionManagementPage() {
  return (<CollectionErrorBoundary><EditorProvider><CollectionManagementPageInternal /></EditorProvider></CollectionErrorBoundary>);
}