/**
 * The account page: display name, email verification, password, marketing, the data export, and
 * deleting the account.
 *
 * It sits outside the site shell and behind `AuthGuard`. The page asks `GET /v1/account` for the
 * details the account menu does not need, and every section saves on its own so a failure in one
 * never hides the others. A write that the service refuses for an old session offers an emailed
 * sign-in link instead of a dead end, and a deletion leaves the page saying what comes next.
 */
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/core/components/ui/button';
import { Input } from '@/core/components/ui/input';
import { Label } from '@/core/components/ui/label';
import {
  AuthError,
  REAUTH_REQUIRED_MESSAGE,
  WEAK_PASSWORD_MESSAGE,
  getAuthClient,
} from '@/core/services/sync/authClient';
import { useAccountStore } from '@/core/services/sync/accountStore';
import { FORGOT_PASSWORD_PARAM, hasForgotPasswordMarker } from '@/features/sync/signInReturn';
import { SignInDialog } from '@/features/sync/SignInDialog';
import { ReauthPrompt } from '@/features/sync/ReauthPrompt';
import { ExportSection } from '@/features/sync/ExportSection';
import {
  DeleteAccountDialog,
  type DeleteAccountResult,
} from '@/features/sync/DeleteAccountDialog';
import { DELETE_PURGE_WARNING, deleteSectionCopy } from '@/features/sync/accountCopy';
import { formatAccountDate } from '@/features/sync/accountDates';
import { MarketingToggle } from '@/features/sync/MarketingToggle';
import { VERIFICATION_COOLDOWN_SECONDS } from '@/features/sync/authTiming';
import { useCooldown } from '@/features/sync/useCooldown';
import { useAccount } from '@/features/account/useAccount';
import { removeUrlMarkers } from '@/features/sites/useSignInResume';

const PASSWORD_HINT = "At least 10 characters. You'll be signed out on your other devices.";
const LOAD_ERROR = "We couldn't load your account. Check your connection and try again.";
const PASSWORD_SAVE_ERROR = "We couldn't save your password. Check your connection and try again.";
const NAME_SAVE_ERROR = "We couldn't save your name. Check your connection and try again.";
const DEVICES_ERROR = "We couldn't sign out your other devices. Check your connection and try again.";
const LINK_ERROR = "We couldn't send the link. Check your connection and try again.";

function initialsFor(email: string | null): string {
  if (!email) return '?';
  return email.slice(0, 2).toUpperCase();
}

function messageFor(error: unknown, fallback: string): string {
  if (error instanceof AuthError && error.message.trim()) return error.message;
  if (error instanceof Error && error.message.trim()) return error.message;
  return fallback;
}

export default function AccountPage() {
  const { account, status, error, reload, setAccount } = useAccount();
  const headingRef = useRef<HTMLHeadingElement>(null);
  const [isSignInOpen, setIsSignInOpen] = useState(false);

  const [name, setName] = useState('');
  const [nameSaving, setNameSaving] = useState(false);
  const [nameError, setNameError] = useState<string | null>(null);

  const [verificationStatus, setVerificationStatus] = useState<string | null>(null);
  const [verificationError, setVerificationError] = useState<string | null>(null);
  const [verifying, setVerifying] = useState(false);

  const [passwordForm, setPasswordForm] = useState<'idle' | 'open'>('idle');
  /** `change` needs the current password; `set` sets or replaces it with a recent session. */
  const [passwordMode, setPasswordMode] = useState<'change' | 'set'>('change');
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [passwordBusy, setPasswordBusy] = useState(false);
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [reauthRequired, setReauthRequired] = useState(false);
  /** Whether the reauth notice came from the forgot-password path. */
  const [reauthFromForgot, setReauthFromForgot] = useState(false);
  const { remaining: verificationRemaining, start: startVerificationCooldown } = useCooldown(
    VERIFICATION_COOLDOWN_SECONDS,
  );

  const [deleteOpen, setDeleteOpen] = useState(false);
  /** What the service answered when it accepted the deletion; null until then. */
  const [deletion, setDeletion] = useState<DeleteAccountResult | null>(null);
  /** Cloud sites this device could not remove after the deletion. */
  const [deletePurgeFailed, setDeletePurgeFailed] = useState<string[]>([]);

  const [devicesBusy, setDevicesBusy] = useState(false);
  const [devicesError, setDevicesError] = useState<string | null>(null);
  const forgotHandledRef = useRef(false);

  const accountName = account?.name;
  useEffect(() => {
    if (accountName !== undefined) setName(accountName);
  }, [accountName]);

  useEffect(() => {
    if (status !== 'loading') headingRef.current?.focus();
  }, [status]);

  const saveName = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!account || nameSaving) return;

    const trimmed = name.trim();
    if (trimmed === account.name) return;

    setNameSaving(true);
    setNameError(null);

    try {
      await getAuthClient().updateName(trimmed);
      setAccount({ ...account, name: trimmed });
      toast.success('Name saved');
    } catch (failure) {
      setNameError(messageFor(failure, NAME_SAVE_ERROR));
    } finally {
      setNameSaving(false);
    }
  };

  const resendVerification = async () => {
    if (!account || verifying || verificationRemaining > 0) return;

    setVerifying(true);
    setVerificationError(null);
    setVerificationStatus(null);

    try {
      await getAuthClient().resendVerification({
        email: account.email,
        // Return to the app root so a used or expired link lands in the verification-expired
        // dialog the home page already handles.
        callbackURL: window.location.origin,
      });
      setVerificationStatus('Verification email sent');
      startVerificationCooldown();
    } catch (failure) {
      setVerificationError(messageFor(failure, LINK_ERROR));
    } finally {
      setVerifying(false);
    }
  };

  const closePasswordForm = () => {
    setPasswordForm('idle');
    setCurrentPassword('');
    setNewPassword('');
    setPasswordError(null);
  };

  const showPasswordForm = (mode: 'change' | 'set') => {
    setPasswordMode(mode);
    setPasswordForm('open');
    setCurrentPassword('');
    setNewPassword('');
    setPasswordError(null);
    setReauthRequired(false);
    setReauthFromForgot(false);
  };

  const openPasswordForm = () => {
    showPasswordForm(account?.hasPassword ? 'change' : 'set');
  };

  const openForgotPassword = () => {
    if (!account) return;
    if (account.hasPassword && account.recentSignIn === false) {
      setReauthRequired(true);
      setReauthFromForgot(true);
      setPasswordForm('idle');
      return;
    }
    showPasswordForm('set');
  };

  // A forgot-password link returns to `/#/account?forgot=1`: reveal the new-password-only
  // form once (or the reauth notice when the session is no longer recent), then drop the
  // marker so a reload keeps the default.
  useEffect(() => {
    if (!account || forgotHandledRef.current) return;
    if (!hasForgotPasswordMarker(window.location)) return;

    forgotHandledRef.current = true;
    removeUrlMarkers([FORGOT_PASSWORD_PARAM]);

    if (account.hasPassword && account.recentSignIn === false) {
      setReauthRequired(true);
      setReauthFromForgot(true);
      setPasswordForm('idle');
      return;
    }
    setPasswordMode('set');
    setPasswordForm('open');
    setCurrentPassword('');
    setNewPassword('');
    setPasswordError(null);
    setReauthRequired(false);
    setReauthFromForgot(false);
  }, [account]);

  const savePassword = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!account || passwordBusy) return;

    if (newPassword.length < 10) {
      setPasswordError(WEAK_PASSWORD_MESSAGE);
      return;
    }

    setPasswordBusy(true);
    setPasswordError(null);

    try {
      if (passwordMode === 'change' && account.hasPassword) {
        await getAuthClient().changePassword({ currentPassword, newPassword });
      } else {
        // The service sets or replaces the password when the session is recent.
        await getAuthClient().addPassword({ newPassword });
      }

      setAccount({ ...account, hasPassword: true });
      toast.success(account.hasPassword ? 'Password changed' : 'Password added');
      closePasswordForm();
    } catch (failure) {
      // A refusal that may reveal server-side state (an old session, an unreachable service or
      // an unrecognised answer) deserves a fresh account read. A validation or captcha error
      // explains itself and must not flip the page back into loading or move focus.
      const refreshAccount =
        !(failure instanceof AuthError) ||
        failure.kind === 'reauth_required' ||
        failure.kind === 'server' ||
        failure.kind === 'offline' ||
        failure.kind === 'invalid';
      if (refreshAccount) void reload({ silent: true });

      if (failure instanceof AuthError && failure.kind === 'reauth_required') {
        setReauthRequired(true);
        setReauthFromForgot(false);
        closePasswordForm();
        return;
      }
      setPasswordError(messageFor(failure, PASSWORD_SAVE_ERROR));
      if (failure instanceof AuthError && failure.kind === 'password_breached') {
        // The message is the service's verbatim breach notice.
        setPasswordError(failure.message);
      }
    } finally {
      setPasswordBusy(false);
    }
  };

  const signOutOtherDevices = async () => {
    if (devicesBusy) return;

    setDevicesBusy(true);
    setDevicesError(null);

    try {
      await getAuthClient().revokeOtherSessions();
      toast.success('Signed out of your other devices');
    } catch (failure) {
      setDevicesError(messageFor(failure, DEVICES_ERROR));
    } finally {
      setDevicesBusy(false);
    }
  };

  const header = (
    <header className="sticky top-0 z-50 w-full bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/60">
      <div className="flex h-[45px] items-center justify-between px-4">
        <Link
          to="/"
          className="flex min-h-6 items-center gap-1.5 text-sm font-semibold text-foreground"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          Sites
        </Link>
        <span
          className="flex h-7 w-7 items-center justify-center rounded-full bg-foreground text-[10px] font-semibold text-background"
          aria-hidden="true"
        >
          {initialsFor(account?.email ?? null)}
        </span>
      </div>
    </header>
  );

  const finishDeletion = async (result: DeleteAccountResult) => {
    const outcome = await useAccountStore.getState().forgetDeletedAccount();
    setDeleteOpen(false);
    setDeletion(result);
    setDeletePurgeFailed(outcome.purgeFailed);
    if (outcome.purgeFailed.length > 0) toast.warning(DELETE_PURGE_WARNING);
  };

  if (deletion) {
    return (
      <>
        <title>Account | Sparktype</title>
        {header}
        <main className="mx-auto w-full max-w-[640px] px-4 py-10">
          <h1
            ref={headingRef}
            tabIndex={-1}
            className="font-serif text-4xl text-foreground outline-none"
          >
            Account
          </h1>
          <div className="mt-6 space-y-4">
            <p role="status" className="text-sm text-foreground">
              {deletion.purgeAt
                ? `Your account is scheduled for deletion on ${formatAccountDate(deletion.purgeAt)}`
                : 'Your account is scheduled for deletion'}
            </p>
            <p className="text-sm text-muted-foreground">
              {deletion.status === 'locked'
                ? `Sites are offline and billing has stopped. We sent a restore link to ${account?.email ?? 'your email'}.`
                : 'Sites are offline and billing has stopped. Check your email for the restore link we sent earlier.'}
            </p>
            {deletePurgeFailed.length > 0 ? (
              <p role="alert" className="text-sm text-destructive">
                {DELETE_PURGE_WARNING}
              </p>
            ) : null}
            <Button asChild className="rounded-full">
              <Link to="/">Go to sites</Link>
            </Button>
          </div>
        </main>
      </>
    );
  }

  if (status === 'unauthorized') {
    return (
      <>
        <title>Account | Sparktype</title>
        {header}
        <main className="mx-auto w-full max-w-[640px] px-4 py-10">
          <h1 ref={headingRef} tabIndex={-1} className="font-serif text-4xl text-foreground outline-none">
            Account
          </h1>
          <p className="mt-6 text-sm text-muted-foreground">Sign in to see your account.</p>
          <Button
            type="button"
            className="mt-4 rounded-full"
            onClick={() => setIsSignInOpen(true)}
          >
            Sign in
          </Button>
        </main>
        <SignInDialog
          open={isSignInOpen}
          onOpenChange={setIsSignInOpen}
          onSignedIn={() => void reload()}
        />
      </>
    );
  }

  return (
    <>
      <title>Account | Sparktype</title>
      {header}

      <main className="mx-auto w-full max-w-[640px] px-4 py-10">
        <h1
          ref={headingRef}
          tabIndex={-1}
          className="font-serif text-4xl text-foreground outline-none"
        >
          Account
        </h1>

        {status === 'loading' && !account ? (
          <p role="status" className="mt-8 flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            Loading your account
          </p>
        ) : null}

        {status === 'error' && !account ? (
          <div className="mt-8 space-y-3">
            <p role="alert" className="text-sm text-destructive">
              {error ?? LOAD_ERROR}
            </p>
            <Button type="button" variant="outline" onClick={() => void reload()}>
              Try again
            </Button>
          </div>
        ) : null}

        {account ? (
          <div className="mt-8 space-y-10">
            <section aria-labelledby="account-name-heading" className="space-y-3">
              <h2 id="account-name-heading" className="text-base font-semibold">
                Name
              </h2>
              <form onSubmit={saveName} className="space-y-2">
                <Label htmlFor="account-name" className="sr-only">
                  Name
                </Label>
                <div className="flex flex-wrap items-center gap-2">
                  <Input
                    id="account-name"
                    value={name}
                    placeholder="Add your name"
                    autoComplete="name"
                    className="max-w-sm"
                    aria-invalid={nameError ? true : undefined}
                    aria-describedby={nameError ? 'account-name-error' : undefined}
                    onChange={(event) => {
                      setName(event.target.value);
                      setNameError(null);
                    }}
                  />
                  <Button
                    type="submit"
                    className="rounded-full"
                    disabled={nameSaving || name.trim() === account.name}
                  >
                    Save name
                  </Button>
                </div>
                {nameError && (
                  <p id="account-name-error" role="alert" className="text-sm text-destructive">
                    {nameError}
                  </p>
                )}
              </form>
            </section>

            <section aria-labelledby="account-email-heading" className="space-y-3">
              <h2 id="account-email-heading" className="text-base font-semibold">
                Email
              </h2>
              <div className="flex flex-wrap items-center gap-2">
                <p className="text-sm text-foreground">{account.email}</p>
                {account.emailVerified ? (
                  <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-medium text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300">
                    Verified
                  </span>
                ) : (
                  <span className="rounded-full bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-800 dark:bg-amber-500/10 dark:text-amber-200">
                    Not verified
                  </span>
                )}
              </div>
              {!account.emailVerified && (
                <div className="space-y-2">
                  <Button
                    type="button"
                    variant="outline"
                    className="rounded-full"
                    disabled={verifying || verificationRemaining > 0}
                    onClick={() => void resendVerification()}
                  >
                    {verificationRemaining > 0
                      ? `Resend verification email (${verificationRemaining})`
                      : 'Resend verification email'}
                  </Button>
                  {verificationStatus && (
                    <p role="status" className="text-sm text-muted-foreground">
                      {verificationStatus}
                    </p>
                  )}
                  {verificationError && (
                    <p role="alert" className="text-sm text-destructive">
                      {verificationError}
                    </p>
                  )}
                </div>
              )}
            </section>

            <section aria-labelledby="account-marketing-heading" className="space-y-3">
              <h2 id="account-marketing-heading" className="text-base font-semibold">
                Marketing
              </h2>
              <MarketingToggle
                subscribed={account.marketingSubscribed}
                onChange={(subscribed) => setAccount({ ...account, marketingSubscribed: subscribed })}
              />
            </section>

            <section aria-labelledby="account-password-heading" className="space-y-3">
              <h2 id="account-password-heading" className="text-base font-semibold">
                Password
              </h2>

              {reauthRequired ? (
                <ReauthPrompt
                  message={REAUTH_REQUIRED_MESSAGE}
                  email={account.email}
                  forgot={reauthFromForgot}
                />
              ) : passwordForm === 'idle' ? (
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center gap-3">
                    <Button
                      type="button"
                      variant="outline"
                      className="rounded-full"
                      onClick={openPasswordForm}
                    >
                      {account.hasPassword ? 'Change password' : 'Add a password'}
                    </Button>
                    {account.hasPassword && (
                      <button
                        type="button"
                        className="min-h-6 text-sm font-medium underline underline-offset-4 hover:text-foreground"
                        onClick={openForgotPassword}
                      >
                        Forgot your current password?
                      </button>
                    )}
                  </div>
                  {passwordError && (
                    <p role="alert" className="text-sm text-destructive">
                      {passwordError}
                    </p>
                  )}
                </div>
              ) : (
                <form onSubmit={savePassword} className="space-y-3">
                  {passwordMode === 'change' && account.hasPassword && (
                    <div className="space-y-2">
                      <Label htmlFor="account-current-password">Current password</Label>
                      <Input
                        id="account-current-password"
                        type="password"
                        autoComplete="current-password"
                        value={currentPassword}
                        onChange={(event) => {
                          setCurrentPassword(event.target.value);
                          setPasswordError(null);
                        }}
                      />
                    </div>
                  )}

                  <div className="space-y-2">
                    <Label htmlFor="account-new-password">New password</Label>
                    <Input
                      id="account-new-password"
                      type="password"
                      autoComplete="new-password"
                      value={newPassword}
                      aria-invalid={passwordError ? true : undefined}
                      aria-describedby={
                        passwordError ? 'account-password-error' : 'account-password-hint'
                      }
                      onChange={(event) => {
                        setNewPassword(event.target.value);
                        setPasswordError(null);
                      }}
                    />
                    {passwordError ? (
                      <p id="account-password-error" role="alert" className="text-sm text-destructive">
                        {passwordError}
                      </p>
                    ) : (
                      <p id="account-password-hint" className="text-sm text-muted-foreground">
                        {PASSWORD_HINT}
                      </p>
                    )}
                  </div>

                  <div className="flex flex-wrap gap-2">
                    <Button type="submit" className="rounded-full" disabled={passwordBusy}>
                      {account.hasPassword ? 'Save password' : 'Add password'}
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      className="rounded-full"
                      disabled={passwordBusy}
                      onClick={closePasswordForm}
                    >
                      Cancel
                    </Button>
                  </div>
                </form>
              )}
            </section>

            <section aria-labelledby="account-devices-heading" className="space-y-3">
              <h2 id="account-devices-heading" className="text-base font-semibold">
                Devices
              </h2>
              <p className="text-sm text-muted-foreground">You&apos;re signed in on this device</p>
              <Button
                type="button"
                variant="outline"
                className="rounded-full"
                disabled={devicesBusy}
                onClick={() => void signOutOtherDevices()}
              >
                Sign out other devices
              </Button>
              {devicesError && (
                <p role="alert" className="text-sm text-destructive">
                  {devicesError}
                </p>
              )}
            </section>

            <ExportSection email={account.email} />

            <section aria-labelledby="account-delete-heading" className="space-y-3">
              <h2 id="account-delete-heading" className="text-base font-semibold">
                Delete account
              </h2>
              <p className="text-sm text-muted-foreground">{deleteSectionCopy()}</p>
              <Button
                type="button"
                variant="destructive"
                className="rounded-full"
                onClick={() => setDeleteOpen(true)}
              >
                Delete account
              </Button>
            </section>
          </div>
        ) : null}
      </main>

      {account ? (
        <DeleteAccountDialog
          open={deleteOpen}
          onOpenChange={setDeleteOpen}
          email={account.email}
          onDeleted={(result) => {
            // The service revoked every session, so a sign-out request would be refused. Clear
            // what a confirmed sign-out clears: the account and its cloud sites on this device.
            void finishDeletion(result);
          }}
        />
      ) : null}
    </>
  );
}
