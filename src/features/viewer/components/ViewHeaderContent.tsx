// src/features/viewer/components/ViewHeaderContent.tsx

import { useParams, Link } from 'react-router-dom';
import { useCallback, useState, useEffect } from 'react';
import { Button } from '@/core/components/ui/button';
import { Input } from '@/core/components/ui/input';
import { Edit3, ExternalLink, ChevronLeft, ChevronRight, Home, RotateCcw, Loader2 } from 'lucide-react';
import { useAppStore } from '@/core/state/useAppStore';
import { type AppStore } from '@/core/state/useAppStore';
import { useBrowserNavigation } from '@/features/viewer/hooks/useBrowserNavigation';
import { useViewerLoading } from '@/features/viewer/contexts/ViewerLoadingContext';

export default function ViewHeaderContent() {
  const { siteId = '' } = useParams<{ siteId: string }>();
  const site = useAppStore(useCallback((state: AppStore) => state.getSiteById(siteId), [siteId]));
  const navigation = useBrowserNavigation();
  const { isLoading } = useViewerLoading();

  // Address bar state
  const [addressBarValue, setAddressBarValue] = useState(navigation.currentPath);
  const [isEditing, setIsEditing] = useState(false);

  // Update address bar when navigation changes
  useEffect(() => {
    if (!isEditing) {
      setAddressBarValue(navigation.currentPath);
    }
  }, [navigation.currentPath, isEditing]);

  // Handle address bar input
  const handleAddressChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setAddressBarValue(e.target.value);
  };

  // Handle address bar key events
  const handleAddressKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      navigation.navigateToPath(addressBarValue);
      setIsEditing(false);
      (e.target as HTMLInputElement).blur();
    } else if (e.key === 'Escape') {
      setAddressBarValue(navigation.currentPath);
      setIsEditing(false);
      (e.target as HTMLInputElement).blur();
    }
  };

  // Handle address bar focus
  const handleAddressFocus = () => {
    setIsEditing(true);
  };

  const handleAddressBlur = () => {
    setIsEditing(false);
    setAddressBarValue(navigation.currentPath);
  };

  // Determine edit path - convert viewer path to editor path
  // Viewer path: /about -> Editor path: /sites/{siteId}/edit/content/about
  // Viewer path: / -> Editor path: /sites/{siteId}/edit/content (which opens the homepage file)
  const getEditUrl = useCallback(() => {
    const viewPath = navigation.currentPath;
    if (viewPath === '/') {
      // Homepage - let the editor resolve to the homepage file. Plain `/edit` is the Pages screen's redirect.
      return `/sites/${siteId}/edit/content`;
    }
    // Remove leading slash from view path to create content path
    const contentPath = viewPath.substring(1);
    return `/sites/${siteId}/edit/content/${contentPath}`;
  }, [navigation.currentPath, siteId]);

  if (!site) {
    return <div className="text-muted-foreground">Loading...</div>;
  }

  return (
    <div className="flex items-center gap-2 w-full">
      {/* Navigation Controls */}
      <div className="flex items-center gap-1" onMouseDown={(e) => e.stopPropagation()}>
        <Button
          size="sm"
          variant="ghost"
          disabled={!navigation.canGoBack}
          onClick={navigation.goBack}
          className="h-8 w-8 p-0"
        >
          <ChevronLeft className="h-4 w-4" />
        </Button>
        <Button
          size="sm"
          variant="ghost"
          disabled={!navigation.canGoForward}
          onClick={navigation.goForward}
          className="h-8 w-8 p-0"
        >
          <ChevronRight className="h-4 w-4" />
        </Button>
        <Button
          size="sm"
          variant="ghost"
          onClick={navigation.goHome}
          className="h-8 w-8 p-0"
        >
          <Home className="h-4 w-4" />
        </Button>
      </div>

      {/* URL Address Bar */}
      <div className="flex-1 md:mx-12 relative" onMouseDown={(e) => e.stopPropagation()}>
        <Input
          value={addressBarValue}
          onChange={handleAddressChange}
          onKeyDown={handleAddressKeyDown}
          onFocus={handleAddressFocus}
          onBlur={handleAddressBlur}
          placeholder="Enter site path..."
          className="h-8 browser-address-bar rounded-full pr-8"
        />
        {isLoading && (
          <div className="absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none">
            <Loader2 className="h-3.5 w-3.5 animate-spin text-muted-foreground" />
          </div>
        )}
      </div>

      {/* Action Buttons */}
      <div className="flex items-center gap-1" onMouseDown={(e) => e.stopPropagation()}>
        <Button
          size="sm"
          variant="ghost"
          onClick={navigation.refresh}
          className="h-8 w-8 p-0"
        >
          <RotateCcw className="h-4 w-4" />
        </Button>

        <Button
          size="sm"
          variant="ghost"
          asChild
          className="h-8 w-8 p-0"
        >
          <Link to={getEditUrl()}>
            <Edit3 className="h-4 w-4" />
          </Link>
        </Button>

        {site.manifest.baseUrl && (
          <Button
            size="sm"
            variant="ghost"
            asChild
            className="h-8 w-8 p-0"
          >
            <a href={`${site.manifest.baseUrl}${navigation.currentPath}`} target="_blank" rel="noopener noreferrer">
              <ExternalLink className="h-4 w-4" />
            </a>
          </Button>
        )}
      </div>
    </div>
  );
}
