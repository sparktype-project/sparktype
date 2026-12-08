/**
 * Sign-in for Sparktype Services: the person enters an email and the service sends a magic
 * link. The link opens on the service origin and sets the session cookie the client already
 * sends with every request.
 *
 * The email is never logged. Failures explain the next step in plain language.
 */
import { useState, type FormEvent } from 'react';
import { Button } from '@/core/components/ui/button';
import { Input } from '@/core/components/ui/input';
import { Label } from '@/core/components/ui/label';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/core/components/ui/dialog';
import { getServiceBaseUrl } from './engineInstance';

/** Ask Sparktype Services to email a sign-in link. Exported so it can be tested on its own. */
// The request helper belongs with the dialog; the file is not a component-only module.
// eslint-disable-next-line react-refresh/only-export-components
export async function requestMagicLink(email: string): Promise<void> {
  let response: Response;

  try {
    response = await fetch(`${getServiceBaseUrl()}/api/auth/sign-in/magic-link`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, callbackURL: window.location.origin }),
    });
  } catch {
    throw new Error('We could not reach Sparktype Services. Check your connection and try again.');
  }

  if (!response.ok) {
    throw new Error('We could not send the link. Check your email address and try again.');
  }
}

interface SignInDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function SignInDialog({ open, onOpenChange }: SignInDialogProps) {
  const [email, setEmail] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleOpenChange = (next: boolean) => {
    if (!next) {
      setEmail('');
      setSent(false);
      setError(null);
      setIsSending(false);
    }
    onOpenChange(next);
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmed = email.trim();

    if (!trimmed) {
      setError('Enter your email address.');
      return;
    }

    setIsSending(true);
    setError(null);

    try {
      await requestMagicLink(trimmed);
      setSent(true);
    } catch (requestError) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : 'We could not send the link. Check your email address and try again.',
      );
    } finally {
      setIsSending(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Sign in to Sparktype Services</DialogTitle>
          <DialogDescription>
            {sent
              ? 'The link signs you in on this device.'
              : 'We will email you a link that signs you in. No password needed.'}
          </DialogDescription>
        </DialogHeader>

        {sent ? (
          <p className="text-sm">Check your inbox for the link.</p>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="sign-in-email">Email address</Label>
              <Input
                id="sign-in-email"
                type="email"
                autoComplete="email"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
              />
            </div>

            {error && (
              <p role="alert" className="text-sm text-destructive">
                {error}
              </p>
            )}

            <DialogFooter>
              <Button type="submit" disabled={isSending}>
                {isSending ? 'Sending link...' : 'Send sign-in link'}
              </Button>
            </DialogFooter>
          </form>
        )}

        {sent && (
          <DialogFooter>
            <Button variant="outline" onClick={() => handleOpenChange(false)}>
              Done
            </Button>
          </DialogFooter>
        )}
      </DialogContent>
    </Dialog>
  );
}
