/**
 * The app-wide "verify your email" dialog.
 *
 * Some actions finish on another route (a page publish navigates to the list) but still need
 * to ask the person to verify. The dialog therefore lives above the router rather than inside
 * the flow that opened it, so navigating does not close it.
 */
import { create } from 'zustand';

interface VerifyEmailDialogState {
  open: boolean;
  email: string | undefined;
  /** Open the dialog, prefilling the address when the caller already knows it. */
  requestVerifyEmail(email?: string): void;
  setOpen(open: boolean): void;
}

export const useVerifyEmailDialogStore = create<VerifyEmailDialogState>()((set) => ({
  open: false,
  email: undefined,

  requestVerifyEmail(email) {
    set({ open: true, email });
  },

  setOpen(open) {
    set(open ? { open: true } : { open: false, email: undefined });
  },
}));
