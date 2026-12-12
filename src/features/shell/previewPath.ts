/**
 * The in-app preview address for whatever the author has open: the open page when they are
 * editing one, the homepage otherwise.
 */
export function getPreviewPath(siteId: string, pathname: string, homepageSlug: string | null): string {
  const homePreview = `/sites/${siteId}/view`;
  const editorRootPath = `/sites/${siteId}/edit/content`;

  if (!pathname.startsWith(editorRootPath)) return homePreview;

  const contentPath = pathname.substring(editorRootPath.length).replace(/^\//, '');
  if (!contentPath || contentPath === homepageSlug) return homePreview;

  return `${homePreview}/${contentPath}`;
}
