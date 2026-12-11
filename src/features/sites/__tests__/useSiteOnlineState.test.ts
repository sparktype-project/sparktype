import { describe, expect, it } from 'vitest';
import { deriveSiteOnlineState, GOING_ONLINE_WINDOW_MS } from '../useSiteOnlineState';

const NOW = Date.parse('2026-12-11T20:00:00.000Z');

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
