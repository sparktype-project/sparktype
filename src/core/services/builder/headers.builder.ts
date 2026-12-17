// src/core/services/builder/headers.builder.ts

import type { SiteBundle } from '@/core/types';

/**
 * Writes a Netlify-style `_headers` file that lets any web page read the published `_site`
 * source files. Without it a browser blocks Sparktype's importer from fetching them directly.
 * Hosts that ignore `_headers` are unaffected, and the importer falls back to its proxy.
 */
export function generateHeadersFile(bundle: SiteBundle): void {
  bundle['_headers'] = '/_site/*\n  Access-Control-Allow-Origin: *\n';
}
