// src/features/viewer/components/SiteViewer.tsx

import { useEffect, useRef, useState, useCallback } from 'react';
import { useParams, useLocation, useNavigate } from 'react-router-dom';
import { Link } from 'react-router-dom';

// State and Services
import { useAppStore } from '@/core/state/useAppStore';
import { useViewerLoading } from '@/features/viewer/contexts/ViewerLoadingContext';
import { resolvePageContent } from '@/core/services/pageResolver.service';
import { render as renderWithTheme } from '@/core/services/renderer/render.service';

// Types
import { type AppStore } from '@/core/state/useAppStore';
import { PageType } from '@/core/types';

// UI Components
import { Button } from '@/core/components/ui/button';
import { Edit3 } from 'lucide-react';
import Loader from '@/core/components/ui/Loader';
import { previewBridgeTag } from './previewBridge';

/** Whether `path` is an in-app route of this site's viewer, without traversal or another site. */
function isSiteViewPath(path: string, siteId: string): boolean {
  if (!siteId || path.includes('\\')) return false;
  const root = `/sites/${siteId}/view`;
  if (path !== root && !path.startsWith(`${root}/`)) return false;

  let url: URL;
  try {
    url = new URL(path, window.location.origin);
  } catch {
    return false;
  }
  if (url.origin !== window.location.origin) return false;
  if (url.pathname !== root && !url.pathname.startsWith(`${root}/`)) return false;

  try {
    const decoded = decodeURIComponent(url.pathname);
    if (decoded !== root && !decoded.startsWith(`${root}/`)) return false;
    if (decoded.split('/').some((segment) => segment === '.' || segment === '..')) return false;
  } catch {
    return false;
  }
  return true;
}

export default function SiteViewer() {
  // --- 1. Use react-router-dom hooks ---
  const { siteId = '' } = useParams<{ siteId: string }>();
  const location = useLocation(); // Provides the full current path
  const navigate = useNavigate(); // For updating the URL

  const site = useAppStore(useCallback((state: AppStore) => state.getSiteById(siteId), [siteId]));
  const { setIsLoading } = useViewerLoading();

  const [htmlContent, setHtmlContent] = useState<string>('');
  const [isInitialLoad, setIsInitialLoad] = useState<boolean>(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const iframeRef = useRef<HTMLIFrameElement>(null);

  // The base path for the viewer, used to calculate relative paths
  const viewRootPath = `/sites/${siteId}/view`;

  // --- 2. Derive the relative path from the location pathname ---
  const currentRelativePath = location.pathname.startsWith(viewRootPath)
    ? location.pathname.substring(viewRootPath.length) || '/'
    : '/';

  // Handle collection item URLs: /collection/{collectionId}/{slug}
  // Convert them to the format expected by the viewer
  if (currentRelativePath.startsWith('/collection/')) {
    const pathParts = currentRelativePath.split('/').filter(Boolean);
    if (pathParts.length === 3 && pathParts[0] === 'collection') {
      // Keep the collection path as-is for the resolver
      // currentRelativePath is already in the correct format
    }
  }

  // This function generates the final HTML and sets the iframe content
  const updateIframeContent = useCallback(async () => {
    setIsLoading(true);
    setErrorMessage(null);

    if (!site?.contentFiles) {
      setHtmlContent('');
      setIsLoading(false);
      setIsInitialLoad(false);
      return;
    }

    // The slug array is derived from the relative path inside the viewer
    const slugArray = currentRelativePath.split('/').filter(Boolean);
    const resolution = await resolvePageContent(site, slugArray);

    if (resolution.type === PageType.NotFound) {
      setErrorMessage(resolution.errorMessage);
      setHtmlContent(''); // Clear content on error
      setIsLoading(false);
      setIsInitialLoad(false);
      return;
    }

    try {
      const pureHtml = await renderWithTheme(site, resolution, {
        // Generate relative URLs like in export mode for isolated iframe routing
        siteRootPath: '/',
        isExport: false,
        forIframe: true, // Use data URLs instead of blob URLs for iframe compatibility
      });

      // Virtual site navigation: Handle routing within iframe but sync URL bar
      const bridge = previewBridgeTag(viewRootPath);
      const finalHtml = pureHtml.replace('</body>', () => `${bridge}</body>`);
      setHtmlContent(finalHtml);
      setIsLoading(false);
      setIsInitialLoad(false);
      setErrorMessage(null);
    } catch (e) {
      const error = e as Error;
      console.error("Error during site rendering:", error);
      setErrorMessage(`Theme Error: ${error.message}`);
      setHtmlContent('');
      setIsLoading(false);
      setIsInitialLoad(false);
    }
  }, [site, currentRelativePath, setIsLoading, viewRootPath]);

  // Re-render the iframe whenever the path or site data changes.
  useEffect(() => {
    updateIframeContent();
  }, [updateIframeContent]);

  // --- 3. Manage Browser History with useNavigate ---
  // This effect listens for messages from the iframe to update the browser's URL bar.
  useEffect(() => {
    const handleMessage = (event: MessageEvent) => {
      // Only the preview frame may steer the parent's route.
      if (!iframeRef.current || event.source !== iframeRef.current.contentWindow) return;

      const data: unknown = event.data;
      if (!data || typeof data !== 'object') return;
      const { type, path } = data as { type?: unknown; path?: unknown };
      if (type !== 'SIGNUM_NAVIGATE' || typeof path !== 'string') return;

      const target = path.trim();
      if (!isSiteViewPath(target, siteId)) return;
      // Only navigate if the path is actually different to prevent infinite loops
      if (target !== location.pathname) {
        console.log('[SiteViewer] Navigating to:', target);
        navigate(target);
      }
    };

    window.addEventListener('message', handleMessage);
    return () => window.removeEventListener('message', handleMessage);

    // We don't need the 'popstate' listener anymore because `useLocation` from react-router-dom handles it.
  }, [location.pathname, navigate, siteId]);


  // Never `allow-same-origin`: theme and content scripts must not reach the editor.
  const sandboxAttributes = 'allow-scripts allow-forms';

  // Initial loading state - only show loader on first load
  if (isInitialLoad && !htmlContent) {
    return <Loader fullScreen />;
  }

  // Error state rendering remains the same
  if (errorMessage) {
    return (
      <div className="p-8 text-center m-auto">
        <img src="spark.svg" className="w-12  mx-auto mb-4" />
        <h1 className="text-2xl font-bold mb-2">There's a problem</h1>
        <p className="text-muted-foreground">{errorMessage}</p>
        <Button asChild variant="default" className="mt-6">
          <Link to={`/sites/${siteId}/edit`}>
            <Edit3 className="mr-2 h-4 w-4" /> Go to editor
          </Link>
        </Button>
      </div>
    );
  }

  // The iframe itself is unchanged
  return (
    <iframe
      ref={iframeRef}
      srcDoc={htmlContent}
      title={site?.manifest.title || 'Site Preview'}
      className="w-full h-full border-0"
      sandbox={sandboxAttributes}
      key={siteId} // Add key to force re-mount if siteId changes
    />
  );
}