import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import HomePageDashboard from '../HomePageDashboard';
import type { SiteRow } from '@/features/sites/siteRows';
import { rememberIntent } from '@/features/sync/signInIntent';
import { LAST_SIGN_IN_EMAIL_KEY } from '@/features/sites/useSignInResume';

const h = vi.hoisted(() => {
  const appState = {
    sites: [] as unknown[],
    getSiteById: vi.fn(),
    addSite: vi.fn(),
    updateSiteSecrets: vi.fn(),
    loadSite: vi.fn(),
    deleteSiteAndState: vi.fn(),
    authenticateForSite: vi.fn(),
    initializeSites: vi.fn(),
  };

  const accountState = {
    status: 'signed-in' as string,
    email: 'alex@example.com' as string | null,
    billing: null as unknown,
    remoteSites: [] as unknown[] | null,
    remoteStatus: 'ready' as string,
    refresh: vi.fn(),
    refreshRemoteSites: vi.fn(),
    signOut: vi.fn(),
  };

  const rowsState = {
    rows: [] as unknown[],
    counts: { total: 0, cloud: 0, local: 0 },
    accountStatus: 'signed-in',
    remoteStatus: 'ready',
    billing: null as unknown,
  };

  return {
    appState,
    accountState,
    rowsState,
    navigate: vi.fn(),
    fixBilling: vi.fn(),
    exportBackup: vi.fn(),
    duplicateSiteAsLocal: vi.fn(),
    toast: { success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() },
    toastLocalCopyReady: vi.fn(),
    toastSiteDeleted: vi.fn(),
    toastDeleteFailed: vi.fn(),
    toastCloudDeleteFailed: vi.fn(),
    toastDeviceCopyKept: vi.fn(),
    deleteCloudSite: vi.fn(),
    downloadRemoteSite: vi.fn(),
  };
});

vi.mock('react-router-dom', async (importOriginal) => {
  const actual = await importOriginal<typeof import('react-router-dom')>();
  return { ...actual, useNavigate: () => h.navigate };
});

vi.mock('@/core/state/useAppStore', () => ({
  useAppStore: Object.assign(
    (selector: (state: typeof h.appState) => unknown) => selector(h.appState),
    { getState: () => h.appState },
  ),
}));

vi.mock('@/core/services/sync/accountStore', () => ({
  useAccountStore: Object.assign(
    (selector: (state: typeof h.accountState) => unknown) => selector(h.accountState),
    { getState: () => h.accountState },
  ),
  cloudSiteCount: (account: { remoteSites: unknown[] | null }) =>
    account.remoteSites?.length ?? 0,
}));

vi.mock('@/features/sites/useSiteRows', () => ({
  useSiteRows: () => h.rowsState,
}));

vi.mock('@/features/sites/BillingBanner', () => ({
  BillingBanner: ({ billing }: { billing: { kind: string } | null }) =>
    billing ? <div data-testid="billing-banner" data-kind={billing.kind} /> : null,
  useFixBilling: () => h.fixBilling,
}));

vi.mock('@/features/sites/useSiteThumbnail', () => ({ useSiteThumbnail: () => null }));

vi.mock('@/features/backup/useBackupExport', () => ({
  useBackupExport: () => h.exportBackup,
}));

vi.mock('@/features/backup/BackupReminderBanner', () => ({
  default: () => null,
}));

vi.mock('@/features/sites/duplicateSiteAsLocal', () => ({
  duplicateSiteAsLocal: h.duplicateSiteAsLocal,
}));

vi.mock('@/features/sites/siteToasts', () => ({
  toastLocalCopyReady: h.toastLocalCopyReady,
  toastSiteDeleted: h.toastSiteDeleted,
  toastDeleteFailed: h.toastDeleteFailed,
  toastCloudDeleteFailed: h.toastCloudDeleteFailed,
  toastDeviceCopyKept: h.toastDeviceCopyKept,
}));

vi.mock('sonner', () => ({ toast: h.toast }));

vi.mock('@/core/components/UnifiedHeader', () => ({
  default: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}));

vi.mock('@/core/components/ImportModal', () => ({
  __esModule: true,
  default: ({ open, mode }: { open: boolean; mode: 'github' | 'url' }) =>
    open ? <div data-testid="import-modal">{mode}</div> : null,
}));

vi.mock('@/features/sites/CreateSiteDialog', () => ({
  CreateSiteDialog: ({
    open,
    initial,
    onOpenChange,
    onManageCloudSites,
    onFixBilling,
  }: {
    open: boolean;
    initial?: unknown;
    onOpenChange(open: boolean): void;
    onManageCloudSites?(): void;
    onFixBilling?(): void;
  }) =>
    open ? (
      <div data-testid="create-dialog" data-initial={JSON.stringify(initial ?? null)}>
        <button type="button" onClick={() => onManageCloudSites?.()}>
          Manage cloud sites
        </button>
        <button type="button" onClick={() => onFixBilling?.()}>
          Fix billing in create
        </button>
        <button type="button" onClick={() => onOpenChange(false)}>
          Close create
        </button>
      </div>
    ) : null,
}));

vi.mock('@/features/sync/SignInDialog', () => ({
  SignInDialog: ({
    open,
    initialEmail,
    initialState,
  }: {
    open: boolean;
    initialEmail?: string;
    initialState?: 'expired';
  }) =>
    open ? (
      <div
        data-testid="signin-dialog"
        data-email={initialEmail ?? ''}
        data-state={initialState ?? ''}
      />
    ) : null,
}));

vi.mock('@/features/sites/OpenCloudSiteDialog', () => ({
  OpenCloudSiteDialog: ({
    open,
    remoteSite,
    onOpened,
    onOpenChange,
  }: {
    open: boolean;
    remoteSite: { name: string } | null;
    onOpened(siteId: string): void;
    onOpenChange(open: boolean): void;
  }) =>
    open ? (
      <div data-testid="open-cloud-dialog" data-name={remoteSite?.name}>
        <button
          type="button"
          onClick={() => {
            onOpened('local-9');
            onOpenChange(false);
          }}
        >
          Finish download
        </button>
      </div>
    ) : null,
}));

vi.mock('@/features/sharing/PendingInvites', () => ({
  PendingInvites: () => <div data-testid="pending-invites" />,
}));

vi.mock('@/features/sites/MoveToCloudDialog', () => ({
  MoveToCloudDialog: ({
    open,
    site,
    initial,
    onOpenSite,
    onOpenChange,
  }: {
    open: boolean;
    site: { id: string; name: string } | null;
    initial?: { slug?: string; resumeCheckout?: boolean };
    onOpenSite?(siteId: string): void;
    onOpenChange(open: boolean): void;
  }) =>
    open ? (
      <div
        data-testid="move-dialog"
        data-site={site?.id}
        data-name={site?.name}
        data-slug={initial?.slug}
        data-resume={String(Boolean(initial?.resumeCheckout))}
      >
        <button type="button" onClick={() => onOpenSite?.('local-1')}>
          Open moved site
        </button>
        <button type="button" onClick={() => onOpenChange(false)}>
          Close move
        </button>
      </div>
    ) : null,
}));

vi.mock('@/features/sites/deleteCloudSite', () => ({
  deleteCloudSite: h.deleteCloudSite,
  DeviceCopyNotDeletedError: class DeviceCopyNotDeletedError extends Error {},
}));
vi.mock('@/features/sites/downloadRemoteSite', () => ({ downloadRemoteSite: h.downloadRemoteSite }));

vi.mock('@/features/sites/DeleteSiteDialog', () => ({
  DeleteSiteDialog: ({
    open,
    siteName,
    scope,
    onConfirm,
    onExport,
    onOpenChange,
  }: {
    open: boolean;
    siteName: string;
    scope?: string;
    onConfirm(): void;
    onExport?(): void;
    onOpenChange(open: boolean): void;
  }) =>
    open ? (
      <div data-testid="delete-dialog" data-name={siteName} data-scope={scope}>
        <button type="button" onClick={onConfirm}>
          Confirm delete
        </button>
        <button type="button" onClick={() => onExport?.()}>
          Export site
        </button>
        <button type="button" onClick={() => onOpenChange(false)}>
          Cancel delete
        </button>
      </div>
    ) : null,
}));

function localRow(over: Partial<SiteRow> = {}): SiteRow {
  return {
    key: 'local:local-1',
    kind: 'local',
    localSiteId: 'local-1',
    name: 'Garden log',
    subline: 'On this device',
    updatedText: 'Edited yesterday',
    actions: {
      open: true,
      visit: false,
      settings: false,
      downloadLocalCopy: false,
      moveToCloud: true,
      export: true,
      delete: true,
      takeOnline: false,
      takeOffline: false,
    },
    ...over,
  };
}

function cloudRow(over: Partial<SiteRow> = {}): SiteRow {
  return {
    key: 'cloud:remote-1',
    kind: 'cloud',
    localSiteId: 'local-1',
    remoteSiteId: 'remote-1',
    name: 'Harbour Cafe',
    address: { label: 'harbour-cafe.sparktype.site', href: 'https://harbour-cafe.sparktype.site' },
    status: { label: 'Live', tone: 'live' },
    updatedText: 'Published 2 hours ago',
    actions: {
      open: true,
      visit: true,
      settings: true,
      downloadLocalCopy: true,
      moveToCloud: false,
      export: false,
      delete: true,
      takeOnline: false,
      takeOffline: true,
    },
    ...over,
  };
}

function remoteOnlyRow(over: Partial<SiteRow> = {}): SiteRow {
  return {
    key: 'cloud:remote-2',
    kind: 'cloud-remote-only',
    remoteSiteId: 'remote-2',
    name: 'Away site',
    address: { label: 'away-site.sparktype.site', href: 'https://away-site.sparktype.site' },
    subline: 'Not on this device yet',
    status: { label: 'Live', tone: 'live' },
    updatedText: 'Published last week',
    actions: {
      open: true,
      visit: true,
      settings: false,
      downloadLocalCopy: false,
      moveToCloud: false,
      export: false,
      delete: true,
      takeOnline: false,
      takeOffline: true,
    },
    ...over,
  };
}

function setRows(rows: SiteRow[]) {
  const cloud = rows.filter((row) => row.kind !== 'local').length;
  h.rowsState.rows = rows;
  h.rowsState.counts = { total: rows.length, cloud, local: rows.length - cloud };
}

function setAccount(over: Partial<typeof h.accountState> = {}) {
  Object.assign(h.accountState, {
    status: 'signed-in',
    email: 'alex@example.com',
    billing: null,
    remoteSites: [],
    remoteStatus: 'ready',
    ...over,
  });
}

function renderPage(entry = '/') {
  return render(
    <MemoryRouter initialEntries={[entry]}>
      <HomePageDashboard />
    </MemoryRouter>,
  );
}

describe('HomePageDashboard', () => {
  beforeEach(() => {
    h.appState.sites = [];
    h.appState.getSiteById.mockReset();
    h.appState.addSite.mockReset();
    h.appState.updateSiteSecrets.mockReset();
    h.appState.loadSite.mockReset();
    h.appState.deleteSiteAndState.mockReset();
    h.appState.deleteSiteAndState.mockResolvedValue(undefined);
    h.appState.authenticateForSite.mockReset();
    h.appState.initializeSites.mockReset();
    h.appState.initializeSites.mockResolvedValue(undefined);
    h.appState.loadSite.mockResolvedValue(undefined);

    setAccount();
    h.accountState.refresh.mockReset();
    h.accountState.refreshRemoteSites.mockReset();
    h.accountState.refreshRemoteSites.mockResolvedValue(undefined);
    h.accountState.signOut.mockReset();
    h.accountState.signOut.mockResolvedValue({ ok: true, purgeFailed: [] });

    h.rowsState.rows = [];
    h.rowsState.counts = { total: 0, cloud: 0, local: 0 };
    h.rowsState.accountStatus = 'signed-in';
    h.rowsState.remoteStatus = 'ready';
    h.rowsState.billing = null;

    h.navigate.mockReset();
    h.fixBilling.mockReset();
    h.exportBackup.mockReset();
    h.duplicateSiteAsLocal.mockReset();
    h.duplicateSiteAsLocal.mockResolvedValue({
      siteId: 'copy-1',
      name: 'Harbour Cafe (copy)',
    });
    h.toast.success.mockReset();
    h.toast.error.mockReset();
    h.toast.info.mockReset();
    h.toastLocalCopyReady.mockReset();
    h.toastSiteDeleted.mockReset();
    h.toastDeleteFailed.mockReset();
    h.toastCloudDeleteFailed.mockReset();
    h.toastDeviceCopyKept.mockReset();
    h.deleteCloudSite.mockReset().mockResolvedValue(undefined);
    h.downloadRemoteSite.mockReset().mockResolvedValue('local-9');

    window.history.replaceState({}, '', '/');
    localStorage.clear();
  });

  test('shows pending invitations on the sites page', () => {
    renderPage();

    expect(screen.getByTestId('pending-invites')).toBeInTheDocument();
  });

  test('signed out with no sites shows the empty state and a sign-in row', async () => {
    const user = userEvent.setup();
    setAccount({ status: 'signed-out', email: null, remoteSites: null });
    h.rowsState.accountStatus = 'signed-out';
    renderPage();

    expect(screen.getByRole('heading', { level: 1, name: 'All sites' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 2, name: 'No sites yet' })).toBeInTheDocument();
    expect(screen.getByText('Sign in to see your cloud sites.')).toBeInTheDocument();

    await user.click(screen.getAllByRole('button', { name: 'Sign in' })[0]);
    expect(screen.getByTestId('signin-dialog')).toBeInTheDocument();
  });

  test('signed in with no sites shows the single empty state with both actions', () => {
    renderPage();

    expect(screen.getByRole('heading', { level: 2, name: 'No sites yet' })).toBeInTheDocument();
    expect(screen.getByText('Make a site on this device or on Sparktype Cloud. You can move it later.')).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Create site' })).toHaveLength(2);
    expect(screen.queryByText('Sign in to see your cloud sites.')).not.toBeInTheDocument();
    expect(h.accountState.refresh).toHaveBeenCalledTimes(1);
  });

  test('a checkout return reopens the cloud step with the payment check', () => {
    rememberIntent(
      { type: 'create-cloud', name: 'Harbour Cafe', slug: 'harbour-cafe' },
      { awaiting: 'checkout' },
    );
    window.history.replaceState({}, '', '/#/?sparktype_checkout=return');

    renderPage();

    const dialog = screen.getByTestId('create-dialog');
    expect(JSON.parse(dialog.getAttribute('data-initial') ?? '{}')).toEqual({
      step: 2,
      kind: 'cloud',
      name: 'Harbour Cafe',
      slug: 'harbour-cafe',
      resumeCheckout: true,
    });
    expect(window.location.hash).not.toContain('sparktype_checkout');
  });

  test('a magic-link return resumes the cloud step once signed in', () => {
    rememberIntent(
      { type: 'create-cloud', name: 'Harbour Cafe', slug: 'harbour-cafe' },
      { awaiting: 'magic-link' },
    );

    renderPage();

    const dialog = screen.getByTestId('create-dialog');
    expect(JSON.parse(dialog.getAttribute('data-initial') ?? '{}')).toEqual({
      step: 2,
      kind: 'cloud',
      name: 'Harbour Cafe',
      slug: 'harbour-cafe',
    });
    expect(localStorage.getItem('sparktype:sign-in-intent')).toBeNull();
  });

  test('an expired magic link opens the sign-in dialog with the remembered email', () => {
    localStorage.setItem(LAST_SIGN_IN_EMAIL_KEY, 'alex@example.com');
    window.history.replaceState({}, '', '/#/?sparktype_signin=expired');

    renderPage();

    const dialog = screen.getByTestId('signin-dialog');
    expect(dialog).toHaveAttribute('data-state', 'expired');
    expect(dialog).toHaveAttribute('data-email', 'alex@example.com');
    expect(window.location.hash).not.toContain('sparktype_signin');
  });

  test('signed out with local sites shows the quiet sign-in strip', () => {
    setAccount({ status: 'signed-out', email: null, remoteSites: null });
    h.rowsState.accountStatus = 'signed-out';
    setRows([localRow(), localRow({ key: 'local:local-2', localSiteId: 'local-2', name: 'Portfolio' })]);
    renderPage();

    expect(screen.getByText('Sign in to see your cloud sites.')).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Sign in' }).length).toBeGreaterThanOrEqual(2);
  });

  test('signed out with a cloud site already on this device asks them to sync', () => {
    setAccount({ status: 'signed-out', email: null, remoteSites: null });
    h.rowsState.accountStatus = 'signed-out';
    setRows([cloudRow()]);
    renderPage();

    expect(screen.getByText('Sign in to sync your changes.')).toBeInTheDocument();
  });

  test('the signed-in header shows the email, cloud count, account, billing and sign out', async () => {
    const user = userEvent.setup();
    setAccount({
      email: 'alex@example.com',
      remoteSites: [{ id: 'r1' }, { id: 'r2' }, { id: 'r3' }, { id: 'r4' }],
      billing: { limits: { maxSites: 10 } },
    });
    setRows([localRow()]);
    renderPage();

    await user.click(screen.getByRole('button', { name: /alex@example\.com/ }));

    expect(screen.getAllByText('4 of 10 cloud sites').length).toBeGreaterThan(0);
    expect(screen.getByRole('menuitem', { name: 'Account' })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: 'Billing' })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: 'Sign out' })).toBeInTheDocument();

    await user.click(screen.getByRole('menuitem', { name: 'Billing' }));
    expect(h.fixBilling).toHaveBeenCalledTimes(1);
  });

  test('the account menu opens the account page', async () => {
    const user = userEvent.setup();
    setAccount({ email: 'alex@example.com' });
    setRows([localRow()]);
    renderPage();

    await user.click(screen.getByRole('button', { name: /alex@example\.com/ }));
    await user.click(screen.getByRole('menuitem', { name: 'Account' }));

    expect(h.navigate).toHaveBeenCalledWith('/account');
  });

  test('signing out clears the account and leaves local sites alone', async () => {
    const user = userEvent.setup();
    setRows([localRow()]);
    renderPage();

    await user.click(screen.getByRole('button', { name: /alex@example\.com/ }));
    await user.click(screen.getByRole('menuitem', { name: 'Sign out' }));

    await waitFor(() => expect(h.accountState.signOut).toHaveBeenCalledTimes(1));
    expect(h.toast.success).toHaveBeenCalledWith(
      'Signed out. Your cloud sites were removed from this device.',
    );
  });

  test('a sign-out the service does not confirm says so and claims nothing', async () => {
    const user = userEvent.setup();
    setRows([localRow()]);
    renderPage();
    h.accountState.signOut.mockRejectedValueOnce(new Error('offline'));

    await user.click(screen.getByRole('button', { name: /alex@example\.com/ }));
    await user.click(screen.getByRole('menuitem', { name: 'Sign out' }));

    await waitFor(() =>
      expect(h.toast.error).toHaveBeenCalledWith(
        "We couldn't sign you out. Check your connection and try again.",
      ),
    );
    expect(h.toast.success).not.toHaveBeenCalled();
  });

  test('a billing banner sits above the title', () => {
    h.rowsState.billing = { kind: 'past-due', graceUntil: null };
    setRows([localRow()]);
    renderPage();

    const banner = screen.getByTestId('billing-banner');
    expect(banner).toHaveAttribute('data-kind', 'past-due');

    const heading = screen.getByRole('heading', { level: 1, name: 'All sites' });
    expect(banner.compareDocumentPosition(heading) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  test('an editor-only account sees no billing banner; an owner does', () => {
    h.rowsState.billing = { kind: 'past-due', graceUntil: null };
    setRows([cloudRow({ role: 'editor', ownerName: 'Sam Taylor' })]);
    const { unmount } = renderPage();
    expect(screen.queryByTestId('billing-banner')).not.toBeInTheDocument();
    unmount();

    setRows([cloudRow({ role: 'owner' })]);
    renderPage();
    expect(screen.getByTestId('billing-banner')).toBeInTheDocument();
  });

  test('the create dialog offers manage cloud sites and fix billing', async () => {
    const user = userEvent.setup();
    setRows([cloudRow(), localRow()]);
    renderPage();

    await user.click(screen.getByRole('button', { name: 'Create site' }));
    expect(screen.getByTestId('create-dialog')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Fix billing in create' }));
    expect(h.fixBilling).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole('button', { name: 'Manage cloud sites' }));
    expect(screen.queryByTestId('create-dialog')).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1, name: 'Sparktype Cloud' })).toBeInTheDocument();
  });

  test('the cloud list loading shows skeleton rows and local rows at once', () => {
    setAccount({ remoteSites: null, remoteStatus: 'loading' });
    h.rowsState.remoteStatus = 'loading';
    setRows([localRow()]);
    renderPage();

    expect(screen.getByText('Garden log')).toBeInTheDocument();
    expect(screen.getAllByTestId('site-card-skeleton')).toHaveLength(2);
  });

  test.each([
    ['/?show=cloud', 'No cloud sites yet'],
    ['/', 'No sites yet'],
  ])('a failed cloud list with nothing else to show does not claim there are none (%s)', (entry, claim) => {
    setAccount({ remoteStatus: 'error' });
    h.rowsState.remoteStatus = 'error';
    setRows([]);
    renderPage(entry);

    expect(screen.getByText("Couldn't load your cloud sites. Check your connection and try again.")).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: claim })).not.toBeInTheDocument();
  });

  test('a failed cloud list explains the problem and retries', async () => {
    const user = userEvent.setup();
    setAccount({ remoteStatus: 'error' });
    h.rowsState.remoteStatus = 'error';
    setRows([localRow()]);
    renderPage();

    expect(
      screen.getByText("Couldn't load your cloud sites. Check your connection and try again."),
    ).toBeInTheDocument();
    expect(screen.getByText('Garden log')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(h.accountState.refreshRemoteSites).toHaveBeenCalledTimes(1);
  });

  test('search with no matches names the query and clears it', async () => {
    const user = userEvent.setup();
    setRows([
      localRow(),
      localRow({ key: 'local:2', localSiteId: 'local-2', name: 'Portfolio' }),
      localRow({ key: 'local:3', localSiteId: 'local-3', name: 'Recipes' }),
      localRow({ key: 'local:4', localSiteId: 'local-4', name: 'Studio' }),
      localRow({ key: 'local:5', localSiteId: 'local-5', name: 'Journal' }),
    ]);
    renderPage();

    await user.type(screen.getByRole('searchbox', { name: 'Search sites' }), 'zzz');

    expect(screen.getByText('No sites match \u201Czzz\u201D')).toBeInTheDocument();
    expect(screen.getByText('Check the spelling.')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Clear search' }));
    expect(screen.getByText('Garden log')).toBeInTheDocument();
  });

  test('the Cloud filter shows only cloud sites', () => {
    setRows([
      cloudRow(),
      cloudRow({ key: 'cloud:2', remoteSiteId: 'remote-2', name: 'Studio notes' }),
      cloudRow({ key: 'cloud:3', remoteSiteId: 'remote-3', name: 'Field guide' }),
      localRow(),
      localRow({ key: 'local:2', localSiteId: 'local-2', name: 'Portfolio' }),
    ]);
    renderPage('/?show=cloud');

    expect(screen.getByRole('heading', { level: 1, name: 'Sparktype Cloud' })).toBeInTheDocument();
    expect(screen.getByText('Harbour Cafe')).toBeInTheDocument();
    expect(screen.queryByText('Garden log')).not.toBeInTheDocument();
  });

  test('the On this device filter shows only local sites, with the backup note', () => {
    setRows([
      cloudRow(),
      cloudRow({ key: 'cloud:2', remoteSiteId: 'remote-2', name: 'Studio notes' }),
      cloudRow({ key: 'cloud:3', remoteSiteId: 'remote-3', name: 'Field guide' }),
      localRow(),
      localRow({ key: 'local:2', localSiteId: 'local-2', name: 'Portfolio' }),
    ]);
    renderPage('/?show=local');

    expect(screen.getByRole('heading', { level: 1, name: 'On this device' })).toBeInTheDocument();
    expect(screen.getByText('Garden log')).toBeInTheDocument();
    expect(screen.queryByText('Harbour Cafe')).not.toBeInTheDocument();
    expect(screen.getByText('Your browser can delete these sites. Back up the ones you want to keep.')).toBeInTheDocument();
  });

  test('anything else in the address is All sites', () => {
    setRows([
      cloudRow(),
      cloudRow({ key: 'cloud:2', remoteSiteId: 'remote-2', name: 'Studio notes' }),
      cloudRow({ key: 'cloud:3', remoteSiteId: 'remote-3', name: 'Field guide' }),
      localRow(),
      localRow({ key: 'local:2', localSiteId: 'local-2', name: 'Portfolio' }),
    ]);
    renderPage('/?show=nonsense');

    expect(screen.getByRole('heading', { level: 1, name: 'All sites' })).toBeInTheDocument();
    expect(screen.getByText('Harbour Cafe')).toBeInTheDocument();
    expect(screen.getByText('Garden log')).toBeInTheDocument();
  });

  test('all sites is one list with no sections, and shows where each site lives', () => {
    setRows([
      cloudRow(),
      cloudRow({ key: 'cloud:2', remoteSiteId: 'remote-2', name: 'Studio notes' }),
      cloudRow({ key: 'cloud:3', remoteSiteId: 'remote-3', name: 'Field guide' }),
      localRow(),
      localRow({ key: 'local:2', localSiteId: 'local-2', name: 'Portfolio' }),
    ]);
    renderPage();

    expect(screen.queryByRole('heading', { level: 2 })).not.toBeInTheDocument();
    expect(screen.getAllByRole('img', { name: 'Sparktype Cloud' })).toHaveLength(3);
    expect(screen.getAllByRole('img', { name: 'On this device' })).toHaveLength(2);
  });

  test('filtered views leave out the origin badge', () => {
    setRows([
      cloudRow(),
      cloudRow({ key: 'cloud:2', remoteSiteId: 'remote-2', name: 'Studio notes' }),
      cloudRow({ key: 'cloud:3', remoteSiteId: 'remote-3', name: 'Field guide' }),
      localRow(),
      localRow({ key: 'local:2', localSiteId: 'local-2', name: 'Portfolio' }),
    ]);
    renderPage('/?show=cloud');

    expect(screen.queryByRole('img', { name: 'Sparktype Cloud' })).not.toBeInTheDocument();
  });

  test('search combines with the filter', async () => {
    const user = userEvent.setup();
    setRows([
      cloudRow(),
      cloudRow({ key: 'cloud:2', remoteSiteId: 'remote-2', name: 'Studio notes' }),
      cloudRow({ key: 'cloud:3', remoteSiteId: 'remote-3', name: 'Field guide' }),
      localRow(),
      localRow({ key: 'local:2', localSiteId: 'local-2', name: 'Portfolio' }),
    ]);
    renderPage('/?show=local');

    await user.type(screen.getByRole('searchbox', { name: 'Search sites' }), 'garden');
    expect(screen.getByText('Garden log')).toBeInTheDocument();
    expect(screen.queryByText('Portfolio')).not.toBeInTheDocument();

    await user.clear(screen.getByRole('searchbox', { name: 'Search sites' }));
    await user.type(screen.getByRole('searchbox', { name: 'Search sites' }), 'harbour');
    expect(screen.getByText('No sites match \u201Charbour\u201D')).toBeInTheDocument();
  });

  test('signed out, the Cloud filter asks the person to sign in', async () => {
    const user = userEvent.setup();
    setAccount({ status: 'signed-out', email: null, remoteSites: null });
    h.rowsState.accountStatus = 'signed-out';
    setRows([localRow()]);
    renderPage('/?show=cloud');

    expect(screen.getByRole('heading', { level: 2, name: 'Sign in to see your cloud sites' })).toBeInTheDocument();
    const signInButtons = screen.getAllByRole('button', { name: 'Sign in' });
    expect(signInButtons).toHaveLength(2); // the header's, and the one in the page
    await user.click(signInButtons[1]);
    expect(screen.getByTestId('signin-dialog')).toBeInTheDocument();
  });

  test('while the account is still being checked, the Cloud filter shows placeholders, not a sign-in prompt', () => {
    setAccount({ status: 'unknown', email: null, remoteSites: null });
    setRows([localRow()]);
    renderPage('/?show=cloud');

    expect(screen.queryByRole('heading', { name: 'Sign in to see your cloud sites' })).not.toBeInTheDocument();
    expect(screen.getAllByTestId('site-card-skeleton')).toHaveLength(2);
  });

  test('when Sparktype Cloud cannot be reached, the Cloud filter says so and retries', async () => {
    const user = userEvent.setup();
    setAccount({ status: 'unreachable', email: null, remoteSites: null });
    setRows([localRow()]);
    renderPage('/?show=cloud');

    expect(screen.getByRole('heading', { level: 2, name: 'Couldn\u2019t reach Sparktype Cloud' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Sign in to see your cloud sites' })).not.toBeInTheDocument();
    h.accountState.refresh.mockClear();
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(h.accountState.refresh).toHaveBeenCalledTimes(1);
  });

  test('before the first cloud list request, the Cloud filter does not claim there are none', () => {
    setAccount({ remoteSites: null, remoteStatus: 'idle' });
    h.rowsState.remoteStatus = 'idle';
    setRows([localRow()]);
    renderPage('/?show=cloud');

    expect(screen.queryByRole('heading', { name: 'No cloud sites yet' })).not.toBeInTheDocument();
    expect(screen.getAllByTestId('site-card-skeleton')).toHaveLength(2);
  });

  test('signed out, the Cloud filter still lists cloud sites that are on this device', () => {
    setAccount({ status: 'signed-out', email: null, remoteSites: null });
    h.rowsState.accountStatus = 'signed-out';
    setRows([cloudRow(), localRow()]);
    renderPage('/?show=cloud');

    expect(screen.getByText('Harbour Cafe')).toBeInTheDocument();
    expect(screen.getByText('Sign in to sync your changes.')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Sign in to see your cloud sites' })).not.toBeInTheDocument();
  });

  test('signed in with no cloud sites, the Cloud filter offers to create one', async () => {
    const user = userEvent.setup();
    setRows([localRow()]);
    renderPage('/?show=cloud');

    expect(screen.getByRole('heading', { level: 2, name: 'No cloud sites yet' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Create cloud site' }));
    expect(screen.getByTestId('create-dialog')).toBeInTheDocument();
  });

  test('Back up sites on the local view backs up the only local site directly', async () => {
    const user = userEvent.setup();
    setRows([localRow()]);
    renderPage('/?show=local');

    await user.click(screen.getByRole('button', { name: 'Back up sites' }));
    expect(h.exportBackup).toHaveBeenCalledWith('local-1');
  });

  test('Back up sites with several local sites asks which one', async () => {
    const user = userEvent.setup();
    setRows([localRow(), localRow({ key: 'local:2', localSiteId: 'local-2', name: 'Portfolio' })]);
    renderPage('/?show=local');

    await user.click(screen.getByRole('button', { name: 'Back up sites' }));
    expect(h.exportBackup).not.toHaveBeenCalled();
    const dialog = screen.getByRole('dialog', { name: 'Back up a site' });
    await user.click(within(dialog).getByRole('button', { name: 'Portfolio' }));
    expect(h.exportBackup).toHaveBeenCalledWith('local-2');
  });

  test('the Import menu keeps every import route', async () => {
    const user = userEvent.setup();
    setRows([localRow()]);
    renderPage();

    await user.click(screen.getByRole('button', { name: 'Import' }));
    expect(screen.getByRole('menuitem', { name: 'Upload ZIP file' })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: 'Import from GitHub repo' })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: 'Import from URL' })).toBeInTheDocument();

    await user.click(screen.getByRole('menuitem', { name: 'Import from GitHub repo' }));
    expect(screen.getByTestId('import-modal')).toHaveTextContent('github');
  });

  test('the URL import opens the URL modal', async () => {
    const user = userEvent.setup();
    setRows([localRow()]);
    renderPage();

    await user.click(screen.getByRole('button', { name: 'Import' }));
    await user.click(screen.getByRole('menuitem', { name: 'Import from URL' }));
    expect(screen.getByTestId('import-modal')).toHaveTextContent('url');
  });

  test('Open on a local row goes to the editor', async () => {
    const user = userEvent.setup();
    setRows([localRow()]);
    renderPage();

    await user.click(screen.getByRole('button', { name: 'Garden log' }));
    expect(h.navigate).toHaveBeenCalledWith('/sites/local-1/edit');
  });

  test('Open on a cloud site not on this device downloads it, then opens it', async () => {
    const user = userEvent.setup();
    setRows([remoteOnlyRow()]);
    renderPage();

    await user.click(screen.getByRole('button', { name: 'Away site' }));
    const dialog = screen.getByTestId('open-cloud-dialog');
    expect(dialog).toHaveAttribute('data-name', 'Away site');

    await user.click(within(dialog).getByRole('button', { name: 'Finish download' }));

    await waitFor(() => expect(h.appState.initializeSites).toHaveBeenCalledTimes(1));
    expect(h.appState.loadSite).toHaveBeenCalledWith('local-9');
    expect(h.navigate).toHaveBeenCalledWith('/sites/local-9/edit');
  });

  test('download a local copy toasts with an Open action that opens the copy', async () => {
    const user = userEvent.setup();
    setRows([cloudRow()]);
    renderPage();

    await user.click(screen.getByRole('button', { name: 'Actions for Harbour Cafe' }));
    await user.click(screen.getByRole('menuitem', { name: 'Download a local copy' }));

    await waitFor(() =>
      expect(h.duplicateSiteAsLocal).toHaveBeenCalledWith('local-1'),
    );
    expect(h.toastLocalCopyReady).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'Harbour Cafe (copy)' }),
    );

    const onOpen = h.toastLocalCopyReady.mock.calls[0][0].onOpen as () => void;
    onOpen();
    expect(h.navigate).toHaveBeenCalledWith('/sites/copy-1/edit');
  });

  test('Move to Sparktype Cloud opens the move dialog for that local site', async () => {
    const user = userEvent.setup();
    setRows([localRow()]);
    renderPage();

    expect(screen.queryByTestId('move-dialog')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Actions for/ }));
    await user.click(screen.getByRole('menuitem', { name: 'Move to Sparktype Cloud' }));

    const dialog = screen.getByTestId('move-dialog');
    expect(dialog).toHaveAttribute('data-site', 'local-1');
    expect(dialog).toHaveAttribute('data-resume', 'false');

    await user.click(screen.getByRole('button', { name: 'Open moved site' }));
    expect(h.navigate).toHaveBeenCalledWith('/sites/local-1/edit');
    expect(screen.queryByTestId('move-dialog')).not.toBeInTheDocument();
  });

  test('Settings on a cloud row on this device opens its Publishing settings', async () => {
    const user = userEvent.setup();
    setRows([cloudRow()]);
    renderPage();

    await user.click(screen.getByRole('button', { name: 'Actions for Harbour Cafe' }));
    await user.click(screen.getByRole('menuitem', { name: 'Site settings' }));
    expect(h.navigate).toHaveBeenCalledWith('/sites/local-1/settings/publishing');
  });

  test('Go live on an offline row opens the take-online flow', async () => {
    const user = userEvent.setup();
    setRows([
      cloudRow({
        status: { label: 'Unpublished', tone: 'offline' },
        online: false,
        actions: {
          ...cloudRow().actions,
          takeOnline: true,
          takeOffline: false,
        },
      }),
    ]);
    renderPage();

    await user.click(screen.getByRole('button', { name: 'Actions for Harbour Cafe' }));
    await user.click(screen.getByRole('menuitem', { name: 'Go live' }));
    expect(h.navigate).toHaveBeenCalledWith('/sites/local-1/publish/site');
  });

  test('Unpublish site on an online row opens the confirmation', async () => {
    const user = userEvent.setup();
    setRows([cloudRow()]);
    renderPage();

    await user.click(screen.getByRole('button', { name: 'Actions for Harbour Cafe' }));
    await user.click(screen.getByRole('menuitem', { name: 'Unpublish site' }));

    expect(await screen.findByText('Unpublish your site?')).toBeInTheDocument();
  });

  test('Delete asks for confirmation, then deletes the local site', async () => {
    const user = userEvent.setup();
    setRows([localRow()]);
    renderPage();

    await user.click(screen.getByRole('button', { name: 'Actions for Garden log' }));
    await user.click(screen.getByRole('menuitem', { name: 'Delete site' }));

    expect(screen.getByTestId('delete-dialog')).toHaveAttribute('data-name', 'Garden log');
    await user.click(screen.getByRole('button', { name: 'Confirm delete' }));

    await waitFor(() => expect(h.appState.deleteSiteAndState).toHaveBeenCalledWith('local-1'));
    expect(h.toastSiteDeleted).toHaveBeenCalledWith('Garden log');
  });

  test('a delete confirmed after what it removes changed deletes nothing', async () => {
    const user = userEvent.setup();
    setRows([localRow()]);
    const { rerender } = renderPage();

    await user.click(screen.getByRole('button', { name: 'Actions for Garden log' }));
    await user.click(screen.getByRole('menuitem', { name: 'Delete site' }));
    expect(screen.getByTestId('delete-dialog')).toBeInTheDocument();

    // The site finishes moving to Sparktype Cloud while the dialog is open.
    setRows([cloudRow()]);
    rerender(
      <MemoryRouter>
        <HomePageDashboard />
      </MemoryRouter>,
    );

    await user.click(screen.getByRole('button', { name: 'Confirm delete' }));

    await waitFor(() =>
      expect(h.toast.error).toHaveBeenCalledWith(
        'This site changed while the dialog was open. Open Delete again to see what it removes.',
      ),
    );
    expect(h.appState.deleteSiteAndState).not.toHaveBeenCalled();
    expect(h.deleteCloudSite).not.toHaveBeenCalled();
    expect(h.toastSiteDeleted).not.toHaveBeenCalled();
  });

  test('Export from a delete dialog opened on a local site exports the copy on this device once it is a cloud site', async () => {
    const user = userEvent.setup();
    setRows([localRow()]);
    const { rerender } = renderPage();

    await user.click(screen.getByRole('button', { name: 'Actions for Garden log' }));
    await user.click(screen.getByRole('menuitem', { name: 'Delete site' }));

    setRows([cloudRow()]);
    rerender(
      <MemoryRouter>
        <HomePageDashboard />
      </MemoryRouter>,
    );

    await user.click(screen.getByRole('button', { name: 'Export site' }));

    await waitFor(() => expect(h.exportBackup).toHaveBeenCalledWith('local-1'));
  });

  async function openDelete(user: ReturnType<typeof userEvent.setup>, name: string) {
    await user.click(screen.getByRole('button', { name: `Actions for ${name}` }));
    await user.click(screen.getByRole('menuitem', { name: 'Delete site' }));
  }

  test('a local site is deleted from this device only', async () => {
    const user = userEvent.setup();
    setRows([localRow()]);
    renderPage();

    await openDelete(user, 'Garden log');

    expect(screen.getByTestId('delete-dialog')).toHaveAttribute('data-scope', 'device');
  });

  test('deleting a cloud site with a copy on this device removes both', async () => {
    const user = userEvent.setup();
    setRows([cloudRow()]);
    renderPage();

    await openDelete(user, 'Harbour Cafe');
    expect(screen.getByTestId('delete-dialog')).toHaveAttribute('data-scope', 'cloud-and-device');
    await user.click(screen.getByRole('button', { name: 'Confirm delete' }));

    await waitFor(() =>
      expect(h.deleteCloudSite).toHaveBeenCalledWith({ remoteSiteId: 'remote-1', localSiteId: 'local-1' }),
    );
    expect(h.toastSiteDeleted).toHaveBeenCalledWith('Harbour Cafe');
    expect(h.appState.deleteSiteAndState).not.toHaveBeenCalled();
  });

  test('deleting a cloud site that is not on this device removes the cloud copy only', async () => {
    const user = userEvent.setup();
    setRows([remoteOnlyRow()]);
    renderPage();

    await openDelete(user, 'Away site');
    expect(screen.getByTestId('delete-dialog')).toHaveAttribute('data-scope', 'cloud');
    await user.click(screen.getByRole('button', { name: 'Confirm delete' }));

    await waitFor(() =>
      expect(h.deleteCloudSite).toHaveBeenCalledWith({ remoteSiteId: 'remote-2', localSiteId: undefined }),
    );
    expect(h.toastSiteDeleted).toHaveBeenCalledWith('Away site');
  });

  test('a refused cloud delete says nothing was changed', async () => {
    const user = userEvent.setup();
    h.deleteCloudSite.mockRejectedValue(new Error('network'));
    setRows([cloudRow()]);
    renderPage();

    await openDelete(user, 'Harbour Cafe');
    await user.click(screen.getByRole('button', { name: 'Confirm delete' }));

    await waitFor(() => expect(h.toastCloudDeleteFailed).toHaveBeenCalledWith('Harbour Cafe'));
    expect(h.toastSiteDeleted).not.toHaveBeenCalled();
  });

  test('a device copy that will not delete is reported after the cloud copy is gone', async () => {
    const user = userEvent.setup();
    const { DeviceCopyNotDeletedError } = await import('@/features/sites/deleteCloudSite');
    h.deleteCloudSite.mockRejectedValue(new DeviceCopyNotDeletedError(new Error('disk')));
    setRows([cloudRow()]);
    renderPage();

    await openDelete(user, 'Harbour Cafe');
    await user.click(screen.getByRole('button', { name: 'Confirm delete' }));

    await waitFor(() => expect(h.toastDeviceCopyKept).toHaveBeenCalledWith('Harbour Cafe'));
    expect(h.toastCloudDeleteFailed).not.toHaveBeenCalled();
    expect(h.toastSiteDeleted).not.toHaveBeenCalled();
  });

  test('Export on a cloud site with a copy on this device exports that copy', async () => {
    const user = userEvent.setup();
    setRows([cloudRow()]);
    renderPage();

    await openDelete(user, 'Harbour Cafe');
    await user.click(screen.getByRole('button', { name: 'Export site' }));

    await waitFor(() => expect(h.exportBackup).toHaveBeenCalledWith('local-1'));
    expect(h.downloadRemoteSite).not.toHaveBeenCalled();
  });

  test('Export on a cloud site that is not on this device downloads it first, and the delete then removes both copies', async () => {
    const user = userEvent.setup();
    setRows([remoteOnlyRow()]);
    const { rerender } = renderPage();

    await openDelete(user, 'Away site');
    await user.click(screen.getByRole('button', { name: 'Export site' }));

    await waitFor(() => expect(h.exportBackup).toHaveBeenCalledWith('local-9'));
    expect(h.downloadRemoteSite).toHaveBeenCalledWith('remote-2');
    expect(screen.getByTestId('delete-dialog')).toHaveAttribute('data-scope', 'cloud-and-device');

    // The download makes the site a cloud site with a copy on this device.
    setRows([
      cloudRow({ key: 'cloud:remote-2', localSiteId: 'local-9', remoteSiteId: 'remote-2', name: 'Away site' }),
    ]);
    rerender(
      <MemoryRouter>
        <HomePageDashboard />
      </MemoryRouter>,
    );
    await user.click(screen.getByRole('button', { name: 'Confirm delete' }));

    await waitFor(() =>
      expect(h.deleteCloudSite).toHaveBeenCalledWith({ remoteSiteId: 'remote-2', localSiteId: 'local-9' }),
    );
    expect(h.toast.error).not.toHaveBeenCalled();
  });

  test('a download that fails before export says so and exports nothing', async () => {
    const user = userEvent.setup();
    h.downloadRemoteSite.mockRejectedValue(new Error('network'));
    setRows([remoteOnlyRow()]);
    renderPage();

    await openDelete(user, 'Away site');
    await user.click(screen.getByRole('button', { name: 'Export site' }));

    await waitFor(() =>
      expect(h.toast.error).toHaveBeenCalledWith(
        "Couldn't download Away site to export it. Check your connection and try again.",
      ),
    );
    expect(h.exportBackup).not.toHaveBeenCalled();
  });

  test('Export from a local row downloads its backup', async () => {
    const user = userEvent.setup();
    setRows([localRow()]);
    renderPage();

    await user.click(screen.getByRole('button', { name: 'Actions for Garden log' }));
    await user.click(screen.getByRole('menuitem', { name: 'Back up site' }));
    expect(h.exportBackup).toHaveBeenCalledWith('local-1');
  });

  test('Visit on a cloud row opens the address in a new tab', async () => {
    const user = userEvent.setup();
    const openSpy = vi.spyOn(window, 'open').mockImplementation(() => null);
    setRows([cloudRow()]);
    renderPage();

    await user.click(screen.getByRole('button', { name: 'Actions for Harbour Cafe' }));
    await user.click(screen.getByRole('menuitem', { name: 'Visit site' }));

    expect(openSpy).toHaveBeenCalledWith(
      'https://harbour-cafe.sparktype.site',
      '_blank',
      'noopener,noreferrer',
    );
  });
});
