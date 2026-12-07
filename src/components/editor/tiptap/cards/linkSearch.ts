import type { StructureNode } from '@/core/types';

export interface PageSearchResult {
  title: string;
  path: string;
}

/**
 * The public URL path for a structure node. The manifest stores the content
 * file path in `path` (`content/about.md`) and the URL segment in `slug`
 * (`about`), so links must be built from the slug chain, not from `path`.
 */
function pagePath(node: StructureNode, parentPath: string): string {
  const slug = typeof node.slug === 'string' ? node.slug.trim().replace(/^\/+|\/+$/g, '') : '';

  if (slug !== '') {
    return `${parentPath === '/' ? '' : parentPath}/${slug}`;
  }

  // A node without a slug is the homepage, or already carries a URL path.
  if (typeof node.path === 'string' && node.path.startsWith('/')) {
    return node.path;
  }

  return parentPath || '/';
}

/** Flatten the site structure into an ordered list of pages. */
export function flattenStructure(
  structure: StructureNode[] | undefined,
  pages: PageSearchResult[] = [],
  parentPath = '',
): PageSearchResult[] {
  for (const node of structure ?? []) {
    const path = pagePath(node, parentPath);
    pages.push({ title: node.title, path });

    if (node.children?.length) {
      flattenStructure(node.children, pages, path);
    }
  }

  return pages;
}

/**
 * Search the site's own pages for the link field. Matches title and path
 * case-insensitively; an empty query returns the first pages so the list is
 * useful the moment the field opens.
 */
export function searchSitePages(
  structure: StructureNode[] | undefined,
  query: string,
  limit = 8,
): PageSearchResult[] {
  const pages = flattenStructure(structure);
  const normalized = query.trim().toLowerCase();
  const matches = normalized
    ? pages.filter(
        (page) =>
          page.title.toLowerCase().includes(normalized) ||
          page.path.toLowerCase().includes(normalized),
      )
    : pages;

  return matches.slice(0, Math.max(0, limit));
}

const UNSAFE_SCHEME = /^(?:javascript|vbscript|data):/i;
const SCHEME = /^[a-z][a-z0-9+.-]*:/i;
const ALLOWED_SCHEME = /^(?:https?|mailto|tel):/i;

/**
 * Links the editor may write. Schemes that execute code are rejected, and an
 * absolute scheme must be http(s), mailto or tel; relative paths are allowed.
 */
export function isSafeLinkHref(value: string): boolean {
  const trimmed = value.trim();

  if (trimmed === '' || UNSAFE_SCHEME.test(trimmed)) {
    return false;
  }

  return SCHEME.test(trimmed) ? ALLOWED_SCHEME.test(trimmed) : true;
}

/** Turn a bare domain into an absolute URL; leave paths and schemes alone. */
export function normalizeHref(value: string): string {
  const trimmed = value.trim();

  if (trimmed === '' || SCHEME.test(trimmed) || /^[/#?.]/.test(trimmed)) {
    return trimmed;
  }

  return `https://${trimmed}`;
}
