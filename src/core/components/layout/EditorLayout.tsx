import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { useParams } from 'react-router-dom';
import { X } from 'lucide-react';
import ContentEditorHeader from '@/features/editor/components/ContentEditorHeader';
import { useHeaderContext } from '@/core/contexts/HeaderContext.shared';
import { Button } from '@/core/components/ui/button';

interface EditorLayoutProps {
  /** The Page settings content. When null there is no drawer and no toggle. */
  drawer: ReactNode;
  /** The page state shown on the left of the editor header. */
  headerStatus?: ReactNode;
  /** The page's Publish / Unpublish / Update controls, shown in the header. */
  headerActions?: ReactNode;
  /** Controlled drawer state; omit to let the layout own it. */
  drawerOpen?: boolean;
  onDrawerOpenChange?: (open: boolean) => void;
  children: ReactNode;
}

/**
 * The page editor frame: one writing column and a Page settings drawer on the right that starts
 * closed. There is no page tree; the Pages screen is how a person gets to another page.
 */
export default function EditorLayout({
  drawer,
  headerStatus,
  headerActions,
  drawerOpen: controlledOpen,
  onDrawerOpenChange,
  children,
}: EditorLayoutProps) {
  const { siteId = '' } = useParams<{ siteId: string }>();
  const { setHeaderContent } = useHeaderContext();
  const [internalOpen, setInternalOpen] = useState(false);
  const isControlled = controlledOpen !== undefined;
  const drawerOpen = isControlled ? controlledOpen : internalOpen;
  const setDrawerOpen = useCallback((open: boolean) => {
    if (!isControlled) setInternalOpen(open);
    onDrawerOpenChange?.(open);
  }, [isControlled, onDrawerOpenChange]);
  const hasDrawer = drawer !== null && drawer !== undefined;
  const headingRef = useRef<HTMLHeadingElement>(null);
  const wasOpen = useRef(false);

  // Move focus into the drawer when it opens, and back to its toggle in the header when it closes.
  useEffect(() => {
    if (drawerOpen) headingRef.current?.focus();
    else if (wasOpen.current) document.getElementById('page-settings-toggle')?.focus();
    wasOpen.current = drawerOpen;
  }, [drawerOpen]);

  useEffect(() => {
    setHeaderContent(
      <ContentEditorHeader
        status={headerStatus}
        actions={headerActions}
        backTo={{ to: `/sites/${siteId}/pages`, label: 'Pages' }}
        onToggleDrawer={hasDrawer ? () => setDrawerOpen(!drawerOpen) : undefined}
        drawerOpen={drawerOpen}
      />,
    );
    return () => setHeaderContent(null);
  }, [setHeaderContent, headerStatus, headerActions, siteId, hasDrawer, drawerOpen, setDrawerOpen]);

  return (
    <div className="relative flex h-full w-full">
      <main className="min-w-0 flex-1 overflow-y-auto">{children}</main>
      {hasDrawer && drawerOpen && (
        <div
          data-testid="drawer-backdrop"
          aria-hidden="true"
          className="absolute inset-0 z-30 bg-background/60 backdrop-blur-sm lg:hidden"
          onClick={() => setDrawerOpen(false)}
        />
      )}
      {hasDrawer && (
        <aside
          hidden={!drawerOpen}
          id="page-settings-drawer"
          aria-label="Page settings"
          onKeyDown={(event) => { if (event.key === 'Escape') setDrawerOpen(false); }}
          className="z-40 flex h-full w-80 max-w-full shrink-0 flex-col border-l bg-background max-lg:absolute max-lg:inset-y-0 max-lg:right-0 max-lg:shadow-xl"
        >
          <div className="flex items-center justify-between px-4 py-3">
            <h2 ref={headingRef} tabIndex={-1} className="text-sm font-semibold outline-none">Page settings</h2>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-8 w-8 p-0"
              aria-label="Close page settings"
              onClick={() => setDrawerOpen(false)}
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </Button>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto">{drawer}</div>
        </aside>
      )}
    </div>
  );
}
