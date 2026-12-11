import { useRef } from 'react';
import { Button } from '@/core/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/core/components/ui/dialog';
import type { LeaveGuard } from '@/features/editor/hooks/useLeaveGuard';

interface LeaveGuardDialogProps {
  guard: LeaveGuard;
  /** The open page's title, used in the question. */
  title: string;
  /** Restore the page to its last saved version, then leave. */
  onDiscard: () => void;
}

/**
 * The in-app half of the leave guard: held edits are lost if the person leaves, so this asks
 * first. Discard restores the live version and finishes the navigation; Keep editing stays.
 */
export default function LeaveGuardDialog({ guard, title, onDiscard }: LeaveGuardDialogProps) {
  const open = guard.pendingPath !== null;
  const keepEditingRef = useRef<HTMLButtonElement>(null);

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next) guard.cancelLeave(); }}>
      <DialogContent
        showCloseButton={false}
        className="sm:max-w-[440px]"
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          keepEditingRef.current?.focus();
        }}
      >
        <DialogHeader>
          <DialogTitle>Leave without updating?</DialogTitle>
          <DialogDescription>
            Your changes to {title || 'this page'} aren&apos;t saved. If you leave, the page goes
            back to the version that&apos;s live.
          </DialogDescription>
        </DialogHeader>
        <DialogFooter className="gap-2 sm:justify-end">
          <Button
            type="button"
            variant="outline"
            className="border-destructive text-destructive hover:bg-destructive/10 hover:text-destructive"
            onClick={() => {
              onDiscard();
              guard.confirmLeave();
            }}
          >
            Discard changes
          </Button>
          <Button
            ref={keepEditingRef}
            type="button"
            autoFocus
            className="bg-foreground text-background hover:bg-foreground/90"
            onClick={guard.cancelLeave}
          >
            Keep editing
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
