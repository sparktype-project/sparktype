import type { ReactNode } from 'react';

/**
 * The header of a site screen. It sits over the content area, beside the sidebar, never over it:
 * 56 px high, no bottom border, translucent so content scrolls under it.
 */
export function SiteHeader({ children }: { children: ReactNode }) {
  return (
    <header className="sticky top-0 z-[100] flex h-14 w-full shrink-0 items-center bg-background/70 pl-4 pr-5 backdrop-blur supports-[backdrop-filter]:bg-background/60">
      {children}
    </header>
  );
}
