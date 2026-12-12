// src/pages/HomePageDashboard.tsx

import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';

// State Management
import { useAppStore } from '@/core/state/useAppStore';
import { type AppStore } from '@/core/state/useAppStore';
import { type LocalSiteData } from '@/core/types';

// Services
import { importSiteFromZip } from '@/core/services/siteBackup.service';
import BackupReminderBanner from '@/features/backup/BackupReminderBanner';
import StorageNoticeBanner from '@/features/backup/StorageNoticeBanner';
import { useBackupExport } from '@/features/backup/useBackupExport';
import { restoreImportedImageRegistry } from '@/core/services/backup/backupImport';
import { MEDIA_INDEX_PATH } from '@/core/services/backup/backupFormat';
import { importSiteFromGitHub, importSiteFromUrl } from '@/core/services/remoteImport.service';
import { saveAllImageAssetsForSite, getManifestById } from '@/core/services/localFileSystem.service';
import { cloudSiteCount, useAccountStore } from '@/core/services/sync/accountStore';

// UI Components & Icons
import { Button } from '@/core/components/ui/button';
import { toast } from 'sonner';
import {
  AlertCircle,
  Cloud,
  CreditCard,
  Github,
  Globe,
  LogOut,
  MoreVertical,
  Upload,
  ChevronDown,
  User,
} from 'lucide-react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/core/components/ui/dropdown-menu';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/core/components/ui/alert-dialog';
import ImportModal, { type ImportModalMode } from '@/core/components/ImportModal';
import UnifiedHeader from '@/core/components/UnifiedHeader';
import { SignInDialog } from '@/features/sync/SignInDialog';
import { CreateSiteDialog, type CreateSiteDialogInitial } from '@/features/sites/CreateSiteDialog';
import { OpenCloudSiteDialog } from '@/features/sites/OpenCloudSiteDialog';
import { MoveToCloudDialog, type MoveToCloudDialogInitial } from '@/features/sites/MoveToCloudDialog';
import type { MoveResumeRequest } from '@/features/sites/useSignInResume';
import { DeleteSiteDialog } from '@/features/sites/DeleteSiteDialog';
import { BillingBanner, useFixBilling } from '@/features/sites/BillingBanner';
import { useTakeSiteOffline } from '@/features/sites/TakeSiteOfflineDialog';
import { sitePublishPath } from '@/features/publishing/routes';
import { SitesToolbar } from '@/features/sites/SitesToolbar';
import { SitesTable } from '@/features/sites/SitesTable';
import { useSiteRows } from '@/features/sites/useSiteRows';
import { useSignInResume, rememberLastSignInEmail } from '@/features/sites/useSignInResume';
import { duplicateSiteAsLocal } from '@/features/sites/duplicateSiteAsLocal';
import { toastDeleteFailed, toastLocalCopyReady, toastSiteDeleted } from '@/features/sites/siteToasts';
import { filterRows, type SiteFilter, type SiteRow } from '@/features/sites/siteRows';

function initialsFor(email: string | null): string {
  if (!email) return '?';
  const local = email.split('@')[0] ?? '';
  const parts = local.split(/[._-]+/).filter(Boolean);
  const letters =
    parts.length >= 2 ? `${parts[0][0]}${parts[1][0]}` : local.slice(0, 2);
  return letters.toUpperCase() || '?';
}

/** Shown when a destructive row action is confirmed after the site became a cloud site. */
const CLOUD_ROW_NOTICE = 'This site is now on Sparktype Cloud. Remove it from its settings.';

export default function HomePageDashboard() {
  const navigate = useNavigate();

  // Focused selectors: subscribing to the bare store re-rendered this page on every
  // unrelated update (activeSiteId, slug tracking, initialisation). Actions are stable
  // references, so selecting them individually adds no re-renders of its own.
  const sites = useAppStore((state: AppStore) => state.sites);
  const getSiteById = useAppStore((state: AppStore) => state.getSiteById);
  const addSite = useAppStore((state: AppStore) => state.addSite);
  const updateSiteSecrets = useAppStore((state: AppStore) => state.updateSiteSecrets);
  const deleteSiteAndState = useAppStore((state: AppStore) => state.deleteSiteAndState);
  const authenticateForSite = useAppStore((state: AppStore) => state.authenticateForSite);

  const accountStatus = useAccountStore((state) => state.status);
  const accountEmail = useAccountStore((state) => state.email);
  const billingSummary = useAccountStore((state) => state.billing);
  const remoteSites = useAccountStore((state) => state.remoteSites);
  const refreshAccount = useAccountStore((state) => state.refresh);
  const refreshRemoteSites = useAccountStore((state) => state.refreshRemoteSites);
  const signOut = useAccountStore((state) => state.signOut);

  const { rows, counts, remoteStatus, billing } = useSiteRows();
  const fixBilling = useFixBilling();
  const exportBackup = useBackupExport();
  const { requestTakeOffline, takeOfflineDialog } = useTakeSiteOffline();

  const [filter, setFilter] = useState<SiteFilter>('all');
  const [query, setQuery] = useState('');
  const [isImporting, setIsImporting] = useState(false);
  const [isOverwriteDialogOpen, setIsOverwriteDialogOpen] = useState(false);
  const [importedData, setImportedData] = useState<
    (LocalSiteData & { imageAssetsToSave?: Record<string, Blob> }) | null
  >(null);
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [createInitial, setCreateInitial] = useState<CreateSiteDialogInitial | undefined>();
  const [isSignInOpen, setIsSignInOpen] = useState(false);
  const [signInInitialState, setSignInInitialState] = useState<
    'expired' | 'expired-forgot' | 'verification-expired' | undefined
  >();
  const [signInEmail, setSignInEmail] = useState<string | undefined>();
  const [activeImportModal, setActiveImportModal] = useState<ImportModalMode | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<SiteRow | null>(null);
  const [openTarget, setOpenTarget] = useState<SiteRow | null>(null);
  // The local site a move to Sparktype Cloud is for. A request can arrive before the rows are
  // built (a return from sign-in or payment), so the site is looked up from the rows each render.
  const [moveRequest, setMoveRequest] = useState<
    ({ localSiteId: string } & MoveToCloudDialogInitial) | null
  >(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const moveSite = moveRequest
    ? (rows.find((candidate) => candidate.localSiteId === moveRequest.localSiteId) ?? null)
    : null;
  const signedIn = accountStatus === 'signed-in';
  const cloudCountKnown = signedIn && remoteSites !== null;
  const cloudCount = cloudSiteCount({ status: accountStatus, billing: billingSummary, remoteSites });
  const maxSites = billingSummary?.limits.maxSites ?? 10;
  const isCloudLoading = signedIn && remoteStatus === 'loading' && remoteSites === null;
  const hasSites = rows.length > 0 || isCloudLoading;

  const openCreateSite = useCallback((initial?: CreateSiteDialogInitial) => {
    setCreateInitial(initial);
    setIsCreateOpen(true);
  }, []);

  const openSignIn = useCallback((email?: string) => {
    setSignInEmail(email);
    setSignInInitialState(undefined);
    setIsSignInOpen(true);
  }, []);

  const handleCreateOpenChange = (open: boolean) => {
    setIsCreateOpen(open);
    if (!open) setCreateInitial(undefined);
  };

  const handleSignInOpenChange = (open: boolean) => {
    setIsSignInOpen(open);
    if (!open) {
      setSignInInitialState(undefined);
      setSignInEmail(undefined);
    }
  };

  // A magic link usually opens a fresh tab: refresh the account as soon as the page mounts.
  useEffect(() => {
    void refreshAccount();
  }, [refreshAccount]);

  const handleResumeCreate = useCallback(
    (initial: CreateSiteDialogInitial) => openCreateSite(initial),
    [openCreateSite],
  );

  const handleResumeMove = useCallback((request: MoveResumeRequest) => {
    setMoveRequest(request);
  }, []);

  const handleResumeExpired = useCallback(
    (email: string | null, options: { forgotPassword: boolean }) => {
      setSignInEmail(email ?? undefined);
      setSignInInitialState(options.forgotPassword ? 'expired-forgot' : 'expired');
      setIsSignInOpen(true);
    },
    [],
  );

  const handleResumeVerificationExpired = useCallback(
    (email: string | null) => {
      setSignInEmail(email ?? undefined);
      setSignInInitialState('verification-expired');
      setIsSignInOpen(true);
    },
    [],
  );

  useSignInResume({
    signedIn,
    onCreateCloud: handleResumeCreate,
    onMoveToCloud: handleResumeMove,
    onExpired: handleResumeExpired,
    onVerificationExpired: handleResumeVerificationExpired,
  });

  const finishImport = useCallback(
    async (data: LocalSiteData & { imageAssetsToSave?: Record<string, Blob> }) => {
      const { imageAssetsToSave, ...siteDataToSave } = data;
      const { siteId } = siteDataToSave;
      let clearedPreviousSite = false;
      try {
        // Importing replaces the target site: if a site already occupies this
        // siteId, clear it (blobs, derivatives, image registry, data files,
        // secrets) before writing the imported data, so no stale original survives
        // an overwrite. Checked against storage, not just the loaded store. The
        // archive is fully validated and parsed in memory first, so nothing is
        // cleared unless the import can actually be written.
        if (await getManifestById(siteId)) {
          await deleteSiteAndState(siteId);
          clearedPreviousSite = true;
        }
        await addSite(siteDataToSave);
        if (siteDataToSave.secrets) {
          await updateSiteSecrets(siteId, siteDataToSave.secrets);
        }
        if (imageAssetsToSave) {
          await saveAllImageAssetsForSite(siteId, imageAssetsToSave);
        }
        // Only now can the registry be rebuilt from the imported media index: the
        // teardown above deletes whatever registry existed, and this restores the
        // image metadata (dimensions, alt text, references) the archive carried.
        const mediaIndexJson = siteDataToSave.dataFiles?.[MEDIA_INDEX_PATH];
        if (mediaIndexJson) {
          await restoreImportedImageRegistry(siteId, mediaIndexJson);
        }
        toast.success(`Site "${data.manifest.title}" imported successfully!`);
      } catch (error) {
        console.error('Error finishing site import:', error);
        const lossNote = clearedPreviousSite
          ? ' The site that was already stored under this ID has been cleared; the backup file is untouched, so importing it again will retry from scratch.'
          : '';
        toast.error(`Failed to save imported site: ${(error as Error).message}${lossNote}`);
      }
    },
    [addSite, deleteSiteAndState, updateSiteSecrets],
  );

  const handleFileSelected = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    setIsImporting(true);
    toast.info('Importing site from backup...');
    try {
      const data = await importSiteFromZip(file);
      const existingSite = getSiteById(data.siteId);
      if (existingSite) {
        setImportedData(data);
        setIsOverwriteDialogOpen(true);
      } else {
        await finishImport(data);
      }
    } catch (error) {
      console.error('Error during site import:', error);
      toast.error(`Import failed: ${(error as Error).message}`);
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = '';
      setIsImporting(false);
    }
  };

  const handleOverwriteConfirm = async () => {
    if (importedData) await finishImport(importedData);
    setIsOverwriteDialogOpen(false);
    setImportedData(null);
  };

  const handleGitHubImport = async (repoUrl: string, branch?: string) => {
    setIsImporting(true);
    toast.info('Importing site from GitHub...');
    try {
      const data = await importSiteFromGitHub(repoUrl, branch);
      const existingSite = getSiteById(data.siteId);
      if (existingSite) {
        setImportedData(data);
        setIsOverwriteDialogOpen(true);
      } else {
        await finishImport(data);
      }
    } catch (error) {
      console.error('Error during GitHub import:', error);
      toast.error(`GitHub import failed: ${(error as Error).message}`);
    } finally {
      setIsImporting(false);
    }
  };

  const handleUrlImport = async (siteUrl: string) => {
    setIsImporting(true);
    toast.info('Importing site from URL...');
    try {
      const data = await importSiteFromUrl(siteUrl, authenticateForSite);
      const existingSite = getSiteById(data.siteId);
      if (existingSite) {
        setImportedData(data);
        setIsOverwriteDialogOpen(true);
      } else {
        await finishImport(data);
      }
    } catch (error) {
      console.error('Error during URL import:', error);
      toast.error(`URL import failed: ${(error as Error).message}`);
    } finally {
      setIsImporting(false);
    }
  };

  // Listen for global import trigger from menu
  useEffect(() => {
    const handleTriggerImport = () => {
      // Trigger file input directly for import
      fileInputRef.current?.click();
    };

    window.addEventListener('triggerImport', handleTriggerImport);
    return () => {
      window.removeEventListener('triggerImport', handleTriggerImport);
    };
  }, []);

  const handleSignOut = async () => {
    try {
      await signOut();
      toast.success('Signed out. Your sites on this device are unchanged.');
    } catch {
      // The account store keeps the signed-in state when the service did not confirm.
      toast.error("We couldn't sign you out. Check your connection and try again.");
    }
  };

  const handleOpen = (row: SiteRow) => {
    if (!row.localSiteId) return;
    navigate(`/sites/${row.localSiteId}/edit`);
  };

  const handleOpenRemote = (row: SiteRow) => {
    setOpenTarget(row);
  };

  const handleCloudOpened = async (siteId: string) => {
    // Refresh the app's site list from storage, then finish loading the new site.
    await useAppStore.getState().initializeSites();
    await useAppStore.getState().loadSite(siteId);
    setOpenTarget(null);
    navigate(`/sites/${siteId}/edit`);
  };

  const handleVisit = (row: SiteRow) => {
    if (!row.address) return;
    window.open(row.address.href, '_blank', 'noopener,noreferrer');
  };

  const handleSettings = (row: SiteRow) => {
    if (!row.localSiteId) return;
    navigate(`/sites/${row.localSiteId}/settings/publishing`);
  };

  const handleDownloadLocalCopy = async (row: SiteRow) => {
    if (!row.localSiteId) return;

    try {
      const copy = await duplicateSiteAsLocal(row.localSiteId);
      toastLocalCopyReady({
        name: copy.name,
        onOpen: () => navigate(`/sites/${copy.siteId}/edit`),
      });
    } catch (error) {
      console.error('Error duplicating site:', error);
      toast.error(`Couldn't download a local copy of ${row.name}. Try again.`);
    }
  };

  const handleMoveToCloud = (row: SiteRow) => {
    if (row.localSiteId) setMoveRequest({ localSiteId: row.localSiteId });
  };

  const handleTakeOnline = (row: SiteRow) => {
    const siteId = row.localSiteId ?? row.remoteSiteId;
    if (siteId) navigate(sitePublishPath(siteId));
  };

  const handleTakeOffline = (row: SiteRow) => {
    if (row.remoteSiteId) requestTakeOffline(row.remoteSiteId);
  };

  /**
   * The site a row points at, as it is right now. A dialog or menu can stay open while the site
   * changes underneath it (a move to Sparktype Cloud finishing, another tab), so a destructive
   * action looks the row up again instead of trusting the copy it was opened with.
   */
  const currentRowFor = (row: SiteRow): SiteRow | undefined =>
    row.localSiteId
      ? rows.find((candidate) => candidate.localSiteId === row.localSiteId)
      : undefined;

  const handleExport = (row: SiteRow) => {
    if (!row.localSiteId) return;
    const current = currentRowFor(row);
    if (!current) return;
    if (current.kind !== 'local') {
      toast.error(CLOUD_ROW_NOTICE);
      return;
    }
    void exportBackup(row.localSiteId);
  };

  const handleDeleteConfirm = async () => {
    const row = deleteTarget;
    if (!row?.localSiteId) return;

    const current = currentRowFor(row);
    // Nothing to delete if the row is gone, and a cloud site is removed from its settings.
    if (!current) {
      setDeleteTarget(null);
      return;
    }
    if (current.kind !== 'local') {
      toast.error(CLOUD_ROW_NOTICE);
      setDeleteTarget(null);
      return;
    }

    try {
      await deleteSiteAndState(row.localSiteId);
      toastSiteDeleted(row.name);
    } catch (error) {
      console.error('Error deleting site:', error);
      toastDeleteFailed(row.name);
    } finally {
      setDeleteTarget(null);
    }
  };

  const validSites = sites.filter((site: LocalSiteData) => site && site.manifest);
  const visibleRows = filterRows(rows, { filter, query });
  const noSearchMatches = query.trim() !== '' && visibleRows.length === 0;
  const showStatus = counts.cloud > 0 || isCloudLoading;
  const headerCreateIsOutline = Boolean(billing) || !hasSites;

  return (
    <>
      <title>Your sites | Sparktype</title>

      <UnifiedHeader>
        <div className="flex items-center gap-1.5">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="h-8 w-8"
                aria-label="More options"
                disabled={isImporting}
              >
                <MoreVertical className="h-4 w-4" aria-hidden="true" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem
                onClick={() => fileInputRef.current?.click()}
                disabled={isImporting}
              >
                <Upload className="mr-2 h-4 w-4" aria-hidden="true" />
                Upload ZIP file
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                onClick={() => setActiveImportModal('github')}
                disabled={isImporting}
              >
                <Github className="mr-2 h-4 w-4" aria-hidden="true" />
                Import from GitHub repo
              </DropdownMenuItem>
              <DropdownMenuItem
                onClick={() => setActiveImportModal('url')}
                disabled={isImporting}
              >
                <Globe className="mr-2 h-4 w-4" aria-hidden="true" />
                Import from URL
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>

          {signedIn ? (
            <>
              <Button
                type="button"
                variant={headerCreateIsOutline ? 'outline' : 'default'}
                className="rounded-full"
                onClick={() => openCreateSite()}
              >
                Create a site
              </Button>

              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    type="button"
                    variant="outline"
                    className="h-9 gap-2 rounded-full pl-3 pr-1.5"
                  >
                    <span className="hidden max-w-48 truncate text-sm sm:inline">
                      {accountEmail ?? 'Account'}
                    </span>
                    <span className="flex h-6 w-6 items-center justify-center rounded-full bg-foreground text-[10px] font-semibold text-background">
                      {initialsFor(accountEmail)}
                    </span>
                    <ChevronDown className="h-3 w-3 opacity-70" aria-hidden="true" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-64">
                  <div className="px-2 py-1.5">
                    <p className="truncate text-sm font-semibold">{accountEmail}</p>
                    {cloudCountKnown ? (
                      <p className="text-xs text-muted-foreground">
                        {cloudCount} of {maxSites} cloud {maxSites === 1 ? 'site' : 'sites'}
                      </p>
                    ) : null}
                  </div>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem onSelect={() => navigate('/account')}>
                    <User className="h-4 w-4" aria-hidden="true" />
                    Account
                  </DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => void fixBilling()}>
                    <CreditCard className="h-4 w-4" aria-hidden="true" />
                    Billing
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem onSelect={() => void handleSignOut()}>
                    <LogOut className="h-4 w-4" aria-hidden="true" />
                    Sign out
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </>
          ) : (
            <>
              <Button type="button" variant="ghost" onClick={() => openSignIn()}>
                Sign in
              </Button>
              <Button
                type="button"
                variant={headerCreateIsOutline ? 'outline' : 'default'}
                className="rounded-full"
                onClick={() => openCreateSite()}
              >
                Create a site
              </Button>
            </>
          )}
        </div>
      </UnifiedHeader>

      {billing ? <BillingBanner billing={billing} onFixBilling={() => void fixBilling()} /> : null}

      <StorageNoticeBanner
        sites={rows
          .filter((row) => row.kind === 'local' && row.localSiteId)
          .map((row) => ({ siteId: row.localSiteId as string, title: row.name }))}
      />

      <main className="mx-auto max-w-5xl p-4">
        {!hasSites ? (
          signedIn ? (
            <div className="flex flex-col items-center justify-center py-24 text-center">
              <h1 className="font-serif text-4xl text-foreground">No sites yet</h1>
              <Button type="button" className="mt-6 rounded-full" onClick={() => openCreateSite()}>
                Create a site
              </Button>
            </div>
          ) : (
            <div className="flex flex-col items-center justify-center py-24 text-center">
              <h1 className="font-serif text-4xl text-foreground">Welcome to Sparktype</h1>
              <Button type="button" className="mt-6 rounded-full" onClick={() => openCreateSite()}>
                Create a site
              </Button>
              <button
                type="button"
                className="mt-4 text-sm underline underline-offset-4 hover:text-foreground"
                onClick={() => openSignIn()}
              >
                Sign in to see your cloud sites
              </button>
            </div>
          )
        ) : (
          <>
            <div className="my-8 flex items-center justify-between gap-4">
              <h1 className="font-serif text-4xl text-foreground">Your sites</h1>
              {cloudCountKnown ? (
                <p className="text-sm text-muted-foreground">
                  {cloudCount} of {maxSites} cloud {maxSites === 1 ? 'site' : 'sites'}
                </p>
              ) : null}
            </div>

            {!signedIn ? (
              <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-muted/40 px-3 py-2 text-sm">
                <span className="flex items-center gap-2">
                  <Cloud className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
                  {counts.cloud > 0
                    ? 'Sign in to sync your changes.'
                    : 'Sign in to see your cloud sites.'}
                </span>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="rounded-full"
                  onClick={() => openSignIn()}
                >
                  Sign in
                </Button>
              </div>
            ) : null}

            <SitesToolbar
              filter={filter}
              onFilterChange={setFilter}
              query={query}
              onQueryChange={setQuery}
              hasCloudRows={counts.cloud > 0}
              totalRows={counts.total}
            />

            <BackupReminderBanner
              sites={validSites}
              onExport={(siteId) => void exportBackup(siteId)}
            />

            {signedIn && remoteStatus === 'error' ? (
              <div
                role="alert"
                className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm"
              >
                <span className="flex items-center gap-2">
                  <AlertCircle className="h-4 w-4 shrink-0 text-destructive" aria-hidden="true" />
                  Couldn&apos;t load your cloud sites. Check your connection and try again.
                </span>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => void refreshRemoteSites()}
                >
                  Try again
                </Button>
              </div>
            ) : null}

            {noSearchMatches ? (
              <div className="py-16 text-center">
                <h2 className="text-lg font-semibold text-foreground">
                  No sites match &quot;{query.trim()}&quot;
                </h2>
                <p className="mt-1 text-sm text-muted-foreground">Check the spelling.</p>
                <Button
                  type="button"
                  variant="outline"
                  className="mt-4"
                  onClick={() => setQuery('')}
                >
                  Clear search
                </Button>
              </div>
            ) : (
              <SitesTable
                rows={visibleRows}
                showStatus={showStatus}
                loading={isCloudLoading}
                onOpen={handleOpen}
                onOpenRemote={handleOpenRemote}
                onVisit={handleVisit}
                onSettings={handleSettings}
                onDownloadLocalCopy={(row) => void handleDownloadLocalCopy(row)}
                onMoveToCloud={handleMoveToCloud}
                onExport={handleExport}
                onDelete={setDeleteTarget}
                onTakeOnline={handleTakeOnline}
                onTakeOffline={handleTakeOffline}
                onFixBilling={() => void fixBilling()}
              />
            )}
          </>
        )}
      </main>

      <input
        type="file"
        ref={fileInputRef}
        onChange={handleFileSelected}
        accept=".zip"
        className="hidden"
      />

      <AlertDialog open={isOverwriteDialogOpen} onOpenChange={setIsOverwriteDialogOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Site Already Exists</AlertDialogTitle>
            <AlertDialogDescription>
              A site with the ID &quot;{importedData?.siteId}&quot; already exists. Do you want to
              overwrite it with the data from the backup file?
              <br />
              <br />
              <strong>This action cannot be undone.</strong>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel onClick={() => setImportedData(null)}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleOverwriteConfirm}
              className="bg-destructive hover:bg-destructive/90"
            >
              Overwrite
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <CreateSiteDialog
        open={isCreateOpen}
        onOpenChange={handleCreateOpenChange}
        initial={createInitial}
        onManageCloudSites={() => {
          setFilter('cloud');
          setIsCreateOpen(false);
        }}
        onFixBilling={() => void fixBilling()}
      />

      <SignInDialog
        open={isSignInOpen}
        onOpenChange={handleSignInOpenChange}
        initialState={signInInitialState}
        initialEmail={signInEmail}
        onSent={rememberLastSignInEmail}
      />

      <MoveToCloudDialog
        open={moveSite !== null}
        onOpenChange={(open) => {
          if (!open) setMoveRequest(null);
        }}
        site={moveSite ? { id: moveSite.localSiteId as string, name: moveSite.name } : null}
        initial={
          moveRequest
            ? { slug: moveRequest.slug, resumeCheckout: moveRequest.resumeCheckout }
            : undefined
        }
        onOpenSite={(siteId) => {
          setMoveRequest(null);
          navigate(`/sites/${siteId}/edit`);
        }}
        onTakeOnline={(siteId) => {
          setMoveRequest(null);
          navigate(sitePublishPath(siteId));
        }}
        onFixBilling={() => void fixBilling()}
      />

      <DeleteSiteDialog
        open={deleteTarget !== null}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null);
        }}
        siteName={deleteTarget?.name ?? ''}
        onConfirm={handleDeleteConfirm}
        onExport={() => {
          if (deleteTarget) handleExport(deleteTarget);
        }}
      />

      <OpenCloudSiteDialog
        open={openTarget !== null}
        onOpenChange={(open) => {
          if (!open) setOpenTarget(null);
        }}
        remoteSite={
          openTarget?.remoteSiteId
            ? { id: openTarget.remoteSiteId, name: openTarget.name }
            : null
        }
        onOpened={(siteId) => void handleCloudOpened(siteId)}
      />

      <ImportModal
        open={activeImportModal !== null}
        onOpenChange={(open) => {
          if (!open) setActiveImportModal(null);
        }}
        mode={activeImportModal ?? 'github'}
        onImport={activeImportModal === 'url' ? handleUrlImport : handleGitHubImport}
      />

      {takeOfflineDialog}
    </>
  );
}
