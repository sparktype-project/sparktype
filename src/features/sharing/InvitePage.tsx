/**
 * The landing page for an invitation email, at `/#/invite/<id>`.
 *
 * Public on purpose, like the restore page: the person may arrive signed out. They sign in or
 * create an account (the invitation also admits a new account while sign-up is invite-only),
 * then accept explicitly - the link alone grants nothing and nothing is accepted on arrival.
 * Once accepted, the site list is refreshed so the shared site appears there.
 */
import { useEffect, useState, type ReactNode } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Loader2 } from 'lucide-react';
import { Button } from '@/core/components/ui/button';
import { useAccountStore } from '@/core/services/sync/accountStore';
import { ServiceError } from '@/core/services/sync/serviceClient';
import type { RemoteSite } from '@/core/services/sync/serviceClient';
import { getServiceClient } from '@/features/sync/engineInstance';
import { SignInDialog } from '@/features/sync/SignInDialog';
import { INVITE_ACCEPT_ERROR, serviceErrorMessage } from './sharingCopy';

export const INVITE_CHECK_ERROR =
  "We couldn't check your invitation. Check your connection and try again.";

type AcceptFailure = 'expired' | 'wrong-address' | 'unverified';

export default function InvitePage() {
  const { id = '' } = useParams<{ id: string }>();
  const status = useAccountStore((state) => state.status);
  const email = useAccountStore((state) => state.email);
  const [signInOpen, setSignInOpen] = useState(false);
  const [signInStart, setSignInStart] = useState<'sign-in' | 'create-account'>('sign-in');
  const [accepting, setAccepting] = useState(false);
  const [acceptedSite, setAcceptedSite] = useState<RemoteSite | null>(null);
  const [failure, setFailure] = useState<AcceptFailure | null>(null);
  const [acceptError, setAcceptError] = useState<string | null>(null);

  const returnTo = `${window.location.origin}/#/invite/${encodeURIComponent(id)}`;

  useEffect(() => {
    void useAccountStore.getState().refresh();
  }, [id]);

  useEffect(() => {
    setAcceptedSite(null);
    setFailure(null);
    setAcceptError(null);
  }, [id]);

  const accept = async () => {
    if (!id || accepting) return;
    setAccepting(true);
    setAcceptError(null);
    try {
      const site = await getServiceClient().acceptInvite(id);
      setAcceptedSite(site);
      try {
        await useAccountStore.getState().refreshRemoteSites();
      } catch {
        // Acceptance has succeeded; the site list catches up on the next refresh.
      }
    } catch (error) {
      if (error instanceof ServiceError) {
        if (error.code === 'invite_expired') {
          setFailure('expired');
          return;
        }
        if (error.code === 'not_found') {
          setFailure('wrong-address');
          return;
        }
        if (error.code === 'email_not_verified') {
          setFailure('unverified');
          return;
        }
      }
      setAcceptError(serviceErrorMessage(error, INVITE_ACCEPT_ERROR));
    } finally {
      setAccepting(false);
    }
  };

  const openSignIn = (screen: 'sign-in' | 'create-account') => {
    setSignInStart(screen);
    setSignInOpen(true);
  };

  const handleSignedIn = () => {
    setSignInOpen(false);
    void useAccountStore.getState().refresh();
  };

  let body: ReactNode;

  if (status === 'unknown') {
    body = (
      <>
        <h1 className="font-serif text-3xl text-foreground">You&apos;ve been invited to edit a site</h1>
        <p role="status" className="mt-6 flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          Checking your invitation
        </p>
      </>
    );
  } else if (status === 'unreachable') {
    body = (
      <>
        <h1 className="font-serif text-3xl text-foreground">You&apos;ve been invited to edit a site</h1>
        <div className="mt-6 space-y-3">
          <p role="alert" className="text-sm text-destructive">
            {INVITE_CHECK_ERROR}
          </p>
          <Button
            type="button"
            className="rounded-full"
            onClick={() => void useAccountStore.getState().refresh()}
          >
            Try again
          </Button>
        </div>
      </>
    );
  } else if (status !== 'signed-in') {
    body = (
      <>
        <h1 className="font-serif text-3xl text-foreground">You&apos;ve been invited to edit a site</h1>
        <p className="mt-4 text-sm text-muted-foreground">
          Sign in or create an account with the email address that received the invitation.
        </p>
        <div className="mt-6 flex flex-wrap gap-3">
          <Button type="button" className="rounded-full" onClick={() => openSignIn('sign-in')}>
            Sign in
          </Button>
          <Button
            type="button"
            variant="outline"
            className="rounded-full"
            onClick={() => openSignIn('create-account')}
          >
            Create account
          </Button>
        </div>
      </>
    );
  } else if (acceptedSite) {
    body = (
      <>
        <h1 className="font-serif text-3xl text-foreground">
          You&apos;re now an editor of {acceptedSite.name}
        </h1>
        <p className="mt-4 text-sm text-muted-foreground">
          The site is in your sites list. Open it there to make a copy on this device.
        </p>
        <Button asChild className="mt-6 rounded-full">
          <Link to="/">Go to sites</Link>
        </Button>
      </>
    );
  } else if (failure === 'expired') {
    body = (
      <>
        <h1 className="font-serif text-3xl text-foreground">This invitation has expired</h1>
        <p role="alert" className="mt-4 text-sm text-muted-foreground">
          Ask the site owner to send you a new invitation.
        </p>
        <Button asChild variant="outline" className="mt-6 rounded-full">
          <Link to="/">Go to sites</Link>
        </Button>
      </>
    );
  } else if (failure === 'wrong-address') {
    body = (
      <>
        <h1 className="font-serif text-3xl text-foreground">
          This invitation is for another email address
        </h1>
        <p role="alert" className="mt-4 text-sm text-muted-foreground">
          It was sent to a different email address, or it is no longer available. You&apos;re
          signed in as {email ?? 'a different account'}. Sign in with the address that received the
          invitation.
        </p>
        <Button asChild variant="outline" className="mt-6 rounded-full">
          <Link to="/">Go to sites</Link>
        </Button>
      </>
    );
  } else if (failure === 'unverified') {
    body = (
      <>
        <h1 className="font-serif text-3xl text-foreground">
          Verify your email address to accept this invitation
        </h1>
        <p role="alert" className="mt-4 text-sm text-muted-foreground">
          Follow the link in your email to verify it, then come back and accept.
        </p>
        <Button asChild variant="outline" className="mt-6 rounded-full">
          <Link to="/">Go to sites</Link>
        </Button>
      </>
    );
  } else {
    body = (
      <>
        <h1 className="font-serif text-3xl text-foreground">You&apos;ve been invited to edit a site</h1>
        <p className="mt-4 text-sm text-muted-foreground">
          Accept the invitation to edit and publish the site.
        </p>
        {email ? <p className="mt-4 text-sm text-muted-foreground">Signed in as {email}</p> : null}
        {acceptError ? (
          <p role="alert" className="mt-4 text-sm text-destructive">
            {acceptError}
          </p>
        ) : null}
        <Button
          type="button"
          className="mt-6 rounded-full"
          disabled={accepting}
          onClick={() => void accept()}
        >
          Accept invitation
        </Button>
      </>
    );
  }

  return (
    <>
      <title>Invitation | Sparktype</title>
      <main className="mx-auto flex min-h-screen w-full max-w-[520px] flex-col justify-center px-4 py-10">
        {body}
      </main>
      <SignInDialog
        open={signInOpen}
        onOpenChange={setSignInOpen}
        allowSignUp
        initialScreen={signInStart}
        returnTo={returnTo}
        onSignedIn={handleSignedIn}
      />
    </>
  );
}
