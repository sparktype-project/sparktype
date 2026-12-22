import { describe, expect, it } from 'vitest';
import { ServiceError } from '@/core/services/sync/serviceClient';
import { mapSiteOnlineError } from '../siteOnlineError';
import {
  OWNER_UNAVAILABLE,
  SITE_NOT_READY,
  SITE_ONLINE_FAILED,
  SITE_SUSPENDED,
} from '../messages';

describe('mapSiteOnlineError', () => {
  it('asks for a minute when the site is not ready', () => {
    expect(mapSiteOnlineError(new ServiceError('not_ready'))).toEqual({
      message: SITE_NOT_READY,
      fixBilling: false,
    });
  });

  it('points a suspended site at billing', () => {
    expect(mapSiteOnlineError(new ServiceError('suspended'))).toEqual({
      message: SITE_SUSPENDED,
      fixBilling: true,
    });
  });

  it('says the owner is unavailable and offers no billing action', () => {
    expect(mapSiteOnlineError(new ServiceError('owner_unavailable', 403))).toEqual({
      message: OWNER_UNAVAILABLE,
      fixBilling: false,
    });
    expect(OWNER_UNAVAILABLE).toBe("Changes can't be published right now. Contact the site owner");
  });

  it('asks for another try when the service is offline or failing', () => {
    expect(mapSiteOnlineError(new ServiceError('offline')).message).toBe(SITE_ONLINE_FAILED);
    expect(mapSiteOnlineError(new ServiceError('server')).message).toBe(SITE_ONLINE_FAILED);
  });

  it('maps an unknown failure to the same retry message', () => {
    expect(mapSiteOnlineError(new Error('boom'))).toEqual({
      message: SITE_ONLINE_FAILED,
      fixBilling: false,
    });
  });
});
