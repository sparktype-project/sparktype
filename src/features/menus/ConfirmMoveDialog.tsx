import { useState } from 'react';
import { Checkbox } from '@/core/components/ui/checkbox';
import { Label } from '@/core/components/ui/label';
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
  /** How many pages under this one change address with it. */
  affectedCount?: number;
  /** A held address change is applied with Update, which does not keep a redirect. */
  showKeepOldAddress?: boolean;
  onConfirm: (options: { keepOldAddress: boolean }) => void;
  onCancel: () => void;
}

/** Asks before a change that moves a page's address, showing the address before and after. */
export default function ConfirmMoveDialog({
  open, title, description, from, to, confirmLabel, affectedCount = 0, showKeepOldAddress = true, onConfirm, onCancel,
}: ConfirmMoveDialogProps) {
  const [keepOldAddress, setKeepOldAddress] = useState(true);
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
        {affectedCount > 0 && (
          <p className="text-sm text-muted-foreground">
            {`${affectedCount} ${affectedCount === 1 ? 'page' : 'pages'} under it ${affectedCount === 1 ? 'changes' : 'change'} too.`}
          </p>
        )}
        {showKeepOldAddress && (
          <>
            <div className="flex items-center gap-2">
              <Checkbox
                id="keep-old-address"
                checked={keepOldAddress}
                onCheckedChange={(checked) => setKeepOldAddress(checked === true)}
              />
              <Label htmlFor="keep-old-address">Keep the old address working</Label>
            </div>
            {!keepOldAddress && <p className="text-sm text-muted-foreground">Links to the old address will stop working.</p>}
          </>
        )}
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          {/* The parent closes the dialog; stopping the default keeps Confirm from also reading as a cancel. */}
          <AlertDialogAction onClick={(event) => { event.preventDefault(); onConfirm({ keepOldAddress }); }}>{confirmLabel}</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
