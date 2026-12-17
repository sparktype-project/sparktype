import { renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SiteRow } from '../siteRows';
import { deriveSiteOnlineState, GOING_ONLINE_WINDOW_MS, useSiteOnlineState } from '../useSiteOnlineState';

const h = vi.hoisted(() => ({ rows: [] as unknown[] }));

vi.mock('../useSiteRows', () => ({
  useSiteRows: () => ({
    rows: h.rows,
    counts: { total: h.rows.length, cloud: 0, local: 0 },
    accountStatus: 'signed-in',
    remoteStatus: 'ready',
    billing: null,
  }),
}));

const NOW = Date.parse('2026-12-11T20:00:00.000Z');

const cloudRow = (over: Partial<SiteRow> = {}): SiteRow => ({
  key: 'cloud:remote-1',
  kind: 'cloud',
  localSiteId: 'l1',
  remoteSiteId: 'remote-1',
  name: 'Harbour Cafe',
  status: { label: 'Unpublished', tone: 'offline' },
  online: false,
  siteUrl: 'https://harbour-cafe.sparktype.site',
  updatedText: '',
  actions: {
    open: true,
    visit: true,
    settings: true,
    downloadLocalCopy: true,
    moveToCloud: false,
    export: false,
    delete: false,
    takeOnline: true,
    takeOffline: false,
  },
  ...over,
});

describe('deriveSiteOnlineState', () => {
  it('treats a site with no remote as local and never online', () => {
    expect(deriveSiteOnlineState(undefined, false, NOW)).toEqual({
      kind: 'local',
      online: false,
      suspended: false,
      siteUrl: null,
      goingOnline: false,
    });
  });

  it('reads a cloud site as offline until the service says online', () => {
    const state = deriveSiteOnlineState({ online: false, onlineAt: null, url: 'https://a.sparktype.site' }, false, NOW);
    expect(state).toMatchObject({ kind: 'cloud', online: false, goingOnline: false, siteUrl: 'https://a.sparktype.site' });
  });

  it('marks a site that went online less than 90 seconds ago as going online', () => {
    const onlineAt = new Date(NOW - 30_000).toISOString();
    expect(deriveSiteOnlineState({ online: true, onlineAt }, false, NOW)).toMatchObject({ online: true, goingOnline: true });

    const older = new Date(NOW - GOING_ONLINE_WINDOW_MS - 1).toISOString();
    expect(deriveSiteOnlineState({ online: true, onlineAt: older }, false, NOW)).toMatchObject({ online: true, goingOnline: false });
  });

  it('a suspended site is never online', () => {
    expect(deriveSiteOnlineState({ online: true, onlineAt: null }, true, NOW)).toMatchObject({ online: false, suspended: true });
  });
});

describe('useSiteOnlineState', () => {
  beforeEach(() => {
    h.rows = [];
  });

  it('returns unknown when the site has no row yet', () => {
    const { result } = renderHook(() => useSiteOnlineState('l1'));
    expect(result.current).toEqual({
      kind: 'unknown',
      online: false,
      suspended: false,
      siteUrl: null,
      goingOnline: false,
    });
  });

  it('returns local for a row that is not a cloud site', () => {
    h.rows = [
      {
        key: 'local:l1',
        kind: 'local',
        localSiteId: 'l1',
        name: 'Garden log',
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
    ];
    const { result } = renderHook(() => useSiteOnlineState('l1'));
    expect(result.current).toMatchObject({ kind: 'local', online: false });
  });

  it('reads the row status for an offline cloud site', () => {
    h.rows = [cloudRow()];
    const { result } = renderHook(() => useSiteOnlineState('l1'));
    expect(result.current).toEqual({
      kind: 'cloud',
      online: false,
      suspended: false,
      siteUrl: 'https://harbour-cafe.sparktype.site',
      goingOnline: false,
    });
  });

  it('reads an online row and its going-online window', () => {
    h.rows = [
      cloudRow({
        online: true,
        status: { label: 'Going live', tone: 'progress', note: 'This can take a minute' },
      }),
    ];
    const { result } = renderHook(() => useSiteOnlineState('l1'));
    expect(result.current).toMatchObject({ kind: 'cloud', online: true, goingOnline: true });
  });

  it('a suspended row is never online', () => {
    h.rows = [
      cloudRow({
        online: true,
        status: { label: 'Suspended', tone: 'error', note: 'Offline. Read only.' },
      }),
    ];
    const { result } = renderHook(() => useSiteOnlineState('l1'));
    expect(result.current).toMatchObject({ kind: 'cloud', online: false, suspended: true });
  });

  it('leaves a cloud row without a remote record offline', () => {
    h.rows = [
      cloudRow({ remoteSiteId: undefined, online: undefined, siteUrl: undefined, status: undefined }),
    ];
    const { result } = renderHook(() => useSiteOnlineState('l1'));
    expect(result.current).toMatchObject({ kind: 'cloud', online: false, siteUrl: null });
  });
});
