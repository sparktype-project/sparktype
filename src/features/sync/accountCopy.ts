/**
 * The copy that names the restore window, in one place.
 *
 * The service default is 14 days (`RESTORE_WINDOW_DAYS` on the service), but the real date comes
 * back in the delete answer, so no screen has to guess once the deletion is requested.
 */
export const RESTORE_WINDOW_DAYS = 14;

/** What the deletion dialog says will happen, before anything is sent. */
export function deletionNotice(): string {
  return `Sites go offline and billing stops now. You can restore the account for ${RESTORE_WINDOW_DAYS} days, then everything is erased.`;
}

/** The danger section on the account page, in the person's own terms. */
export function deleteSectionCopy(): string {
  return `Delete your account and everything in it. Sites go offline and billing stops now, and you have ${RESTORE_WINDOW_DAYS} days to change your mind.`;
}

/** Said when the account is deleted but a cloud site could not be removed from this device. */
export const DELETE_PURGE_WARNING =
  "Your account is scheduled for deletion, but some cloud sites couldn't be removed from this device.";
