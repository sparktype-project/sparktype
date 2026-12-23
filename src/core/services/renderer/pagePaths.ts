// src/core/services/renderer/pagePaths.ts

import type { CollectionItemRef, LocalSiteData, ParsedMarkdownFile, StructureNode } from '@/core/types';
import { isPathWithinCollectionDirectory } from '@/core/state/slices/content/slugPaths';
import { getRelativePath } from '@/core/services/relativePaths.service';
import { getUrlForNode } from '@/core/services/urlUtils.service';
import type { RenderOptions } from './render.types';

/**
 * Where a page lives in the published site, and links from it.
 *
 * Every relative address in an export (images, item links, navigation) starts from the page's
 * exported file, `reviews/matilda/index.html` or `bookshelf/page/2/index.html`. Working that out
 * in one place keeps them agreeing about how many folders deep the page is.
 */

type PageFile = Pick<ParsedMarkdownFile, 'path' | 'slug' | 'frontmatter'>;

/** The URL service's view of a content file: a collection item if the site lists it as one. */
export function getUrlNode(siteData: LocalSiteData, file: PageFile): StructureNode | CollectionItemRef {
  const item = siteData.manifest.collectionItems?.find((candidate) => candidate.path === file.path);
  return item ?? { type: 'page', title: file.frontmatter.title, path: file.path, slug: file.slug };
}

/** The file a page is exported to, relative to the site root. */
export function getExportPagePath(siteData: LocalSiteData, file: PageFile, pageNumber?: number): string {
  return getUrlForNode(getUrlNode(siteData, file), siteData.manifest, true, pageNumber, siteData, true);
}

/** A link to a collection item from the page that shows it. */
export function getItemUrl(
  siteData: LocalSiteData,
  item: PageFile,
  options: Pick<RenderOptions, 'isExport' | 'siteRootPath'>,
  currentPage: PageFile,
  pageNumber?: number,
): string {
  const { manifest } = siteData;
  const collection = manifest.collections?.find((candidate) =>
    isPathWithinCollectionDirectory(item.path, candidate.contentPath),
  );
  const itemRef: CollectionItemRef = {
    collectionId: collection?.id ?? '',
    path: item.path,
    slug: item.slug,
    title: item.frontmatter.title,
    url: '',
  };
  const itemPath = getUrlForNode(itemRef, manifest, options.isExport, undefined, siteData, true);

  return options.isExport
    ? getRelativePath(getExportPagePath(siteData, currentPage, pageNumber), itemPath)
    : `${options.siteRootPath.replace(/\/$/, '')}/${itemPath}`;
}
