/**
 * Confirm deleting a site. `scope` says where it is removed from: this browser only (a local
 * site), Sparktype Cloud only (a cloud site with no copy on this device) or both.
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

export type DeleteSiteScope = 'device' | 'cloud' | 'cloud-and-device';

const SCOPE_COPY: Record<DeleteSiteScope, string> = {
  device: "This removes the site from this browser. It can't be undone.",
  cloud: "This deletes the site from Sparktype Cloud. Its address stops working. It can't be undone.",
  'cloud-and-device':
    "This deletes the site from Sparktype Cloud and from this device. Its address stops working. It can't be undone.",
};

interface DeleteSiteDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  siteName: string;
  /** Where the site is removed from. Defaults to this browser. */
  scope?: DeleteSiteScope;
  onConfirm(): void | Promise<void>;
  onExport?(): void;
}

export function DeleteSiteDialog({
  open,
  onOpenChange,
  siteName,
  scope = 'device',
  onConfirm,
  onExport,
}: DeleteSiteDialogProps) {
  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Delete {siteName}?</AlertDialogTitle>
          <AlertDialogDescription>{SCOPE_COPY[scope]}</AlertDialogDescription>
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
