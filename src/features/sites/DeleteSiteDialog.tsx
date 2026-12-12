/**
 * Confirm deleting a site stored in this browser. Only local sites reach this dialog: a cloud
 * site is removed from Sparktype Cloud in its settings, not from the sites list.
 *
 * Export is offered beside the confirmation so the person can keep a copy first. Nothing claims
 * that the site has been exported.
 */
import { Download } from 'lucide-react';
import { Button } from '@/core/components/ui/button';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/core/components/ui/alert-dialog';

interface DeleteSiteDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  siteName: string;
  onConfirm(): void | Promise<void>;
  onExport?(): void;
}

export function DeleteSiteDialog({
  open,
  onOpenChange,
  siteName,
  onConfirm,
  onExport,
}: DeleteSiteDialogProps) {
  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Delete {siteName}?</AlertDialogTitle>
          <AlertDialogDescription>
            This removes the site from this browser. It can&apos;t be undone.
          </AlertDialogDescription>
        </AlertDialogHeader>

        <AlertDialogFooter>
          {onExport ? (
            <Button
              type="button"
              variant="secondary"
              className="sm:mr-auto"
              onClick={() => onExport()}
            >
              <Download className="h-4 w-4" aria-hidden="true" />
              Export site
            </Button>
          ) : null}
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction
            className="bg-destructive hover:bg-destructive/90"
            onClick={() => void onConfirm()}
          >
            Delete site
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
