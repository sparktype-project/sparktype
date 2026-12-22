import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import type { SiteRow, SiteRowActions } from '../siteRows';

const thumbnail = { url: null as string | null };
vi.mock('../useSiteThumbnail', () => ({ useSiteThumbnail: () => thumbnail.url }));

import { SiteCard, type SiteCardActions } from '../SiteCard';

const localActions: SiteRowActions = {
  open: true, visit: false, settings: false, downloadLocalCopy: false,
  moveToCloud: true, export: true, delete: true, takeOnline: false, takeOffline: false,
};
const cloudActions: SiteRowActions = {
  open: true, visit: true, settings: true, downloadLocalCopy: true,
  moveToCloud: false, export: false, delete: true, takeOnline: false, takeOffline: true,
};

const localRow = (over: Partial<SiteRow> = {}): SiteRow => ({
  key: 'local:l1', kind: 'local', localSiteId: 'l1', name: 'Garden log', subline: '12 pages',
  updatedText: '', actions: localActions, ...over,
});
const cloudRow = (over: Partial<SiteRow> = {}): SiteRow => ({
  key: 'cloud:r1', kind: 'cloud', localSiteId: 'l1', remoteSiteId: 'r1', name: 'Harbour Cafe',
  address: { label: 'harbour.sparktype.site', href: 'https://harbour.sparktype.site' },
  status: { label: 'Live', tone: 'live' }, updatedText: 'Published 2 hours ago',
  actions: cloudActions, ...over,
});

function handlers(): SiteCardActions {
  return {
    onOpen: vi.fn(), onOpenRemote: vi.fn(), onVisit: vi.fn(), onSettings: vi.fn(),
    onDownloadLocalCopy: vi.fn(), onMoveToCloud: vi.fn(), onExport: vi.fn(), onDelete: vi.fn(),
    onTakeOnline: vi.fn(), onTakeOffline: vi.fn(), onFixBilling: vi.fn(),
  };
}

function renderCard(row: SiteRow, props: { showOrigin?: boolean } = {}, h = handlers()) {
  render(<SiteCard row={row} showOrigin={props.showOrigin ?? true} {...h} />);
  return h;
}

async function openMenu(name: string) {
  await userEvent.click(screen.getByRole('button', { name: `Actions for ${name}` }));
}

describe('SiteCard', () => {
  beforeEach(() => {
    thumbnail.url = null;
  });

  test('the name opens a local site', async () => {
    const h = renderCard(localRow());
    await userEvent.click(screen.getByRole('button', { name: 'Garden log' }));
    expect(h.onOpen).toHaveBeenCalledTimes(1);
  });

  test('the name of a cloud site that is not on this device asks to open it from the cloud', async () => {
    const h = renderCard(cloudRow({ kind: 'cloud-remote-only', localSiteId: undefined, subline: 'Not on this device yet' }));
    await userEvent.click(screen.getByRole('button', { name: 'Harbour Cafe' }));
    expect(h.onOpenRemote).toHaveBeenCalledTimes(1);
    expect(h.onOpen).not.toHaveBeenCalled();
  });

  test('shows a placeholder until the site has a thumbnail', () => {
    renderCard(localRow());
    expect(screen.getByTestId('thumbnail-placeholder')).toBeInTheDocument();
    expect(document.querySelector('img')).toBeNull();
  });

  test('shows the thumbnail as a decorative image', () => {
    thumbnail.url = 'blob:thumb';
    renderCard(localRow());
    const img = document.querySelector('img');
    expect(img).toHaveAttribute('src', 'blob:thumb');
    expect(img).toHaveAttribute('alt', '');
    expect(screen.queryByTestId('thumbnail-placeholder')).toBeNull();
  });

  test('names the origin of a cloud site and of a local site', () => {
    renderCard(cloudRow());
    expect(screen.getByRole('img', { name: 'Sparktype Cloud' })).toBeInTheDocument();
  });

  test('names the origin of a local site', () => {
    renderCard(localRow());
    expect(screen.getByRole('img', { name: 'On this device' })).toBeInTheDocument();
  });

  test('leaves the origin out when asked', () => {
    renderCard(cloudRow(), { showOrigin: false });
    expect(screen.queryByRole('img', { name: 'Sparktype Cloud' })).toBeNull();
  });

  test.each([
    ['Live', { label: 'Live', tone: 'live' }],
    ['Unpublished', { label: 'Unpublished', tone: 'offline' }],
    ['Going live', { label: 'Going live', tone: 'progress', note: 'This can take a minute' }],
    ['Suspended', { label: 'Suspended', tone: 'error', note: 'Offline. Read only.' }],
  ] as const)('a cloud site shows its %s status on the thumbnail', (label, status) => {
    renderCard(cloudRow({ status }));
    expect(screen.getByText(label)).toBeInTheDocument();
    if ('note' in status) expect(screen.getByText(status.note)).toBeInTheDocument();
  });

  test('a local site has no status', () => {
    renderCard(localRow());
    expect(screen.queryByText('Live')).toBeNull();
    expect(screen.queryByText('Unpublished')).toBeNull();
  });

  test('shows the address as a link and the page count for a local site', () => {
    renderCard(cloudRow());
    expect(screen.getByRole('link', { name: /harbour\.sparktype\.site/ })).toHaveAttribute('href', 'https://harbour.sparktype.site');
  });

  test('shows the page count for a local site', () => {
    renderCard(localRow());
    expect(screen.getByText('12 pages')).toBeInTheDocument();
  });

  test('shows a sync problem on a cloud site', () => {
    renderCard(cloudRow({ sync: { label: 'Needs your attention', tone: 'warning' } }));
    expect(screen.getByText('Needs your attention')).toBeInTheDocument();
  });

  test('a suspended site offers Fix billing', async () => {
    const h = renderCard(cloudRow({ status: { label: 'Suspended', tone: 'error', note: 'Offline. Read only.' } }));
    await userEvent.click(screen.getByRole('button', { name: 'Fix billing' }));
    expect(h.onFixBilling).toHaveBeenCalledTimes(1);
  });

  test('other sites have no Fix billing', () => {
    renderCard(cloudRow());
    expect(screen.queryByRole('button', { name: 'Fix billing' })).toBeNull();
  });

  test('the menu of a local site lists its actions and Back up site exports', async () => {
    const h = renderCard(localRow());
    await openMenu('Garden log');
    const menu = screen.getByRole('menu');
    expect(within(menu).getAllByRole('menuitem').map((item) => item.textContent)).toEqual([
      'Edit site', 'Move to Sparktype Cloud', 'Back up site', 'Delete site',
    ]);
    await userEvent.click(within(menu).getByRole('menuitem', { name: 'Back up site' }));
    expect(h.onExport).toHaveBeenCalledTimes(1);
  });

  test('the menu of an online cloud site lists its actions', async () => {
    renderCard(cloudRow());
    await openMenu('Harbour Cafe');
    expect(within(screen.getByRole('menu')).getAllByRole('menuitem').map((item) => item.textContent)).toEqual([
      'Edit site', 'Visit site', 'Site settings', 'Unpublish site', 'Download a local copy', 'Delete site',
    ]);
  });

  test('an offline cloud site is taken online from the menu', async () => {
    const h = renderCard(cloudRow({ status: { label: 'Unpublished', tone: 'offline' }, actions: { ...cloudActions, takeOffline: false, takeOnline: true } }));
    await openMenu('Harbour Cafe');
    await userEvent.click(screen.getByRole('menuitem', { name: 'Go live' }));
    expect(h.onTakeOnline).toHaveBeenCalledTimes(1);
  });

  test('Delete site calls back', async () => {
    const h = renderCard(localRow());
    await openMenu('Garden log');
    await userEvent.click(screen.getByRole('menuitem', { name: 'Delete site' }));
    expect(h.onDelete).toHaveBeenCalledTimes(1);
  });

  test('Delete site on a cloud site calls back with that row', async () => {
    const row = cloudRow();
    const h = renderCard(row);
    await openMenu('Harbour Cafe');
    await userEvent.click(screen.getByRole('menuitem', { name: 'Delete site' }));
    expect(h.onDelete).toHaveBeenCalledWith(row);
  });

  test('an editor site is marked with the owner’s name and hides owner-only controls', async () => {
    const editorActions: SiteRowActions = {
      open: true, visit: false, settings: true, downloadLocalCopy: false,
      moveToCloud: false, export: false, delete: false, takeOnline: false, takeOffline: false,
    };
    renderCard(
      cloudRow({
        role: 'editor',
        ownerName: 'Sam Taylor',
        address: undefined,
        actions: editorActions,
        status: { label: 'Suspended', tone: 'error', note: 'Offline. Read only.' },
      }),
    );
    expect(screen.getByText('Shared by Sam Taylor')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /harbour\.sparktype\.site/ })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Fix billing' })).toBeNull();
    await openMenu('Harbour Cafe');
    expect(within(screen.getByRole('menu')).getAllByRole('menuitem').map((item) => item.textContent)).toEqual([
      'Edit site', 'Site settings',
    ]);
    expect(screen.queryByRole('menuitem', { name: 'Unpublish site' })).toBeNull();
    expect(screen.queryByRole('menuitem', { name: 'Go live' })).toBeNull();
    expect(screen.queryByRole('menuitem', { name: 'Download a local copy' })).toBeNull();
    expect(screen.queryByRole('menuitem', { name: 'Delete site' })).toBeNull();
  });

  test('an editor site never shows the address or owner actions even if a row carries them', async () => {
    renderCard(cloudRow({ role: 'editor', ownerName: 'Sam Taylor' }));
    expect(screen.getByText('Shared by Sam Taylor')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /harbour\.sparktype\.site/ })).toBeNull();
    await openMenu('Harbour Cafe');
    expect(within(screen.getByRole('menu')).getAllByRole('menuitem').map((item) => item.textContent)).toEqual([
      'Edit site', 'Site settings',
    ]);
  });

  test('an owner site shows the address and owner actions', async () => {
    renderCard(cloudRow({ role: 'owner' }));
    expect(screen.getByRole('link', { name: /harbour\.sparktype\.site/ })).toBeInTheDocument();
    expect(screen.queryByText(/Shared by/)).toBeNull();
    await openMenu('Harbour Cafe');
    expect(screen.getByRole('menuitem', { name: 'Unpublish site' })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: 'Download a local copy' })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: 'Delete site' })).toBeInTheDocument();
  });

  test('a long name is clamped and kept whole in its title', () => {
    const name = 'The Hartley Community Newsletter and Archive of Local History';
    renderCard(localRow({ name }));
    expect(screen.getByRole('button', { name })).toHaveAttribute('title', name);
  });

  test('the name is a level 3 heading', () => {
    renderCard(localRow());
    expect(screen.getByRole('heading', { level: 3, name: 'Garden log' })).toBeInTheDocument();
  });

  test('a status note and the updated time both show', () => {
    renderCard(cloudRow({ status: { label: 'Going live', tone: 'progress', note: 'This can take a minute' }, updatedText: 'Published 2 hours ago' }));
    expect(screen.getByText('This can take a minute')).toBeInTheDocument();
    expect(screen.getByText('Published 2 hours ago')).toBeInTheDocument();
  });

  test('shows the card focus ring for the keyboard only', () => {
    renderCard(localRow());
    const card = screen.getByRole('heading', { level: 3 }).closest('div.relative') as HTMLElement;
    expect(card.className).toContain('has-[:focus-visible]:ring-2');
    expect(card.className).not.toContain('focus-within:ring-2');
  });

  test('small controls are at least 24px tall and the menu is 44px on touch', () => {
    renderCard(cloudRow({ status: { label: 'Suspended', tone: 'error', note: 'Offline. Read only.' } }));
    expect(screen.getByRole('button', { name: 'Fix billing' }).className).toContain('min-h-6');
    expect(screen.getByRole('link', { name: /harbour\.sparktype\.site/ }).className).toContain('min-h-6');
    expect(screen.getByRole('button', { name: 'Actions for Harbour Cafe' }).className).toContain('pointer-coarse:size-11');
  });
});
