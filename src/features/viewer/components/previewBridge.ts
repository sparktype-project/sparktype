/**
 * The one inline script of the site preview. The preview frame inherits the editor's
 * Content Security Policy, which admits this exact text by hash (`public/_headers`), so
 * anything that varies travels in a data attribute. `previewBridge.test.ts` checks the hash.
 */
export const PREVIEW_BRIDGE_SCRIPT = String.raw`
(function () {
  const viewRoot = document.currentScript.dataset.viewRoot;

  // Function to load and render a page within the iframe
  async function navigateToPage(relativePath) {
    try {
      // Normalize the path
      const normalizedPath = relativePath === '/' ? '' : relativePath.replace(/^\//, '');

      // Notify parent of navigation for URL bar update
      window.parent.postMessage({
        type: 'SIGNUM_NAVIGATE',
        path: viewRoot + (normalizedPath ? '/' + normalizedPath : '')
      }, '*');

      // For now, let the parent handle the actual page loading
      // In future we could cache pages and handle navigation entirely in iframe

    } catch (error) {
      console.error('IFRAME: Navigation error:', error);
    }
  }

  // Handle all link clicks
  document.addEventListener('click', function(e) {
    const link = e.target.closest('a');
    if (!link) return;

    // Get the original href attribute (not the resolved URL)
    const href = link.getAttribute('href') || '';
    if (!href) return;

    // Skip external links - check original href attribute
    if (link.target === '_blank' ||
        href.startsWith('http://') ||
        href.startsWith('https://')) {
      return; // Allow default behavior for external links
    }

    // Handle anchor links on same page
    if (href.startsWith('#')) {
      e.preventDefault();
      const targetId = href.substring(1);
      const targetElement = document.getElementById(targetId);
      if (targetElement) {
        targetElement.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
      return;
    }

    // Prevent default navigation
    e.preventDefault();

    // Extract relative path from href
    let relativePath = href;

    // Handle different URL formats
    if (relativePath.startsWith('/')) {
      // Absolute path: /about -> about
      relativePath = relativePath.substring(1);
    } else if (relativePath.includes('/')) {
      // Relative path: portfolio/item-1 -> portfolio/item-1
      // Keep as is
    } else {
      // Simple path: about -> about
      // Keep as is
    }

    // Navigate to the page
    navigateToPage(relativePath || '/');
  });

  // Handle browser back/forward (if implemented)
  window.addEventListener('popstate', function(e) {
    if (e.state && e.state.path) {
      navigateToPage(e.state.path);
    }
  });
})();
`;

export function previewBridgeTag(viewRootPath: string): string {
  const escaped = viewRootPath.replace(/&/g, '&amp;').replace(/"/g, '&quot;');
  return `<script data-view-root="${escaped}">${PREVIEW_BRIDGE_SCRIPT}</script>`;
}
