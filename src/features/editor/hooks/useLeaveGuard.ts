/**
 * A small leave guard for the HashRouter.
 *
 * React Router's `useBlocker` needs a data router; the app uses a plain `HashRouter`. So this
 * hook watches the two ways the router can move — `history.pushState` / `replaceState` for a
 * link or `navigate()`, and `popstate` for the browser's back and forward buttons — and stops a
 * route change away from the editor while held edits are waiting. The dialog makes the choice;
 * Confirm leaves, Cancel (or Escape) keeps the person where they are.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';

export interface LeaveGuard {
  /** The route the person tried to reach, while the dialog is open. */
  pendingPath: string | null;
  /** Completes the blocked navigation to `pendingPath`. */
  confirmLeave: () => void;
  /** Stays on the editor route. */
  cancelLeave: () => void;
  /** Lets the next route change through (for example, the publish flow after a save). */
  allowNextNavigation: () => void;
}

/** The router path inside a hash href, without a query string or the route's own hash. */
function routePathOf(href: string): string {
  const hashIndex = href.indexOf('#');
  const raw = hashIndex >= 0 ? href.slice(hashIndex + 1) : href;
  return raw.split('?')[0].split('#')[0] || '/';
}

/** `/sites/<id>/edit/content` for the editor route, or null when `path` is elsewhere. */
function editorPrefixOf(path: string): string | null {
  const match = path.match(/^\/sites\/[^/]+\/edit\/content(?:\/|$)/);
  return match ? match[0] : null;
}

export function useLeaveGuard(active: boolean): LeaveGuard {
  const location = useLocation();
  const navigate = useNavigate();
  const [pendingPath, setPendingPath] = useState<string | null>(null);

  const activeRef = useRef(active);
  activeRef.current = active;
  const pendingRef = useRef<string | null>(pendingPath);
  pendingRef.current = pendingPath;
  const bypassRef = useRef(false);
  const allowOnceRef = useRef(false);
  const navigateRef = useRef(navigate);
  navigateRef.current = navigate;
  const editorPathRef = useRef(location.pathname);

  // Follow the editor's own address as it changes (a new page's first save replaces the route).
  useEffect(() => {
    if (!pendingRef.current) editorPathRef.current = location.pathname;
  }, [location.pathname]);

  useEffect(() => {
    const originalPush = window.history.pushState;
    const originalReplace = window.history.replaceState;

    const guard = (original: History['pushState'], replacing: boolean) =>
      function (this: History, data: unknown, unused: string, url?: string | URL | null) {
        if (allowOnceRef.current) {
          allowOnceRef.current = false;
          return original.call(this, data, unused, url);
        }
        if (bypassRef.current || !activeRef.current || pendingRef.current) {
          return original.call(this, data, unused, url);
        }
        if (url === undefined || url === null) {
          return original.call(this, data, unused, url);
        }

        const targetPath = routePathOf(typeof url === 'string' ? url : url.toString());
        if (targetPath === editorPathRef.current) {
          return original.call(this, data, unused, url);
        }

        // A replacement inside the content editor is the page saving or renaming its own
        // address, not the person leaving it.
        const prefix = editorPrefixOf(editorPathRef.current);
        if (replacing && prefix && targetPath.startsWith(prefix)) {
          return original.call(this, data, unused, url);
        }

        setPendingPath(targetPath);
      };

    window.history.pushState = guard(originalPush, false);
    window.history.replaceState = guard(originalReplace, true);

    return () => {
      window.history.pushState = originalPush;
      window.history.replaceState = originalReplace;
    };
  }, []);

  useEffect(() => {
    const handlePopState = () => {
      if (allowOnceRef.current) {
        allowOnceRef.current = false;
        return;
      }
      if (bypassRef.current || !activeRef.current || pendingRef.current) return;

      const targetPath = routePathOf(window.location.href);
      const editorPath = editorPathRef.current;
      if (targetPath === editorPath) return;

      // The history has already moved. Put the editor back in the URL and in the router before
      // the dialog opens, so the page underneath keeps its held edits.
      bypassRef.current = true;
      try {
        navigateRef.current(editorPath, { replace: true });
      } finally {
        bypassRef.current = false;
      }
      setPendingPath(targetPath);
    };

    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  const confirmLeave = useCallback(() => {
    const target = pendingRef.current;
    if (!target) return;
    bypassRef.current = true;
    try {
      navigateRef.current(target);
    } finally {
      bypassRef.current = false;
      setPendingPath(null);
    }
  }, []);

  const cancelLeave = useCallback(() => {
    const editorPath = editorPathRef.current;
    bypassRef.current = true;
    try {
      if (routePathOf(window.location.href) !== editorPath) {
        navigateRef.current(editorPath, { replace: true });
      }
    } finally {
      bypassRef.current = false;
      setPendingPath(null);
    }
  }, []);

  const allowNextNavigation = useCallback(() => {
    allowOnceRef.current = true;
  }, []);

  return { pendingPath, confirmLeave, cancelLeave, allowNextNavigation };
}
