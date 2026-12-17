/**
 * Toasts shown from the sites list. Sonner's action button is the only interactive part: "Open"
 * takes the person straight to the new local copy.
 */
import { toast } from 'sonner';

export function toastLocalCopyReady({ name, onOpen }: { name: string; onOpen: () => void }): void {
  toast.success(`A local copy of ${name} is on this device.`, {
    action: {
      label: 'Open',
      onClick: onOpen,
    },
  });
}

export function toastDeleteFailed(name: string): void {
  toast.error(`Failed to delete site "${name}".`);
}

export function toastSiteDeleted(name: string): void {
  toast.success(`Site "${name}" has been deleted.`);
}

export function toastCloudDeleteFailed(name: string): void {
  toast.error(`Couldn't delete "${name}" from Sparktype Cloud. Nothing was changed.`);
}

export function toastDeviceCopyKept(name: string): void {
  toast.error(`"${name}" is deleted from Sparktype Cloud, but the copy on this device could not be removed.`);
}
