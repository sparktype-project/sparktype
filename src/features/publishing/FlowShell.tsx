/**
 * The full-screen shell both publish flows use: no site shell, no sidebar, a flow header, one
 * 640px column, a focused `h1` per step and an `aria-live` region for step-level errors.
 */
import { useEffect, useRef, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Button } from '@/core/components/ui/button';

interface FlowShellProps {
  /** The flow's name, always visible on the left of the header. */
  name: string;
  /** The current step's `h1`; focusing it announces the step change. */
  title: string;
  onClose: () => void;
  /** Present in the page flow only. */
  previewHref?: string;
  error?: string | null;
  children: ReactNode;
}

export default function FlowShell({ name, title, onClose, previewHref, error, children }: FlowShellProps) {
  const headingRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    headingRef.current?.focus();
  }, [title]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      if (event.defaultPrevented) return;
      onClose();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-50 overflow-y-auto bg-background">
      <header className="sticky top-0 z-10 border-b bg-background">
        <div className="flex h-14 items-center justify-between px-6">
          <span className="text-sm font-medium text-muted-foreground">{name}</span>
          <div className="flex items-center gap-2">
            {previewHref && (
              <Button asChild variant="outline" size="sm">
                <Link to={previewHref}>Preview</Link>
              </Button>
            )}
            <Button type="button" variant="ghost" size="sm" onClick={onClose}>
              Close
            </Button>
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-[640px] px-6 py-10">
        <h1 ref={headingRef} tabIndex={-1} className="text-3xl font-bold tracking-tight outline-none">
          {title}
        </h1>

        {/* Always present so a later error is announced, not just rendered. */}
        <div aria-live="polite" role="status" className={error ? 'mt-4' : undefined}>
          {error ? (
            <p className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">
              {error}
            </p>
          ) : null}
        </div>

        {children}
      </main>
    </div>
  );
}
