// src/features/editor/hooks/useUnloadPrompt.ts

import { useEffect } from 'react';

/**
 * Asks the browser to confirm closing or reloading the tab when there is something to lose.
 *
 * In-app navigation is not this hook's job: the HashRouter has no `useBlocker`, so the editor's
 * own leave guard (`useLeaveGuard`) intercepts a route change and shows the editor's dialog.
 *
 * @param {boolean} shouldPrompt - A flag that determines whether the prompt should be shown.
 */
export function useUnloadPrompt(shouldPrompt: boolean) {
  useEffect(() => {
    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      if (shouldPrompt) {
        // Standard way to trigger the browser's native confirmation dialog
        event.preventDefault();
        // Required for some older browsers
        event.returnValue = '';
      }
    };

    window.addEventListener('beforeunload', handleBeforeUnload);

    return () => {
      window.removeEventListener('beforeunload', handleBeforeUnload);
    };
  }, [shouldPrompt]);
}
