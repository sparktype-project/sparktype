/**
 * Route paths for the publish flows. Shared by the editor header (opens the page flow), the
 * site header and the sites page (open the site flow) and the flow screens themselves, so the
 * three tracks that touch them agree on one spelling.
 *
 * `slugPath` is the content path without `content/` or `.md`, the same form the editor route
 * uses: `about-us`, `about-us/team`.
 */
const trimSlashes = (value: string): string => value.replace(/^\/+|\/+$/g, '');

/** The full-screen flow that publishes one page or collection item. */
export function pagePublishPath(siteId: string, slugPath: string): string {
  return `/sites/${siteId}/publish/page/${trimSlashes(slugPath)}`;
}

/** The full-screen flow that takes a cloud site online. */
export function sitePublishPath(siteId: string): string {
  return `/sites/${siteId}/publish/site`;
}

/** Route patterns for the router table. */
export const PAGE_PUBLISH_ROUTE = 'publish/page/*';
export const SITE_PUBLISH_ROUTE = 'publish/site';
