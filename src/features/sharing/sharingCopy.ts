/**
 * Plain messages for the sharing screens: the service's own words when it has them, and short
 * fallbacks for a dropped connection or an unexpected refusal.
 */
import { ServiceError } from '@/core/services/sync/serviceClient';

export const PEOPLE_LOAD_ERROR =
  "We couldn't load the people on this site. Check your connection and try again.";
export const PEOPLE_ACTION_ERROR = "That didn't work. Check your connection and try again.";
export const INVITES_LOAD_ERROR =
  "Couldn't load your invitations. Check your connection and try again.";
export const INVITE_ACCEPT_ERROR = "Couldn't accept the invitation. Try again.";
export const INVITE_DECLINE_ERROR = "Couldn't decline the invitation. Try again.";
export const LEAVE_ERROR = "Couldn't leave the site. Check your connection and try again.";

/** The service's fixed message for a refusal, or the caller's fallback. */
export function serviceErrorMessage(error: unknown, fallback: string): string {
  if (error instanceof ServiceError && error.message.trim()) return error.message;
  if (error instanceof Error && error.message.trim()) return error.message;
  return fallback;
}

/** What a failed invitation acceptance means on the pending-invitations list. */
export function invitationListError(error: unknown): string {
  if (error instanceof ServiceError) {
    if (error.code === 'invite_expired') return 'This invitation has expired.';
    if (error.code === 'not_found') return 'This invitation is no longer available.';
  }
  return serviceErrorMessage(error, INVITE_ACCEPT_ERROR);
}
