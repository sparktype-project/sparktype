import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/core/components/ui/alert-dialog';

interface ConfirmMoveDialogProps {
  open: boolean;
  title: string;
  description: string;
  from: string;
  to: string;
  confirmLabel: string;
  onConfirm: () => void;
  onCancel: () => void;
}

/** Asks before a change that moves a page's address, showing the address before and after. */
export default function ConfirmMoveDialog({
  open, title, description, from, to, confirmLabel, onConfirm, onCancel,
}: ConfirmMoveDialogProps) {
  return (
    <AlertDialog open={open} onOpenChange={(next) => { if (!next) onCancel(); }}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription>{description}</AlertDialogDescription>
        </AlertDialogHeader>
        <dl className="grid grid-cols-[4rem_1fr] gap-y-1 rounded-md bg-muted p-3 text-sm">
          <dt className="text-muted-foreground">Now</dt>
          <dd>{from}</dd>
          <dt className="text-muted-foreground">After</dt>
          <dd className="font-semibold">{to}</dd>
        </dl>
        <p className="text-sm text-muted-foreground">The old address will stop working until redirects are added.</p>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          {/* The parent closes the dialog; stopping the default keeps Confirm from also reading as a cancel. */}
          <AlertDialogAction onClick={(event) => { event.preventDefault(); onConfirm(); }}>{confirmLabel}</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
