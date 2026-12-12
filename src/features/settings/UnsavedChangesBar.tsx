import { useEffect, useRef, useState } from 'react';
import { CircleAlert } from 'lucide-react';
import { Button } from '@/core/components/ui/button';

interface UnsavedChangesBarProps {
  /** True once the person has edited something that is not saved. */
  dirty: boolean;
  /** Saves the page. Reject (throw) when it fails, so the bar can say so. */
  onSave: () => Promise<void>;
  /** Puts the page back to what is stored. */
  onDiscard: () => void;
  /** Something to fix first: shown in place of the usual message, and Save is off. */
  invalidMessage?: string;
}

/**
 * The one save control on a settings page. It appears on the first edit, at the bottom of the
 * scrolling area, and goes when the page says the changes are saved. A failed save keeps the
 * edits and offers Try again.
 */
export default function UnsavedChangesBar({ dirty, onSave, onDiscard, invalidMessage }: UnsavedChangesBarProps) {
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  // Once there is nothing to save, the last attempt no longer matters.
  useEffect(() => { if (!dirty) setFailed(false); }, [dirty]);

  if (!dirty) return null;

  const save = async () => {
    if (saving) return;
    setFailed(false);
    setSaving(true);
    try {
      await onSave();
    } catch {
      if (mounted.current) setFailed(true);
    } finally {
      if (mounted.current) setSaving(false);
    }
  };

  const discard = () => {
    setFailed(false);
    onDiscard();
  };

  const problem = !!invalidMessage;
  const message = problem
    ? invalidMessage
    : failed
      ? "Couldn't save your changes. Your edits are still here."
      : 'You have unsaved changes';

  return (
    <div className="sticky bottom-0 z-10 mt-auto flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t bg-background/95 px-6 py-3 shadow-[0_-4px_16px_rgba(0,0,0,0.06)] backdrop-blur">
      <div
        role={failed && !problem ? 'alert' : 'status'}
        className="flex items-center gap-2.5 text-sm max-sm:basis-full"
      >
        {failed || problem ? (
          <CircleAlert className="size-4 shrink-0 text-destructive" aria-hidden="true" />
        ) : (
          <span className="size-2 shrink-0 rounded-full bg-amber-500" aria-hidden="true" />
        )}
        <span>{message}</span>
      </div>
      <div className="ml-auto flex items-center gap-2">
        <Button type="button" variant="ghost" onClick={discard} disabled={saving}>
          Discard
        </Button>
        <Button type="button" onClick={() => void save()} disabled={saving || problem}>
          {saving ? 'Saving…' : failed ? 'Try again' : 'Save changes'}
        </Button>
      </div>
    </div>
  );
}
