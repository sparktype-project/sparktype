// src/pages/HomePageDashboard.tsx

import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';

// State Management
import { useAppStore } from '@/core/state/useAppStore';
import { type AppStore } from '@/core/state/useAppStore';
import { type LocalSiteData } from '@/core/types';

// Services
import { importSiteFromZip } from '@/core/services/siteBackup.service';
import BackupReminderBanner from '@/features/backup/BackupReminderBanner';
import { useBackupExport } from '@/features/backup/useBackupExport';
import { restoreImportedImageRegistry } from '@/core/services/backup/backupImport';
import { loadSiteSecretsFromDb, mergeImportedSecrets, saveSiteSecretsToDb, type SiteSecrets } from '@/core/services/siteSecrets.service';
import { MEDIA_INDEX_PATH } from '@/core/services/backup/backupFormat';
import { importSiteFromGitHub, importSiteFromUrl, type ImportResult } from '@/core/services/remoteImport.service';
import { saveAllImageAssetsForSite, getManifestById } from '@/core/services/localFileSystem.service';
import { cloudSiteCount, useAccountStore } from '@/core/services/sync/accountStore';

// UI Components & Icons
import { Button } from '@/core/components/ui/button';
import { toast } from 'sonner';
import { AlertCircle, Cloud } from 'lucide-react';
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
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/core/components/ui/dialog';
import { SignInDialog } from '@/features/sync/SignInDialog';
import { useSignOut } from '@/features/sync/useSignOut';
import { CreateSiteDialog, type CreateSiteDialogInitial } from '@/features/sites/CreateSiteDialog';
import { OpenCloudSiteDialog } from '@/features/sites/OpenCloudSiteDialog';
import { MoveToCloudDialog, type MoveToCloudDialogInitial } from '@/features/sites/MoveToCloudDialog';
import type { MoveResumeRequest } from '@/features/sites/useSignInResume';
import { DeleteSiteDialog, type DeleteSiteScope } from '@/features/sites/DeleteSiteDialog';
import { PendingInvites } from '@/features/sharing/PendingInvites';
import { BillingBanner, useFixBilling } from '@/features/sites/BillingBanner';
import { useTakeSiteOffline } from '@/features/sites/TakeSiteOfflineDialog';
import { sitePublishPath } from '@/features/publishing/routes';
import { SiteGrid } from '@/features/sites/SiteGrid';
import { SitesHeader } from '@/features/sites/SitesHeader';
import { filterFromParam } from '@/features/sites/siteFilter';
import { useSiteRows } from '@/features/sites/useSiteRows';
import { useSignInResume, rememberLastSignInEmail } from '@/features/sites/useSignInResume';
import { duplicateSiteAsLocal } from '@/features/sites/duplicateSiteAsLocal';
import {
  toastCloudDeleteFailed,
  toastDeleteFailed,
  toastDeviceCopyKept,
  toastLocalCopyReady,
  toastSiteDeleted,
} from '@/features/sites/siteToasts';
import { deleteCloudSite, DeviceCopyNotDeletedError } from '@/features/sites/deleteCloudSite';
import { downloadRemoteSite } from '@/features/sites/downloadRemoteSite';
import { canSeeBillingBanner, filterRows, type SiteFilter, type SiteRow } from '@/features/sites/siteRows';

/** Shown when a destructive row action is confirmed after the site became a cloud site. */
const CLOUD_ROW_NOTICE = 'This site is now on Sparktype Cloud. Remove it from its settings.';

function hasSecrets(secrets: SiteSecrets | undefined): secrets is SiteSecrets {
  return !!secrets && Object.keys(secrets).length > 0;
}

function missingImagesMessage(count: number): string {
  return count === 1
    ? "1 image couldn't be downloaded from the site and wasn't imported."
    : `${count} images couldn't be downloaded from the site and weren't imported.`;
}

export default function HomePageDashboard() {
  const navigate = useNavigate();

  // Focused selectors: subscribing to the bare store re-rendered this page on every
  // unrelated update (activeSiteId, slug tracking, initialisation). Actions are stable
  // references, so selecting them individually adds no re-renders of its own.
  const sites = useAppStore((state: AppStore) => state.sites);
  const getSiteById = useAppStore((state: AppStore) => state.getSiteById);
  const addSite = useAppStore((state: AppStore) => state.addSite);
  const deleteSiteAndState = useAppStore((state: AppStore) => state.deleteSiteAndState);
  const authenticateForSite = useAppStore((state: AppStore) => state.authenticateForSite);

  const accountStatus = useAccountStore((state) => state.status);
  const accountEmail = useAccountStore((state) => state.email);
  const billingSummary = useAccountStore((state) => state.billing);
  const remoteSites = useAccountStore((state) => state.remoteSites);
  const refreshAccount = useAccountStore((state) => state.refresh);
  const refreshRemoteSites = useAccountStore((state) => state.refreshRemoteSites);

  const { rows, counts, remoteStatus, billing } = useSiteRows();
  const fixBilling = useFixBilling();
  const exportBackup = useBackupExport();
  const { requestTakeOffline, takeOfflineDialog } = useTakeSiteOffline();
  const { signOut, signOutDialog } = useSignOut();

  const [searchParams, setSearchParams] = useSearchParams();
  const filter = filterFromParam(searchParams.get('show'));
  const setFilter = useCallback(
    (next: SiteFilter) => setSearchParams(next === 'all' ? {} : { show: next }),
    [setSearchParams],
  );
  const [isBackupPickerOpen, setIsBackupPickerOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [isImporting, setIsImporting] = useState(false);
  const [isOverwriteDialogOpen, setIsOverwriteDialogOpen] = useState(false);
  const [importedData, setImportedData] = useState<ImportResult | null>(null);
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [createInitial, setCreateInitial] = useState<CreateSiteDialogInitial | undefined>();
  const [isSignInOpen, setIsSignInOpen] = useState(false);
  const [signInInitialState, setSignInInitialState] = useState<
    'expired' | 'expired-forgot' | 'verification-expired' | undefined
  >();
  const [signInEmail, setSignInEmail] = useState<string | undefined>();
  const [activeImportModal, setActiveImportModal] = useState<ImportModalMode | null>(null);
  // The scope is what the dialog said when it opened. A delete only goes ahead if it still holds.
  const [deleteTarget, setDeleteTarget] = useState<{ row: SiteRow; scope: DeleteSiteScope } | null>(null);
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
  const checkingAccount = accountStatus === 'unknown';
  const accountUnreachable = accountStatus === 'unreachable';
  // Neither of these is "signed out": the page must not ask for a sign-in or claim there are no cloud sites.
  const canPromptSignIn = !signedIn && !checkingAccount && !accountUnreachable;
  const isCloudLoading =
    signedIn && (remoteStatus === 'loading' || remoteStatus === 'idle') && remoteSites === null;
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
    async (data: ImportResult) => {
      const { imageAssetsToSave, missingImages = [], ...siteDataToSave } = data;
      const { siteId } = siteDataToSave;
      let clearedPreviousSite = false;
      let previousSecrets: SiteSecrets = {};
      try {
        // Importing replaces the target site: if a site already occupies this
        // siteId, clear it (blobs, derivatives, image registry, data files,
        // secrets) before writing the imported data, so no stale original survives
        // an overwrite. Checked against storage, not just the loaded store. The
        // archive is fully validated and parsed in memory first, so nothing is
        // cleared unless the import can actually be written.
        // Read whether or not a manifest exists: a failed earlier import can leave
        // tokens in storage with no site, and the delete below removes them.
        previousSecrets = await loadSiteSecretsFromDb(siteId);
        if (await getManifestById(siteId)) {
          await deleteSiteAndState(siteId);
          clearedPreviousSite = true;
        }
        // Backups no longer carry publishing tokens. An older one may carry some:
        // each provider takes the backup's token only if it has one, so a backup
        // never wipes a token saved on this device.
        const secrets = mergeImportedSecrets(previousSecrets, siteDataToSave.secrets);
        // Written before the site itself, so a failure while saving the site
        // does not also lose the tokens the delete just removed.
        if (hasSecrets(secrets)) {
          await saveSiteSecretsToDb(siteId, secrets);
        }
        await addSite({ ...siteDataToSave, secrets });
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
        if (missingImages.length > 0) toast.warning(missingImagesMessage(missingImages.length));
      } catch (error) {
        console.error('Error finishing site import:', error);
        // The delete or a secrets write may have removed the saved tokens. Try
        // once to put them back; a failure here must not hide the original error.
        if (hasSecrets(previousSecrets)) {
          try {
            await saveSiteSecretsToDb(siteId, previousSecrets);
          } catch {
            console.error('Could not restore the saved secrets after a failed import.');
          }
        }
        const lossNote = clearedPreviousSite
          ? ' The site that was already stored under this ID has been cleared; the backup file is untouched, so importing it again will retry from scratch.'
          : '';
        toast.error(`Failed to save imported site: ${(error as Error).message}${lossNote}`);
      }
    },
    [addSite, deleteSiteAndState],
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
      toast.error((error as Error).message);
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
      toast.error((error as Error).message);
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

  const handleSignOut = signOut;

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
    rows.find(
      (candidate) =>
        (row.localSiteId !== undefined && candidate.localSiteId === row.localSiteId) ||
        (row.remoteSiteId !== undefined && candidate.remoteSiteId === row.remoteSiteId),
    );

  /** What deleting a row removes, and from where. */
  const deleteScopeFor = (row: SiteRow): DeleteSiteScope =>
    row.kind === 'local' ? 'device' : row.localSiteId ? 'cloud-and-device' : 'cloud';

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

  const handleDeleteRequest = (row: SiteRow) => setDeleteTarget({ row, scope: deleteScopeFor(row) });

  /**
   * Export from the delete dialog. A cloud site that is not on this device is downloaded first,
   * which makes it a cloud site with a copy here; the dialog's scope moves with it so the delete
   * that follows removes that copy too.
   */
  const handleDeleteExport = async () => {
    if (!deleteTarget) return;
    const current = currentRowFor(deleteTarget.row);
    if (!current) return;

    if (current.localSiteId) {
      void exportBackup(current.localSiteId);
      return;
    }
    if (!current.remoteSiteId) return;

    try {
      toast.info('Downloading site...');
      const localSiteId = await downloadRemoteSite(current.remoteSiteId);
      setDeleteTarget((target) => (target ? { ...target, scope: 'cloud-and-device' } : target));
      await exportBackup(localSiteId);
    } catch (error) {
      console.error('Error downloading site for export:', error);
      toast.error(`Couldn't download ${current.name} to export it. Check your connection and try again.`);
    }
  };

  const handleDeleteConfirm = async () => {
    const target = deleteTarget;
    if (!target) return;
    const { row } = target;

    const current = currentRowFor(row);
    // Nothing to delete if the row is gone.
    if (!current) {
      setDeleteTarget(null);
      return;
    }
    if (deleteScopeFor(current) !== target.scope) {
      toast.error('This site changed while the dialog was open. Open Delete again to see what it removes.');
      setDeleteTarget(null);
      return;
    }

    try {
      if (current.kind === 'local') {
        if (!current.localSiteId) return;
        await deleteSiteAndState(current.localSiteId);
      } else {
        if (!current.remoteSiteId) return;
        await deleteCloudSite({ remoteSiteId: current.remoteSiteId, localSiteId: current.localSiteId });
      }
      toastSiteDeleted(row.name);
    } catch (error) {
      console.error('Error deleting site:', error);
      if (error instanceof DeviceCopyNotDeletedError) toastDeviceCopyKept(row.name);
      else if (current.kind === 'local') toastDeleteFailed(row.name);
      else toastCloudDeleteFailed(row.name);
    } finally {
      setDeleteTarget(null);
    }
  };

  const validSites = sites.filter((site: LocalSiteData) => site && site.manifest);
  const visibleRows = filterRows(rows, { filter, query });
  const hasQuery = query.trim() !== '';
  const noSearchMatches = hasQuery && visibleRows.length === 0;
  const localRows = rows.filter((row) => row.kind === 'local');
  const showSearch = counts.total >= 5;
  const cloudUsage = cloudCountKnown ? `${cloudCount} of ${maxSites} cloud ${maxSites === 1 ? 'site' : 'sites'}` : null;
  const title = filter === 'cloud' ? 'Sparktype Cloud' : filter === 'local' ? 'On this device' : 'All sites';
  const showBilling = billing !== null && canSeeBillingBanner(rows);

  const handleBackUpSites = () => {
    if (localRows.length === 1 && localRows[0].localSiteId) void exportBackup(localRows[0].localSiteId);
    else if (localRows.length > 1) setIsBackupPickerOpen(true);
  };

  const emptyPanel = (heading: string, text: string | null, actions: ReactNode) => (
    <div className="flex flex-col items-center gap-3 rounded-lg border bg-muted/30 px-6 py-16 text-center">
      <h2 className="text-xl font-semibold">{heading}</h2>
      {text ? <p className="max-w-md text-sm text-muted-foreground">{text}</p> : null}
      <div className="mt-2 flex flex-wrap justify-center gap-3">{actions}</div>
    </div>
  );

  const signInRow = (text: string) => (
    <div className="flex flex-wrap items-center gap-3 rounded-lg border bg-muted/40 px-4 py-3 text-sm">
      <Cloud className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
      <span className="flex-1">{text}</span>
      <Button type="button" variant="outline" size="sm" className="rounded-full" onClick={() => openSignIn()}>
        Sign in
      </Button>
    </div>
  );

  const gridActions = {
    onOpen: handleOpen,
    onOpenRemote: handleOpenRemote,
    onVisit: handleVisit,
    onSettings: handleSettings,
    onDownloadLocalCopy: (row: SiteRow) => void handleDownloadLocalCopy(row),
    onMoveToCloud: handleMoveToCloud,
    onExport: handleExport,
    onDelete: handleDeleteRequest,
    onTakeOnline: handleTakeOnline,
    onTakeOffline: handleTakeOffline,
    onFixBilling: () => void fixBilling(),
  };

  const grid = (
    <SiteGrid
      rows={visibleRows}
      loading={isCloudLoading && filter !== 'local'}
      showOrigin={filter === 'all'}
      {...gridActions}
    />
  );


  // A failed cloud load says nothing about whether there are cloud sites; the alert above is the answer.
  const cloudLoadFailedWithNothing =
    signedIn && remoteStatus === 'error' && filter !== 'local' && visibleRows.length === 0 && !hasQuery;

  let body: ReactNode;
  if (cloudLoadFailedWithNothing) {
    body = null;
  } else if (noSearchMatches) {
    body = emptyPanel(
      `No sites match “${query.trim()}”`,
      'Check the spelling.',
      <Button type="button" variant="outline" className="rounded-full" onClick={() => setQuery('')}>
        Clear search
      </Button>,
    );
  } else if (filter === 'cloud' && checkingAccount) {
    body = <SiteGrid rows={[]} loading showOrigin={false} {...gridActions} />;
  } else if (filter === 'cloud' && accountUnreachable && visibleRows.length === 0) {
    body = emptyPanel(
      'Couldn\u2019t reach Sparktype Cloud',
      'Check your connection and try again.',
      <Button type="button" className="rounded-full" onClick={() => void refreshAccount()}>
        Try again
      </Button>,
    );
  } else if (filter === 'cloud' && !signedIn && visibleRows.length === 0) {
    body = emptyPanel(
      'Sign in to see your cloud sites',
      null,
      <Button type="button" className="rounded-full" onClick={() => openSignIn()}>
        Sign in
      </Button>,
    );
  } else if (filter === 'cloud' && visibleRows.length === 0 && !isCloudLoading) {
    body = emptyPanel(
      'No cloud sites yet',
      'Move a site here from its menu, or create a new one.',
      <Button type="button" className="rounded-full" onClick={() => openCreateSite()}>
        Create cloud site
      </Button>,
    );
  } else if (filter === 'local' && localRows.length === 0) {
    body = emptyPanel(
      'Nothing on this device yet',
      null,
      <Button type="button" className="rounded-full" onClick={() => openCreateSite()}>
        Create site
      </Button>,
    );
  } else if (!hasSites) {
    body = emptyPanel(
      'No sites yet',
      'Make a site on this device or on Sparktype Cloud. You can move it later.',
      <>
        <Button type="button" className="rounded-full" onClick={() => openCreateSite()}>
          Create site
        </Button>
        <Button
          type="button"
          variant="outline"
          className="rounded-full"
          disabled={isImporting}
          onClick={() => fileInputRef.current?.click()}
        >
          Import
        </Button>
      </>,
    );
  } else {
    body = grid;
  }

  return (
    <>
      <title>Your sites | Sparktype</title>

      <div className="flex h-full flex-col">
        <SitesHeader
          query={query}
          onQueryChange={setQuery}
          showSearch={showSearch}
          signedIn={signedIn}
          accountEmail={accountEmail}
          cloudUsage={cloudUsage}
          importDisabled={isImporting}
          onUploadZip={() => fileInputRef.current?.click()}
          onImportGitHub={() => setActiveImportModal('github')}
          onImportUrl={() => setActiveImportModal('url')}
          onCreate={() => openCreateSite()}
          onSignIn={() => openSignIn()}
          onAccount={() => navigate('/account')}
          onBilling={() => void fixBilling()}
          onSignOut={() => void handleSignOut()}
        />

        <div className="flex-1 overflow-y-auto">
          <div className="mx-auto w-full max-w-[1000px] space-y-6 p-6 md:p-10">
            {showBilling && billing ? <BillingBanner billing={billing} onFixBilling={() => void fixBilling()} /> : null}

            <div>
              <h1 className="text-3xl font-bold">{title}</h1>
              {filter === 'local' && localRows.length > 0 ? (
                <div className="mt-1 space-y-1">
                  <p className="text-muted-foreground">
                    Your browser can delete these sites. Back up the ones you want to keep.
                  </p>
                  <button
                    type="button"
                    className="inline-flex min-h-6 items-center text-sm text-muted-foreground underline underline-offset-4 hover:text-foreground"
                    onClick={handleBackUpSites}
                  >
                    Back up sites
                  </button>
                </div>
              ) : null}
            </div>

            {canPromptSignIn && hasSites && (filter !== 'cloud' || visibleRows.length > 0)
              ? signInRow(counts.cloud > 0 ? 'Sign in to sync your changes.' : 'Sign in to see your cloud sites.')
              : null}
            {canPromptSignIn && filter === 'all' && !hasSites ? signInRow('Sign in to see your cloud sites.') : null}

            <BackupReminderBanner sites={validSites} onExport={(siteId) => void exportBackup(siteId)} />

            {signedIn && remoteStatus === 'error' ? (
              <div
                role="alert"
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm"
              >
                <span className="flex items-center gap-2">
                  <AlertCircle className="h-4 w-4 shrink-0 text-destructive" aria-hidden="true" />
                  Couldn&apos;t load your cloud sites. Check your connection and try again.
                </span>
                <Button type="button" variant="outline" size="sm" onClick={() => void refreshRemoteSites()}>
                  Try again
                </Button>
              </div>
            ) : null}

            <PendingInvites />

            {body}
          </div>
        </div>
      </div>

      <Dialog open={isBackupPickerOpen} onOpenChange={setIsBackupPickerOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Back up a site</DialogTitle>
            <DialogDescription>Choose the site to back up.</DialogDescription>
          </DialogHeader>
          <ul className="space-y-1">
            {localRows.map((row) => (
              <li key={row.key}>
                <Button
                  type="button"
                  variant="ghost"
                  className="w-full justify-start"
                  onClick={() => {
                    setIsBackupPickerOpen(false);
                    if (row.localSiteId) void exportBackup(row.localSiteId);
                  }}
                >
                  {row.name}
                </Button>
              </li>
            ))}
          </ul>
        </DialogContent>
      </Dialog>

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

      {signOutDialog}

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
        siteName={deleteTarget?.row.name ?? ''}
        scope={deleteTarget?.scope}
        onConfirm={handleDeleteConfirm}
        onExport={() => void handleDeleteExport()}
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
