/**
 * Resolve a sync conflict page by page: keep this device's version or use the version from
 * Sparktype Services. Nothing is preselected, so the person has to look at every page, and
 * "Resolve conflicts" stays disabled until every page has a choice.
 */
import { useEffect, useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import { Button } from '@/core/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/core/components/ui/dialog';
import { useServicesSyncStore } from '@/core/services/sync/servicesSyncStore';
import { getSyncEngine } from './engineInstance';

type ConflictChoice = 'keep-local' | 'accept-remote';

const NO_CONFLICTS: string[] = [];

interface ConflictDialogProps {
  siteId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

function displayPath(path: string): string {
  return path.replace(/^content\//, '').replace(/\.md$/, '');
}

export function ConflictDialog({ siteId, open, onOpenChange }: ConflictDialogProps) {
  const conflicts = useServicesSyncStore(
    (state) => state.statuses[siteId]?.conflicts ?? NO_CONFLICTS,
  );
  const [choices, setChoices] = useState<Record<string, ConflictChoice>>({});
  const [isResolving, setIsResolving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) {
      setChoices({});
      setError(null);
      setIsResolving(false);
    }
  }, [open]);

  // A path that is no longer conflicting cannot be resolved; drop only its stale choice so the
  // choices for the paths that still conflict survive a status change or a refreshed list.
  useEffect(() => {
    setChoices((current) => {
      const paths = new Set(conflicts);
      const kept = Object.entries(current).filter(([path]) => paths.has(path));
      return kept.length === Object.keys(current).length
        ? current
        : Object.fromEntries(kept);
    });
  }, [conflicts]);

  const allChosen =
    conflicts.length > 0 && conflicts.every((path) => Boolean(choices[path]));

  const choose = (path: string, choice: ConflictChoice) => {
    setChoices((current) => ({ ...current, [path]: choice }));
  };

  const handleResolve = async () => {
    if (!allChosen) return;

    setIsResolving(true);
    setError(null);

    try {
      await getSyncEngine().resolveConflicts(siteId, choices);
      setChoices({});
      onOpenChange(false);
    } catch {
      setError('We could not resolve the conflicts. Check your connection and try again.');
    } finally {
      setIsResolving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Resolve sync conflicts</DialogTitle>
          <DialogDescription>
            These pages changed on this device and in Sparktype Services. Choose which version
            to keep for each page.
          </DialogDescription>
        </DialogHeader>

        {conflicts.length === 0 ? (
          <p className="text-sm text-muted-foreground">There are no conflicts to resolve.</p>
        ) : (
          <div className="space-y-4">
            {conflicts.map((path) => (
              <div key={path} className="rounded-md border p-3">
                <div className="mb-2 flex items-center gap-2">
                  <AlertTriangle className="h-4 w-4 text-orange-600" aria-hidden="true" />
                  <span className="font-medium">{displayPath(path)}</span>
                </div>

                <div className="space-y-2">
                  <div className="flex items-center gap-2">
                    <input
                      type="radio"
                      id={`${path}-keep-local`}
                      name={`conflict-${path}`}
                      value="keep-local"
                      checked={choices[path] === 'keep-local'}
                      onChange={() => choose(path, 'keep-local')}
                      className="h-4 w-4"
                    />
                    <label htmlFor={`${path}-keep-local`} className="text-sm">
                      Keep this device&apos;s version
                    </label>
                  </div>

                  <div className="flex items-center gap-2">
                    <input
                      type="radio"
                      id={`${path}-accept-remote`}
                      name={`conflict-${path}`}
                      value="accept-remote"
                      checked={choices[path] === 'accept-remote'}
                      onChange={() => choose(path, 'accept-remote')}
                      className="h-4 w-4"
                    />
                    <label htmlFor={`${path}-accept-remote`} className="text-sm">
                      Use the version from Sparktype Services
                    </label>
                  </div>
                </div>
              </div>
            ))}

            <p className="text-xs text-muted-foreground">
              The version you choose replaces the other for that page only.
            </p>
          </div>
        )}

        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={isResolving}>
            Cancel
          </Button>
          <Button onClick={handleResolve} disabled={!allChosen || isResolving}>
            {isResolving ? 'Resolving...' : 'Resolve conflicts'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
