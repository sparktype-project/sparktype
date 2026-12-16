/**
 * The state shown to a signed-out person while Sparktype Cloud sign-up is invite only.
 * It replaces the create-account invitation in every cloud entry point; the secondary action
 * still opens the existing sign-in dialog for people who have an invite.
 */
import { Button } from '@/core/components/ui/button';
import { cn } from '@/core/libraries/utils';

export const CLOUD_COMING_SOON_HEADING = 'Sparktype Cloud is coming soon';
export const CLOUD_COMING_SOON_BODY =
  "Cloud hosting and sync are invite only while it's being built.";
export const INVITE_ACTION_LABEL = 'I have an invite';
export const INVITE_EMAIL_HELP = 'Use the email address your invite was sent to';
export const NEUTRAL_CHECK_EMAIL = "If this address can sign in, we've sent you a link";

interface CloudComingSoonProps {
  onHaveInvite: () => void;
  /** False when the surrounding dialog or flow already renders the heading. */
  showHeading?: boolean;
  className?: string;
}

export function CloudComingSoon({
  onHaveInvite,
  showHeading = true,
  className,
}: CloudComingSoonProps) {
  return (
    <div className={cn('space-y-3', className)}>
      {showHeading ? (
        <h2 className="text-base font-medium text-foreground">{CLOUD_COMING_SOON_HEADING}</h2>
      ) : null}
      <p className="text-sm text-muted-foreground">{CLOUD_COMING_SOON_BODY}</p>
      <Button type="button" variant="outline" className="rounded-full" onClick={onHaveInvite}>
        {INVITE_ACTION_LABEL}
      </Button>
    </div>
  );
}
