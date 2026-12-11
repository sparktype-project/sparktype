import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, test, vi } from 'vitest';
import { SiteRowItem } from '../SiteRowItem';
import type { SiteRow, SiteRowActions } from '../siteRows';

const localActions: SiteRowActions = {
  open: true,
  visit: false,
  settings: false,
  downloadLocalCopy: false,
  moveToCloud: true,
  export: true,
  delete: true,
  takeOnline: false,
  takeOffline: false,
};

const cloudActions: SiteRowActions = {
  open: true,
  visit: true,
  settings: true,
  downloadLocalCopy: true,
  moveToCloud: false,
  export: false,
  delete: false,
  takeOnline: false,
  takeOffline: true,
};

function localRow(over: Partial<SiteRow> = {}): SiteRow {
  return {
    key: 'local:local-1',
    kind: 'local',
    localSiteId: 'local-1',
    name: 'Garden log',
    subline: 'On this device · 4.2 MB',
    updatedText: 'Edited yesterday',
    actions: localActions,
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
    address: {
      label: 'harbour-cafe.sparktype.site',
      href: 'https://harbour-cafe.sparktype.site',
    },
    status: { label: 'Online', tone: 'live' },
    updatedText: 'Published 2 hours ago',
    actions: cloudActions,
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
    status: { label: 'Online', tone: 'live' },
    updatedText: 'Published last week',
    actions: { ...cloudActions, settings: false, downloadLocalCopy: false },
    ...over,
  };
}

function renderRow(row: SiteRow, overrides: Partial<Parameters<typeof SiteRowItem>[0]> = {}) {
  const callbacks = {
    onOpen: vi.fn(),
    onOpenRemote: vi.fn(),
    onVisit: vi.fn(),
    onSettings: vi.fn(),
    onTakeOnline: vi.fn(),
    onTakeOffline: vi.fn(),
    onFixBilling: vi.fn(),
    onDownloadLocalCopy: vi.fn(),
    onMoveToCloud: vi.fn(),
    onExport: vi.fn(),
    onDelete: vi.fn(),
  };

  render(
    <table>
      <tbody>
        <SiteRowItem row={row} showStatus {...callbacks} {...overrides} />
      </tbody>
    </table>,
  );

  return callbacks;
}

describe('SiteRowItem', () => {
  test('a local row shows its name, device subline and no cloud icon', () => {
    renderRow(localRow());

    expect(screen.getByText('Garden log')).toBeInTheDocument();
    expect(screen.getByText(/On this device/)).toBeInTheDocument();
    expect(screen.queryByLabelText('Cloud site')).not.toBeInTheDocument();
    expect(screen.getByText('Edited yesterday')).toBeInTheDocument();
  });

  test('a long name truncates with the full name available on hover', () => {
    const name = 'A very long site name that does not fit in the row';
    renderRow(localRow({ name }));
    expect(screen.getByText(name)).toHaveAttribute('title', name);
  });

  test('hides the status cell when the table has no cloud rows', () => {
    renderRow(localRow(), { showStatus: false });
    expect(screen.getAllByRole('cell')).toHaveLength(3);
  });

  test('a cloud row marks the name, links the address and shows its status', () => {
    renderRow(cloudRow());

    expect(screen.getByLabelText('Cloud site')).toBeInTheDocument();
    const link = screen.getByRole('link', { name: /harbour-cafe\.sparktype\.site/ });
    expect(link).toHaveAttribute('href', 'https://harbour-cafe.sparktype.site');
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', 'noopener noreferrer');
    expect(screen.getByText('Online')).toBeInTheDocument();
    expect(screen.getByText('Published 2 hours ago')).toBeInTheDocument();
  });

  const statusCases: Array<[string, NonNullable<SiteRow['status']>, string | undefined]> = [
    [
      'Going online',
      { label: 'Going online', tone: 'progress', note: 'This can take a minute' },
      'This can take a minute',
    ],
    [
      'Suspended',
      { label: 'Suspended', tone: 'error', note: 'Offline. Read only.' },
      'Offline. Read only.',
    ],
    ['Offline', { label: 'Offline', tone: 'offline' }, undefined],
    ['Online', { label: 'Online', tone: 'live' }, undefined],
  ];

  test.each(statusCases)('renders the %s status with its word and note', (label, status, note) => {
    renderRow(cloudRow({ status }));

    expect(screen.getByText(label)).toBeInTheDocument();
    if (note) expect(screen.getByText(note)).toBeInTheDocument();
  });

  test('an Offline row offers a take-online link under the status', async () => {
    const user = userEvent.setup();
    const callbacks = renderRow(
      cloudRow({
        status: { label: 'Offline', tone: 'offline' },
        actions: { ...cloudActions, takeOnline: true, takeOffline: false },
      }),
    );

    const link = screen.getByRole('button', { name: 'Take site online' });
    expect(link).toHaveClass('text-emerald-700');
    await user.click(link);
    expect(callbacks.onTakeOnline).toHaveBeenCalledWith(expect.objectContaining({ kind: 'cloud' }));
  });

  test('an Online row has no take-online link', () => {
    renderRow(cloudRow());
    expect(screen.queryByRole('button', { name: 'Take site online' })).not.toBeInTheDocument();
  });

  test('a Suspended row offers Fix billing under the status', async () => {
    const user = userEvent.setup();
    const callbacks = renderRow(
      cloudRow({ status: { label: 'Suspended', tone: 'error', note: 'Offline. Read only.' } }),
    );

    await user.click(screen.getByRole('button', { name: 'Fix billing' }));
    expect(callbacks.onFixBilling).toHaveBeenCalledTimes(1);
  });

  test('the row menu offers Take site online for an offline row', async () => {
    const user = userEvent.setup();
    const callbacks = renderRow(
      cloudRow({
        status: { label: 'Offline', tone: 'offline' },
        actions: { ...cloudActions, takeOnline: true, takeOffline: false },
      }),
    );

    await user.click(screen.getByRole('button', { name: 'More actions for Harbour Cafe' }));
    await user.click(screen.getByRole('menuitem', { name: 'Take site online' }));
    expect(callbacks.onTakeOnline).toHaveBeenCalledTimes(1);
  });

  test('the row menu offers Take site offline for an online row', async () => {
    const user = userEvent.setup();
    const callbacks = renderRow(cloudRow());

    await user.click(screen.getByRole('button', { name: 'More actions for Harbour Cafe' }));
    await user.click(screen.getByRole('menuitem', { name: 'Take site offline' }));
    expect(callbacks.onTakeOffline).toHaveBeenCalledTimes(1);
  });

  const syncCases: Array<[string, NonNullable<SiteRow['sync']>['tone'], string]> = [
    ["Not synced, you're offline", 'warning', 'text-amber-600'],
    ['Not synced', 'error', 'text-destructive'],
  ];

  test.each(syncCases)('renders the %s sync chip in the right tone', (label, tone, className) => {
    renderRow(cloudRow({ sync: { label, tone } }));

    expect(screen.getByText(label)).toHaveClass(className);
  });

  test('Open opens a local row', async () => {
    const user = userEvent.setup();
    const local = renderRow(localRow());

    await user.click(screen.getByRole('button', { name: 'Open' }));
    expect(local.onOpen).toHaveBeenCalledWith(expect.objectContaining({ kind: 'local' }));
  });

  test('Open on a cloud-remote-only row downloads it first', async () => {
    const user = userEvent.setup();
    const remote = renderRow(remoteOnlyRow());

    await user.click(screen.getByRole('button', { name: 'Open' }));
    expect(remote.onOpenRemote).toHaveBeenCalledWith(
      expect.objectContaining({ kind: 'cloud-remote-only' }),
    );
    expect(remote.onOpen).not.toHaveBeenCalled();
  });

  test('a cloud row menu offers Settings, Visit and Download a local copy', async () => {
    const user = userEvent.setup();
    const callbacks = renderRow(cloudRow());

    await user.click(screen.getByRole('button', { name: 'More actions for Harbour Cafe' }));

    expect(screen.getByRole('menuitem', { name: 'Settings' })).toBeInTheDocument();
    expect(
      screen.getByRole('menuitem', { name: 'Visit harbour-cafe.sparktype.site' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: 'Download a local copy' })).toBeInTheDocument();

    await user.click(screen.getByRole('menuitem', { name: 'Settings' }));
    expect(callbacks.onSettings).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole('button', { name: 'More actions for Harbour Cafe' }));
    await user.click(screen.getByRole('menuitem', { name: 'Visit harbour-cafe.sparktype.site' }));
    expect(callbacks.onVisit).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole('button', { name: 'More actions for Harbour Cafe' }));
    await user.click(screen.getByRole('menuitem', { name: 'Download a local copy' }));
    expect(callbacks.onDownloadLocalCopy).toHaveBeenCalledTimes(1);
  });

  test('a local row menu offers Move, Export and Delete', async () => {
    const user = userEvent.setup();
    const callbacks = renderRow(localRow());

    await user.click(screen.getByRole('button', { name: 'More actions for Garden log' }));
    expect(screen.getByRole('menuitem', { name: 'Move to Sparktype Cloud' })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: 'Export' })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: 'Delete' })).toBeInTheDocument();

    await user.click(screen.getByRole('menuitem', { name: 'Move to Sparktype Cloud' }));
    expect(callbacks.onMoveToCloud).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole('button', { name: 'More actions for Garden log' }));
    await user.click(screen.getByRole('menuitem', { name: 'Export' }));
    expect(callbacks.onExport).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole('button', { name: 'More actions for Garden log' }));
    await user.click(screen.getByRole('menuitem', { name: 'Delete' }));
    expect(callbacks.onDelete).toHaveBeenCalledTimes(1);
  });

  test('a remote-only row has no Settings or Download item', async () => {
    const user = userEvent.setup();
    renderRow(remoteOnlyRow());

    await user.click(screen.getByRole('button', { name: 'More actions for Away site' }));
    expect(screen.queryByRole('menuitem', { name: 'Settings' })).not.toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: 'Download a local copy' })).not.toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: 'Visit away-site.sparktype.site' })).toBeInTheDocument();
  });

  test('the row menu is keyboard operable', async () => {
    const user = userEvent.setup();
    const callbacks = renderRow(localRow());

    const trigger = screen.getByRole('button', { name: 'More actions for Garden log' });
    trigger.focus();
    await user.keyboard('{Enter}');
    expect(screen.getByRole('menuitem', { name: 'Export' })).toBeInTheDocument();

    await user.keyboard('{Enter}');
    expect(callbacks.onMoveToCloud).toHaveBeenCalled();
  });
});
