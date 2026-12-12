/**
 * Renders the app-wide verify-email dialog. It sits above the router (see `App`), so a flow
 * can ask for verification and finish its navigation without taking the dialog with it.
 */
import { SignInDialog } from './SignInDialog';
import { useVerifyEmailDialogStore } from './verifyEmailDialogStore';

export function VerifyEmailDialogHost() {
  const open = useVerifyEmailDialogStore((state) => state.open);
  const email = useVerifyEmailDialogStore((state) => state.email);
  const setOpen = useVerifyEmailDialogStore((state) => state.setOpen);

  return (
    <SignInDialog
      open={open}
      onOpenChange={setOpen}
      mode="verify-email"
      initialEmail={email}
    />
  );
}
