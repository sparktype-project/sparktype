/**
 * The marketing choice on the account page.
 *
 * The switch saves as soon as it moves: the service stores a consent row independent of the
 * terms, and transactional mail is never gated on it. A failed save puts the switch back and
 * says so, so the screen never claims a choice the service did not record.
 */
import { useEffect, useState } from 'react';
import { Label } from '@/core/components/ui/label';
import { Switch } from '@/core/components/ui/switch';
import { AuthError, getAuthClient } from '@/core/services/sync/authClient';

export const MARKETING_SAVE_ERROR =
  "We couldn't save your marketing choice. Check your connection and try again.";

interface MarketingToggleProps {
  /** The choice the service last reported. */
  subscribed: boolean;
  /** Called after the service confirms a change, so the page holds the new value. */
  onChange?(subscribed: boolean): void;
}

export function MarketingToggle({ subscribed, onChange }: MarketingToggleProps) {
  const [checked, setChecked] = useState(subscribed);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // A reload of the account (a focus refresh, a save elsewhere) is newer than local state.
  useEffect(() => {
    setChecked(subscribed);
  }, [subscribed]);

  const change = async (next: boolean) => {
    if (busy || next === checked) return;
    const previous = checked;
    setChecked(next);
    setBusy(true);
    setSaved(false);
    setError(null);

    try {
      await getAuthClient().setMarketing(next);
      setSaved(true);
      onChange?.(next);
    } catch (failure) {
      setChecked(previous);
      setError(
        failure instanceof AuthError && failure.message.trim()
          ? failure.message
          : MARKETING_SAVE_ERROR,
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-2">
      <div className="flex items-start justify-between gap-4">
        <div className="space-y-1">
          <Label htmlFor="account-marketing">Email me product news and tips</Label>
          <p id="account-marketing-hint" className="text-sm text-muted-foreground">
            News and tips about Sparktype. Account and billing emails are separate and always sent.
          </p>
        </div>
        <Switch
          id="account-marketing"
          checked={checked}
          disabled={busy}
          aria-describedby="account-marketing-hint"
          onCheckedChange={(next) => void change(next)}
        />
      </div>
      {saved ? (
        <p role="status" className="text-sm text-muted-foreground">
          Saved
        </p>
      ) : null}
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  );
}
