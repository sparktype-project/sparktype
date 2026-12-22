/**
 * What went wrong while taking a site online, as the step 2 error the person sees.
 *
 * Only the service's own codes are meaningful here: `not_ready` is a short wait, `suspended` is
 * billing, and everything else (offline, server, an unknown failure) asks for another try.
 */
import { ServiceError } from '@/core/services/sync/serviceClient';
import { OWNER_UNAVAILABLE, SITE_NOT_READY, SITE_ONLINE_FAILED, SITE_SUSPENDED } from './messages';

export interface SiteOnlineError {
  message: string;
  /** Show the billing action beside the message. */
  fixBilling: boolean;
}

export function mapSiteOnlineError(error: unknown): SiteOnlineError {
  if (error instanceof ServiceError) {
    if (error.code === 'not_ready') return { message: SITE_NOT_READY, fixBilling: false };
    if (error.code === 'suspended') return { message: SITE_SUSPENDED, fixBilling: true };
    if (error.code === 'owner_unavailable') return { message: OWNER_UNAVAILABLE, fixBilling: false };
  }

  return { message: SITE_ONLINE_FAILED, fixBilling: false };
}
