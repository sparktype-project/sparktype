import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Cloud, User } from 'lucide-react';
import { Button } from '@/core/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/core/components/ui/popover';
import { usePublicConfig } from '@/core/services/sync/usePublicConfig';
import { getServiceClient } from '@/features/sync/engineInstance';
import { CloudComingSoon } from '@/features/sync/CloudComingSoon';
import { SignInDialog } from '@/features/sync/SignInDialog';

interface AccountMenuProps {
  siteId: string;
}

type Session = { state: 'unknown' } | { state: 'signed-in'; email: string } | { state: 'signed-out' };

/**
 * The header account button. Whether the person is signed in to Sparktype Cloud is only asked
 * when the menu opens, so nothing goes over the network on every page load.
 */
export function AccountMenu({ siteId }: AccountMenuProps) {
  const [session, setSession] = useState<Session>({ state: 'unknown' });
  const [isSignInOpen, setIsSignInOpen] = useState(false);
  const { signUp } = usePublicConfig();

  const handleOpenChange = (open: boolean) => {
    if (!open) return;
    getServiceClient()
      .me()
      .then(({ email }) => setSession({ state: 'signed-in', email }))
      .catch(() => setSession({ state: 'signed-out' }));
  };

  const initial = session.state === 'signed-in' ? session.email.charAt(0).toUpperCase() : null;

  return (
    <>
      <Popover onOpenChange={handleOpenChange}>
        <PopoverTrigger asChild>
          <Button type="button" variant="outline" size="icon" className="h-8 w-8 rounded-full" aria-label="Account">
            {initial ? <span className="text-xs font-semibold">{initial}</span> : <User className="h-4 w-4" aria-hidden="true" />}
          </Button>
        </PopoverTrigger>
        <PopoverContent align="end" className="w-64 p-2">
          {session.state === 'signed-in' ? (
            <div className="space-y-1">
              <p className="truncate px-2 py-1.5 text-sm font-semibold">{session.email}</p>
              <Link
                to={`/sites/${siteId}/settings/publishing`}
                className="flex items-center gap-2 rounded-sm px-2 py-1.5 text-sm hover:bg-accent"
              >
                <Cloud className="h-4 w-4" aria-hidden="true" />
                Sparktype Cloud
              </Link>
              <Link
                to="/account"
                className="flex items-center gap-2 rounded-sm px-2 py-1.5 text-sm hover:bg-accent"
              >
                <User className="h-4 w-4" aria-hidden="true" />
                Account
              </Link>
            </div>
          ) : session.state === 'signed-out' ? (
            signUp === 'invite' ? (
              <div className="p-2">
                <CloudComingSoon onHaveInvite={() => setIsSignInOpen(true)} />
              </div>
            ) : (
              <div className="space-y-2 p-2">
                <p className="text-sm font-semibold">Sparktype Cloud</p>
                <p className="text-sm text-muted-foreground">Sign in to back up this site and publish from any device.</p>
                <Button type="button" className="w-full rounded-full" onClick={() => setIsSignInOpen(true)}>
                  Sign in
                </Button>
              </div>
            )
          ) : (
            <p className="px-2 py-1.5 text-sm text-muted-foreground">Checking your account</p>
          )}
        </PopoverContent>
      </Popover>
      <SignInDialog open={isSignInOpen} onOpenChange={setIsSignInOpen} openToSignIn />
    </>
  );
}
