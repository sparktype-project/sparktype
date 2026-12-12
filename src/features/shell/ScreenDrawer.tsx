import { useEffect, useRef, type ReactNode } from 'react';
import { X } from 'lucide-react';
import { Button } from '@/core/components/ui/button';

interface ScreenDrawerProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Also the accessible name of the drawer, e.g. "Collection settings". */
  title: string;
  /** The id of the button that opens the drawer; focus goes back to it when the drawer closes. */
  returnFocusId?: string;
  children: ReactNode;
}

/**
 * A settings drawer for a site screen: a panel on the right that starts closed and sits beside
 * the page, like Page settings in the page editor. On small screens it covers the page.
 * Place it beside the page content in a `relative flex h-full` row.
 */
export default function ScreenDrawer({ open, onOpenChange, title, returnFocusId, children }: ScreenDrawerProps) {
  const headingRef = useRef<HTMLHeadingElement>(null);
  const wasOpen = useRef(false);

  // Focus moves into the drawer when it opens, and back to its button when it closes.
  useEffect(() => {
    if (open) headingRef.current?.focus();
    else if (wasOpen.current && returnFocusId) document.getElementById(returnFocusId)?.focus();
    wasOpen.current = open;
  }, [open, returnFocusId]);

  return (
    <>
      {open && (
        <div
          data-testid="drawer-backdrop"
          aria-hidden="true"
          className="absolute inset-0 z-30 bg-background/60 backdrop-blur-sm lg:hidden"
          onClick={() => onOpenChange(false)}
        />
      )}
      <aside
        hidden={!open}
        aria-label={title}
        onKeyDown={(event) => { if (event.key === 'Escape') onOpenChange(false); }}
        className="z-40 flex h-full w-80 max-w-full shrink-0 flex-col border-l bg-background max-lg:absolute max-lg:inset-y-0 max-lg:right-0 max-lg:shadow-xl"
      >
        <div className="flex items-center justify-between px-4 py-3">
          <h2 ref={headingRef} tabIndex={-1} className="text-sm font-semibold outline-none">{title}</h2>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-8 w-8 p-0"
            aria-label={`Close ${title.charAt(0).toLowerCase()}${title.slice(1)}`}
            onClick={() => onOpenChange(false)}
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </Button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto">{children}</div>
      </aside>
    </>
  );
}
