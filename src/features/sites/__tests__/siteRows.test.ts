import {
  buildSiteRows,
  canSeeBillingBanner,
  countCloudSites,
  filterRows,
  relativeTime,
  type AccountSummary,
  type LocalSiteSummary,
  type RemoteSite,
  type SiteRow,
  type SiteSyncState,
} from '../siteRows';

const NOW = new Date('2026-12-11T12:00:00.000Z');
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

const localSite = (over: Partial<LocalSiteSummary> = {}): LocalSiteSummary => ({
  id: 'l1',
  name: 'Harbour Cafe',
  ...over,
});

const remoteSite = (over: Partial<RemoteSite> = {}): RemoteSite => ({
  id: 'r1',
  name: 'Harbour Cafe',
  slug: 'harbour-cafe',
  currentRevision: 3,
  liveRevision: 3,
  online: true,
  onlineAt: null,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-12-11T10:00:00.000Z',
  url: 'https://harbour-cafe.sparktype.site',
  role: 'owner',
  ...over,
});

const syncEntry = (over: Partial<SiteSyncState> = {}): SiteSyncState => ({
  remoteSiteId: 'r1',
  status: 'synced',
  ...over,
});

const signedIn = (over: Partial<AccountSummary> = {}): AccountSummary => ({
  status: 'signed-in',
  billingBanner: null,
  ...over,
});

function build(over: Partial<Parameters<typeof buildSiteRows>[0]> = {}) {
  return buildSiteRows({
    localSites: [],
    syncStates: {},
    remoteSites: null,
    account: signedIn(),
    now: NOW,
    ...over,
  });
}

/** One merged cloud row built from the standard local site, sync entry and remote site. */
function cloudRow(over: Partial<Parameters<typeof buildSiteRows>[0]> = {}): SiteRow {
  const rows = build({
    localSites: [localSite()],
    syncStates: { l1: syncEntry() },
    remoteSites: [remoteSite()],
    ...over,
  });
  expect(rows).toHaveLength(1);
  return rows[0];
}

describe('relativeTime', () => {
  const cases: Array<[string, string | number | Date, string]> = [
    ['a future time clamps to just now', new Date(NOW.getTime() + 5 * MINUTE), 'just now'],
    ['now is just now', new Date(NOW.getTime()), 'just now'],
    ['59 seconds is just now', NOW.getTime() - 59_000, 'just now'],
    ['exactly a minute is 1 minute ago', NOW.getTime() - MINUTE, '1 minute ago'],
    ['59 minutes is 59 minutes ago', NOW.getTime() - 59 * MINUTE, '59 minutes ago'],
    ['exactly an hour is 1 hour ago', NOW.getTime() - HOUR, '1 hour ago'],
    ['2 hours is 2 hours ago', NOW.getTime() - 2 * HOUR, '2 hours ago'],
    ['23 hours is 23 hours ago', NOW.getTime() - 23 * HOUR, '23 hours ago'],
    ['exactly a day is yesterday', NOW.getTime() - DAY, 'yesterday'],
    ['47 hours is yesterday', NOW.getTime() - 47 * HOUR, 'yesterday'],
    ['two days is 2 days ago', NOW.getTime() - 2 * DAY, '2 days ago'],
    ['six days is 6 days ago', NOW.getTime() - 6 * DAY, '6 days ago'],
    ['exactly seven days is last week', NOW.getTime() - 7 * DAY, 'last week'],
    ['thirteen days is last week', NOW.getTime() - 13 * DAY, 'last week'],
    ['fourteen days is 2 weeks ago', NOW.getTime() - 14 * DAY, '2 weeks ago'],
    ['29 days is 4 weeks ago', NOW.getTime() - 29 * DAY, '4 weeks ago'],
    ['30 days is 1 month ago', NOW.getTime() - 30 * DAY, '1 month ago'],
    ['59 days is 1 month ago', NOW.getTime() - 59 * DAY, '1 month ago'],
    ['60 days is 2 months ago', NOW.getTime() - 60 * DAY, '2 months ago'],
    ['364 days is 12 months ago', NOW.getTime() - 364 * DAY, '12 months ago'],
    ['365 days is over a year ago', NOW.getTime() - 365 * DAY, 'over a year ago'],
    ['a Date object is accepted', new Date(NOW.getTime() - 2 * HOUR), '2 hours ago'],
    ['an ISO string is accepted', '2026-12-11T10:00:00.000Z', '2 hours ago'],
    ['an invalid string is empty', 'not a date', ''],
    ['null is empty', null as unknown as string, ''],
    ['undefined is empty', undefined as unknown as string, ''],
  ];

  test.each(cases)('%s', (_name, then, expected) => {
    expect(relativeTime(then, NOW)).toBe(expected);
  });
});

describe('row kinds', () => {
  test('a local site is a local row with local-only actions', () => {
    const rows = build({ localSites: [localSite()] });
    expect(rows).toEqual([
      {
        key: 'local:l1',
        kind: 'local',
        localSiteId: 'l1',
        name: 'Harbour Cafe',
        subline: 'On this device',
        updatedText: '',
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
      },
    ]);
  });

  test.each([
    [0, '0 pages'],
    [1, '1 page'],
    [12, '12 pages'],
  ])('a local site with %i pages says %s', (pageCount, expected) => {
    expect(build({ localSites: [localSite({ pageCount })] })[0].subline).toBe(expected);
  });

  test('a page count wins over the size in the subline', () => {
    expect(build({ localSites: [localSite({ pageCount: 3, sizeBytes: 2048 })] })[0].subline).toBe('3 pages');
  });

  test('a local site with a known size shows it in the subline', () => {
    const rows = build({ localSites: [localSite({ sizeBytes: Math.round(4.2 * 1024 * 1024) })] });
    expect(rows[0].subline).toBe('On this device · 4.2 MB');
  });

  test('a local site with a size above zero but under a kilobyte shows bytes', () => {
    expect(build({ localSites: [localSite({ sizeBytes: 512 })] })[0].subline).toBe('On this device · 512 B');
  });

  test('a local site with no known size omits it', () => {
    expect(build({ localSites: [localSite()] })[0].subline).toBe('On this device');
  });

  test('a local site with a sync entry and its remote site is one merged cloud row', () => {
    const row = cloudRow();
    expect(row).toMatchObject({
      key: 'cloud:r1',
      kind: 'cloud',
      localSiteId: 'l1',
      remoteSiteId: 'r1',
      name: 'Harbour Cafe',
      role: 'owner',
      address: { label: 'harbour-cafe.sparktype.site', href: 'https://harbour-cafe.sparktype.site' },
      status: { label: 'Live', tone: 'live' },
      online: true,
      siteUrl: 'https://harbour-cafe.sparktype.site',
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
    });
    expect(row.subline).toBeUndefined();
    expect(row.sync).toBeUndefined();
  });

  test('a remote site with no local copy is one cloud-remote-only row', () => {
    const rows = build({ remoteSites: [remoteSite()] });
    expect(rows).toEqual([
      {
        key: 'cloud:r1',
        kind: 'cloud-remote-only',
        remoteSiteId: 'r1',
        name: 'Harbour Cafe',
        role: 'owner',
        address: { label: 'harbour-cafe.sparktype.site', href: 'https://harbour-cafe.sparktype.site' },
        subline: 'Not on this device yet',
        status: { label: 'Live', tone: 'live' },
        online: true,
        siteUrl: 'https://harbour-cafe.sparktype.site',
        updatedText: 'Published 2 hours ago',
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
      },
    ]);
  });

  test('a local site with a sync entry but no loaded remote list is still one cloud row', () => {
    const rows = build({
      localSites: [localSite()],
      syncStates: { l1: syncEntry() },
      remoteSites: null,
    });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      key: 'cloud:r1',
      kind: 'cloud',
      localSiteId: 'l1',
      remoteSiteId: 'r1',
      name: 'Harbour Cafe',
      actions: {
        open: true,
        visit: false,
        settings: true,
        downloadLocalCopy: true,
        moveToCloud: false,
        export: false,
        delete: true,
      },
    });
    expect(rows[0].address).toBeUndefined();
    expect(rows[0].status).toBeUndefined();
  });

  test('a local site with a sync entry whose remote site is missing from a loaded list stays a cloud row', () => {
    const rows = build({
      localSites: [localSite()],
      syncStates: { l1: syncEntry({ remoteSiteId: 'r-missing' }) },
      remoteSites: [remoteSite()],
    });
    // The unrelated remote site still gets its own row.
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({ key: 'cloud:r1', kind: 'cloud-remote-only' });
    expect(rows[1]).toMatchObject({ key: 'cloud:r-missing', kind: 'cloud', localSiteId: 'l1' });
    expect(rows[1].address).toBeUndefined();
    expect(rows[1].status).toBeUndefined();
  });

  test('a sync entry for a local site that is not in the list creates no row', () => {
    const rows = build({ syncStates: { ghost: syncEntry() } });
    expect(rows).toEqual([]);
  });

  test('local sites with no name keep the name unchanged (truncation is a UI concern)', () => {
    const long = 'A very long site name that would be truncated in the row because it does not fit';
    const rows = build({ localSites: [localSite({ name: long })] });
    expect(rows[0].name).toBe(long);

    const remoteLong = build({ remoteSites: [remoteSite({ name: long })] });
    expect(remoteLong[0].name).toBe(long);

    const mergedLong = cloudRow({ localSites: [localSite({ name: long })] });
    expect(mergedLong.name).toBe(long);
  });
});

describe('roles', () => {
  test('an owner row keeps the address, online switch, local copy and delete', () => {
    const row = cloudRow();
    expect(row.role).toBe('owner');
    expect(row.ownerName).toBeUndefined();
    expect(row.address).toBeDefined();
    expect(row.actions).toMatchObject({
      visit: true,
      downloadLocalCopy: true,
      delete: true,
      takeOffline: true,
    });
  });

  test('an editor row hides the address, online switch, local copy and delete and keeps editing', () => {
    const row = cloudRow({
      remoteSites: [remoteSite({ role: 'editor', ownerName: 'Sam Taylor' })],
    });
    expect(row.role).toBe('editor');
    expect(row.ownerName).toBe('Sam Taylor');
    expect(row.address).toBeUndefined();
    expect(row.siteUrl).toBeUndefined();
    expect(row.actions).toEqual({
      open: true,
      visit: false,
      settings: true,
      downloadLocalCopy: false,
      moveToCloud: false,
      export: false,
      delete: false,
      takeOnline: false,
      takeOffline: false,
    });
  });

  test('a remote-only editor row has no address, visit, delete or local copy action', () => {
    const rows = build({
      remoteSites: [remoteSite({ role: 'editor', ownerName: 'Sam Taylor', online: false })],
    });
    expect(rows[0].role).toBe('editor');
    expect(rows[0].ownerName).toBe('Sam Taylor');
    expect(rows[0].address).toBeUndefined();
    expect(rows[0].actions).toEqual({
      open: true,
      visit: false,
      settings: false,
      downloadLocalCopy: false,
      moveToCloud: false,
      export: false,
      delete: false,
      takeOnline: false,
      takeOffline: false,
    });
  });

  test('an editor role is known from the sync record before the remote list loads', () => {
    const row = cloudRow({
      syncStates: { l1: syncEntry({ role: 'editor' }) },
      remoteSites: null,
    });
    expect(row.role).toBe('editor');
    expect(row.actions).toEqual({
      open: true,
      visit: false,
      settings: true,
      downloadLocalCopy: false,
      moveToCloud: false,
      export: false,
      delete: false,
      takeOnline: false,
      takeOffline: false,
    });
  });

  test('an editor does not see the owner’s billing suspension or a payment sync chip', () => {
    const row = cloudRow({
      remoteSites: [remoteSite({ role: 'editor', ownerName: 'Sam Taylor', online: true, onlineAt: null })],
      account: signedIn({ billingBanner: { kind: 'suspended' } }),
      syncStates: { l1: syncEntry({ status: 'error' }) },
    });
    expect(row.status).toEqual({ label: 'Live', tone: 'live' });
    expect(row.sync).toEqual({ label: 'Not synced', tone: 'error' });
  });

  test('the billing banner is hidden when the account only edits shared sites', () => {
    const editorRows = build({
      remoteSites: [remoteSite({ role: 'editor', ownerName: 'Sam Taylor' })],
    });
    const ownerRows = build({ remoteSites: [remoteSite({ role: 'owner' })] });
    const localRows = build({ localSites: [localSite()] });
    expect(canSeeBillingBanner(editorRows)).toBe(false);
    expect(canSeeBillingBanner(ownerRows)).toBe(true);
    expect(canSeeBillingBanner(localRows)).toBe(true);
    expect(canSeeBillingBanner([...editorRows, ...ownerRows])).toBe(true);
  });
});

describe('cloud status', () => {
  const cases: Array<[string, Partial<Parameters<typeof buildSiteRows>[0]>, SiteRow['status']]> = [
    [
      'suspended wins over online',
      {
        account: signedIn({ billingBanner: { kind: 'suspended' } }),
        syncStates: { l1: syncEntry({ status: 'error' }) },
      },
      { label: 'Suspended', tone: 'error', note: 'Offline. Read only.' },
    ],
    [
      'a site the service reports offline is offline',
      { remoteSites: [remoteSite({ online: false, onlineAt: null })] },
      { label: 'Unpublished', tone: 'offline' },
    ],
    [
      'a site the service reports online is online',
      { remoteSites: [remoteSite({ online: true, onlineAt: null })] },
      { label: 'Live', tone: 'live' },
    ],
    [
      'a site that went online 89 seconds ago is going online',
      {
        remoteSites: [
          remoteSite({
            online: true,
            onlineAt: new Date(NOW.getTime() - 89_000).toISOString(),
          }),
        ],
      },
      { label: 'Going live', tone: 'progress', note: 'This can take a minute' },
    ],
    [
      'a site that went online exactly 90 seconds ago is online',
      {
        remoteSites: [
          remoteSite({
            online: true,
            onlineAt: new Date(NOW.getTime() - 90_000).toISOString(),
          }),
        ],
      },
      { label: 'Live', tone: 'live' },
    ],
    [
      'a site that went online 91 seconds ago is online',
      {
        remoteSites: [
          remoteSite({
            online: true,
            onlineAt: new Date(NOW.getTime() - 91_000).toISOString(),
          }),
        ],
      },
      { label: 'Live', tone: 'live' },
    ],
    [
      'a site online for a long time is online',
      { remoteSites: [remoteSite({ online: true, onlineAt: '2026-12-01T00:00:00.000Z' })] },
      { label: 'Live', tone: 'live' },
    ],
    [
      'an online site with no onlineAt is online',
      { remoteSites: [remoteSite({ online: true, onlineAt: null })] },
      { label: 'Live', tone: 'live' },
    ],
    [
      'a past due banner does not change the status',
      {
        account: signedIn({ billingBanner: { kind: 'past-due' } }),
        remoteSites: [remoteSite({ online: true, onlineAt: null })],
      },
      { label: 'Live', tone: 'live' },
    ],
    [
      'a sync error does not change the online status',
      {
        syncStates: { l1: syncEntry({ status: 'error' }) },
        remoteSites: [remoteSite({ online: false, onlineAt: null })],
      },
      { label: 'Unpublished', tone: 'offline' },
    ],
  ];

  test.each(cases)('%s', (_name, over, expected) => {
    expect(cloudRow(over).status).toEqual(expected);
  });

  test('an offline row offers taking the site online, with no address needed', () => {
    const row = cloudRow({ remoteSites: [remoteSite({ online: false })] });
    expect(row.online).toBe(false);
    expect(row.actions).toMatchObject({ takeOnline: true, takeOffline: false });
  });

  test('an online row offers taking the site offline, and a going-online row does too', () => {
    const online = cloudRow({ remoteSites: [remoteSite({ online: true, onlineAt: null })] });
    expect(online.actions).toMatchObject({ takeOnline: false, takeOffline: true });

    const goingOnline = cloudRow({
      remoteSites: [
        remoteSite({ online: true, onlineAt: new Date(NOW.getTime() - 10_000).toISOString() }),
      ],
    });
    expect(goingOnline.actions).toMatchObject({ takeOnline: false, takeOffline: true });
  });

  test('a suspended row offers neither online nor offline', () => {
    const row = cloudRow({ account: signedIn({ billingBanner: { kind: 'suspended' } }) });
    expect(row.actions).toMatchObject({ takeOnline: false, takeOffline: false });
  });

  test('status is omitted when the remote site is not available, even with a suspended account and a sync error', () => {
    const row = cloudRow({
      remoteSites: null,
      account: signedIn({ billingBanner: { kind: 'suspended' } }),
      syncStates: { l1: syncEntry({ status: 'error' }) },
    });
    expect(row.status).toBeUndefined();
    expect(row.online).toBeUndefined();
    expect(row.siteUrl).toBeUndefined();
    expect(row.actions).toMatchObject({ takeOnline: false, takeOffline: false });
    // The sync chip still reports the suspension, which beats the entry's error.
    expect(row.sync).toEqual({ label: 'Not synced, payment needed', tone: 'warning' });
  });

  test('a remote-only row gets its status from the remote site alone', () => {
    const rows = build({
      remoteSites: [remoteSite({ online: false })],
      account: signedIn({ billingBanner: { kind: 'suspended' } }),
    });
    expect(rows[0].status).toEqual({ label: 'Suspended', tone: 'error', note: 'Offline. Read only.' });
  });
});

describe('sync chip', () => {
  const cases: Array<[string, Partial<Parameters<typeof buildSiteRows>[0]>, SiteRow['sync']]> = [
    [
      'offline',
      { syncStates: { l1: syncEntry({ status: 'offline' }) } },
      { label: "Not synced, you're offline", tone: 'warning' },
    ],
    [
      'offline wins over a signed-out account',
      {
        syncStates: { l1: syncEntry({ status: 'offline' }) },
        account: signedIn({ status: 'signed-out' }),
      },
      { label: "Not synced, you're offline", tone: 'warning' },
    ],
    [
      'the sync entry is signed out',
      { syncStates: { l1: syncEntry({ status: 'signed-out' }) } },
      { label: 'Sign in to sync', tone: 'warning' },
    ],
    [
      'the account is signed out while the entry still reads synced',
      { account: signedIn({ status: 'signed-out' }) },
      { label: 'Sign in to sync', tone: 'warning' },
    ],
    [
      'billing is suspended and there is a local copy',
      { account: signedIn({ billingBanner: { kind: 'suspended' } }) },
      { label: 'Not synced, payment needed', tone: 'warning' },
    ],
    [
      'conflict',
      { syncStates: { l1: syncEntry({ status: 'conflict' }) } },
      { label: 'Needs your attention', tone: 'warning' },
    ],
    [
      'error',
      { syncStates: { l1: syncEntry({ status: 'error' }) } },
      { label: 'Not synced', tone: 'error' },
    ],
  ];

  test.each(cases)('%s', (_name, over, expected) => {
    expect(cloudRow(over).sync).toEqual(expected);
  });

  const quietCases: Array<[string, Partial<Parameters<typeof buildSiteRows>[0]>]> = [
    ['synced', { syncStates: { l1: syncEntry() } }],
    ['syncing', { syncStates: { l1: syncEntry({ status: 'syncing' }) } }],
    ['disconnected', { syncStates: { l1: syncEntry({ status: 'disconnected' }) } }],
    ['a past due banner', { account: signedIn({ billingBanner: { kind: 'past-due' } }) }],
    ['an unknown account', { account: signedIn({ status: 'unknown' }) }],
    ['an unreachable account', { account: signedIn({ status: 'unreachable' }) }],
  ];

  test.each(quietCases)('no chip for %s', (_name, over) => {
    expect(cloudRow(over).sync).toBeUndefined();
  });

  test('a remote-only row has no sync chip even when billing is suspended', () => {
    const rows = build({
      remoteSites: [remoteSite()],
      account: signedIn({ billingBanner: { kind: 'suspended' } }),
    });
    expect(rows[0].sync).toBeUndefined();
  });

  test('suspended billing beats a conflict', () => {
    const row = cloudRow({
      account: signedIn({ billingBanner: { kind: 'suspended' } }),
      syncStates: { l1: syncEntry({ status: 'conflict' }) },
    });
    expect(row.sync).toEqual({ label: 'Not synced, payment needed', tone: 'warning' });
  });
});

describe('updatedText', () => {
  test('a live cloud row is published, not edited', () => {
    expect(cloudRow().updatedText).toBe('Published 2 hours ago');
  });

  test('a publishing cloud row is published just now', () => {
    const row = cloudRow({
      remoteSites: [remoteSite({ updatedAt: new Date(NOW.getTime() - 30_000).toISOString() })],
    });
    expect(row.updatedText).toBe('Published just now');
  });

  test('a not-published cloud row is edited, using the remote update time', () => {
    const row = cloudRow({ remoteSites: [remoteSite({ liveRevision: null })] });
    expect(row.updatedText).toBe('Edited 2 hours ago');
  });

  test('a cloud row that could not publish is edited', () => {
    const row = cloudRow({ syncStates: { l1: syncEntry({ status: 'error' }) } });
    expect(row.updatedText).toBe('Edited 2 hours ago');
  });

  test('a suspended cloud row is edited', () => {
    const row = cloudRow({ account: signedIn({ billingBanner: { kind: 'suspended' } }) });
    expect(row.updatedText).toBe('Edited 2 hours ago');
  });

  test('a cloud row with no remote data falls back to the local edit time', () => {
    const row = cloudRow({
      remoteSites: null,
      localSites: [localSite({ updatedAt: new Date(NOW.getTime() - 3 * DAY) })],
    });
    expect(row.updatedText).toBe('Edited 3 days ago');
  });

  test('a cloud row with no remote data and no local edit time has no updated text', () => {
    const row = cloudRow({ remoteSites: null });
    expect(row.updatedText).toBe('');
  });

  test('a local row is edited when its time is known and empty otherwise', () => {
    const edited = build({ localSites: [localSite({ updatedAt: '2026-12-10T11:00:00.000Z' })] });
    expect(edited[0].updatedText).toBe('Edited yesterday');
    expect(build({ localSites: [localSite()] })[0].updatedText).toBe('');
  });

  test('a remote-only row uses the remote update time', () => {
    const rows = build({ remoteSites: [remoteSite({ liveRevision: null })] });
    expect(rows[0].updatedText).toBe('Edited 2 hours ago');
  });

  test('an unparseable remote time does not leave a dangling verb', () => {
    const rows = build({ remoteSites: [remoteSite({ updatedAt: 'never' })] });
    expect(rows[0].updatedText).toBe('');
  });
});

describe('address', () => {
  test('the label has no protocol and no trailing slash', () => {
    const row = cloudRow({
      remoteSites: [remoteSite({ url: 'https://harbour-cafe.sparktype.site/' })],
    });
    expect(row.address).toEqual({
      label: 'harbour-cafe.sparktype.site',
      href: 'https://harbour-cafe.sparktype.site/',
    });
  });

  test('a bare host is given a protocol in the link but none in the label', () => {
    const row = cloudRow({ remoteSites: [remoteSite({ url: 'harbour-cafe.sparktype.site' })] });
    expect(row.address).toEqual({
      label: 'harbour-cafe.sparktype.site',
      href: 'https://harbour-cafe.sparktype.site',
    });
  });

  test('a missing url falls back to the slug address', () => {
    const row = cloudRow({ remoteSites: [remoteSite({ url: '' })] });
    expect(row.address).toEqual({
      label: 'harbour-cafe.sparktype.site',
      href: 'https://harbour-cafe.sparktype.site',
    });
  });

  test('a custom domain url is used as the address', () => {
    const row = cloudRow({
      remoteSites: [remoteSite({ url: 'https://harbourcafe.com', slug: 'harbour-cafe' })],
    });
    expect(row.address).toEqual({ label: 'harbourcafe.com', href: 'https://harbourcafe.com' });
  });

  test('no address is invented without a url or a slug', () => {
    const row = cloudRow({ remoteSites: [remoteSite({ url: '', slug: '' })] });
    expect(row.address).toBeUndefined();
    expect(row.actions.visit).toBe(false);
  });

  test('local and remote-less cloud rows have no address', () => {
    expect(build({ localSites: [localSite()] })[0].address).toBeUndefined();
    expect(cloudRow({ remoteSites: null }).address).toBeUndefined();
  });

  const unsafeAddresses: Array<[string, string]> = [
    ['a javascript URL', 'javascript:alert(1)'],
    ['a javascript URL with a scheme-like body', 'javascript://evil.test/%0aalert(1)'],
    ['a data URL', 'data:text/html,<script>alert(1)</script>'],
    ['a file URL', 'file:///etc/passwd'],
    ['a protocol-relative URL', '//evil.test/path'],
    ['a relative path', '/path'],
    ['an ftp URL', 'ftp://evil.test/file'],
  ];

  test.each(unsafeAddresses)('%s never becomes a row link', (_name, url) => {
    const row = cloudRow({ remoteSites: [remoteSite({ url })] });

    expect(row.address).toBeUndefined();
    expect(row.actions.visit).toBe(false);
  });

  test('a plain http address is still a link on the row', () => {
    const row = cloudRow({ remoteSites: [remoteSite({ url: 'http://harbour-cafe.sparktype.site' })] });

    expect(row.address).toEqual({
      label: 'harbour-cafe.sparktype.site',
      href: 'http://harbour-cafe.sparktype.site',
    });
  });

  test('a local development address keeps its port in the label', () => {
    const row = cloudRow({ remoteSites: [remoteSite({ url: 'http://localhost:4321' })] });

    expect(row.address).toEqual({ label: 'localhost:4321', href: 'http://localhost:4321' });
  });

  test('a slug that is not a single address label does not become a link', () => {
    const row = cloudRow({
      remoteSites: [remoteSite({ url: '', slug: 'evil.test/phish' })],
    });

    expect(row.address).toBeUndefined();
  });
});

describe('sorting', () => {
  test('most recently updated first, stateless rows last, ties by name', () => {
    const rows = build({
      localSites: [
        localSite({ id: 'old', name: 'Old', updatedAt: new Date(NOW.getTime() - 2 * HOUR) }),
        localSite({ id: 'none-b', name: 'Beta' }),
        localSite({ id: 'none-a', name: 'Alpha' }),
        localSite({ id: 'new', name: 'New', updatedAt: new Date(NOW.getTime() - 10 * MINUTE) }),
      ],
      remoteSites: [
        remoteSite({ id: 'r1', name: 'Harbour Cafe', updatedAt: new Date(NOW.getTime() - HOUR).toISOString() }),
        remoteSite({ id: 'r2', name: 'Remote only', updatedAt: new Date(NOW.getTime() - 30 * MINUTE).toISOString() }),
      ],
    });
    expect(rows.map((row) => row.name)).toEqual(['New', 'Remote only', 'Harbour Cafe', 'Old', 'Alpha', 'Beta']);
  });

  test('rows updated at the same moment sort by name', () => {
    const at = new Date(NOW.getTime() - HOUR);
    const rows = build({
      localSites: [
        localSite({ id: 'l1', name: 'Zebra', updatedAt: at }),
        localSite({ id: 'l2', name: 'Aardvark', updatedAt: at }),
      ],
    });
    expect(rows.map((row) => row.name)).toEqual(['Aardvark', 'Zebra']);
  });

  test('a cloud row with no remote time falls back to its local edit time', () => {
    const rows = build({
      localSites: [
        localSite({ id: 'l1', name: 'Cloud', updatedAt: new Date(NOW.getTime() - MINUTE) }),
        localSite({ id: 'l2', name: 'Local', updatedAt: new Date(NOW.getTime() - HOUR) }),
      ],
      syncStates: { l1: syncEntry() },
      remoteSites: null,
    });
    expect(rows.map((row) => row.name)).toEqual(['Cloud', 'Local']);
  });
});

describe('filters and counts', () => {
  const rows = build({
    localSites: [
      localSite({ id: 'l1' }),
      localSite({ id: 'l2', name: 'Quiet Studio' }),
    ],
    syncStates: { l1: syncEntry() },
    remoteSites: [
      remoteSite({ id: 'r1', name: 'Harbour Cafe' }),
      remoteSite({ id: 'r-lonely', name: 'Away Site', slug: 'away-site', url: 'https://away-site.sparktype.site' }),
    ],
  });

  test('the cloud filter keeps cloud and remote-only rows', () => {
    expect(filterRows(rows, { filter: 'cloud', query: '' }).map((row) => row.kind)).toEqual([
      'cloud-remote-only',
      'cloud',
    ]);
  });

  test('the local filter keeps local rows only, so a synced site is not local', () => {
    const result = filterRows(rows, { filter: 'local', query: '' });
    expect(result.map((row) => row.name)).toEqual(['Quiet Studio']);
  });

  test('the all filter keeps everything in order', () => {
    expect(filterRows(rows, { filter: 'all', query: '' })).toEqual(rows);
  });

  test('the query matches names case-insensitively, trimmed', () => {
    expect(filterRows(rows, { filter: 'all', query: '  HARBOUR  ' }).map((row) => row.name)).toEqual([
      'Harbour Cafe',
    ]);
    expect(filterRows(rows, { filter: 'all', query: 'quiet' }).map((row) => row.name)).toEqual(['Quiet Studio']);
  });

  test('the query matches the address label', () => {
    expect(filterRows(rows, { filter: 'all', query: 'away-site' }).map((row) => row.name)).toEqual([
      'Away Site',
    ]);
  });

  test('a whitespace-only query matches everything and no match is empty', () => {
    expect(filterRows(rows, { filter: 'all', query: '   ' })).toEqual(rows);
    expect(filterRows(rows, { filter: 'all', query: 'nothing here' })).toEqual([]);
  });

  test('the query combines with the filter', () => {
    expect(filterRows(rows, { filter: 'local', query: 'harbour' })).toEqual([]);
    expect(filterRows(rows, { filter: 'cloud', query: 'quiet' })).toEqual([]);
  });

  test('counts cloud sites of both kinds', () => {
    expect(countCloudSites(rows)).toBe(2);
    expect(countCloudSites(build({ localSites: [localSite()] }))).toBe(0);
  });
});

describe('another account’s cloud sites', () => {
  const owned = { localSites: [localSite()], syncStates: { l1: syncEntry({ ownerId: 'user-a' }) } };

  test('are left out for a different signed-in user', () => {
    expect(build({ ...owned, userId: 'user-b' })).toEqual([]);
  });

  test('never show their local copy, even when the remote site is in the account list', () => {
    const rows = build({ ...owned, remoteSites: [remoteSite()], userId: 'user-b' });
    expect(rows.map((row) => row.kind)).toEqual(['cloud-remote-only']);
  });

  test('stay listed for their owner', () => {
    expect(build({ ...owned, userId: 'user-a' })).toHaveLength(1);
  });

  test('stay listed while signed out, so the owner can sign back in', () => {
    expect(build({ ...owned, account: signedIn({ status: 'signed-out' }), userId: null })).toHaveLength(1);
  });

  test('records without an owner and local-only sites are never hidden', () => {
    const rows = build({
      localSites: [localSite(), localSite({ id: 'l2', name: 'Local only' })],
      syncStates: { l1: syncEntry() },
      userId: 'user-b',
    });
    expect(rows).toHaveLength(2);
  });
});

describe('null and unknown inputs', () => {
  test('everything empty gives no rows', () => {
    expect(build()).toEqual([]);
  });

  test('an empty loaded remote list gives no rows', () => {
    expect(build({ remoteSites: [] })).toEqual([]);
  });

  test('an empty sync record leaves local rows local', () => {
    const rows = build({ localSites: [localSite()], syncStates: {} });
    expect(rows[0].kind).toBe('local');
  });

  test('an unknown account leaves quiet rows unchanged', () => {
    const rows = build({
      localSites: [localSite()],
      syncStates: { l1: syncEntry() },
      remoteSites: [remoteSite()],
      account: { status: 'unknown', billingBanner: null },
    });
    expect(rows[0].status).toEqual({ label: 'Live', tone: 'live' });
    expect(rows[0].sync).toBeUndefined();
  });

  test('an empty signed-out account still lists local and in-browser cloud rows', () => {
    const rows = build({
      localSites: [localSite(), localSite({ id: 'l2', name: 'Other' })],
      syncStates: { l1: syncEntry() },
      remoteSites: null,
      account: { status: 'signed-out', billingBanner: null },
    });
    expect(rows.map((row) => row.kind).sort()).toEqual(['cloud', 'local']);
    expect(rows.find((row) => row.kind === 'cloud')?.sync).toEqual({
      label: 'Sign in to sync',
      tone: 'warning',
    });
  });

  test('a sync entry with an empty remote id still produces a cloud row', () => {
    const rows = build({
      localSites: [localSite()],
      syncStates: { l1: syncEntry({ remoteSiteId: '' }) },
    });
    expect(rows).toHaveLength(1);
    expect(rows[0].kind).toBe('cloud');
    expect(rows[0].remoteSiteId).toBeUndefined();
    expect(rows[0].key).toBe('local:l1');
  });
});
