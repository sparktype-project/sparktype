/**
 * Counts and plural copy for the site review step.
 *
 * Pure and exported one piece at a time so the zero, one and many forms are table-tested and the
 * copy lives in one place. Counts read the same page list the build uses (`listPages`).
 */
import type { ParsedMarkdownFile } from '@/core/types';
import { isPublishedFile } from '@/core/services/builder/publication';

/** `1 page`, `2 pages`, `0 pages`. The plural form is optional for regular words. */
export function pluralise(count: number, singular: string, plural = `${singular}s`): string {
  return `${count} ${count === 1 ? singular : plural}`;
}

/** `1 page is published` / `4 pages are published`. */
export function publishedCountLine(count: number): string {
  return `${pluralise(count, 'page')} ${count === 1 ? 'is' : 'are'} published`;
}

/** `1 draft stays private` / `3 drafts stay private`, and nothing at all when there are none. */
export function draftCountLine(count: number): string | null {
  return count === 0 ? null : `${pluralise(count, 'draft')} stay${count === 1 ? 's' : ''} private`;
}

export interface PageCounts {
  published: number;
  drafts: number;
}

type CountableFile = Pick<ParsedMarkdownFile, 'path' | 'frontmatter'>;

/**
 * Published and draft counts for the review step. `homepageToPublish` is the step 1 decision to
 * publish a draft homepage, so the counts already describe the site the person is about to take
 * online.
 */
export function countPages(
  files: CountableFile[],
  homepageToPublish: string | null = null,
): PageCounts {
  let published = 0;
  let drafts = 0;

  for (const file of files) {
    if (isPublishedFile(file) || file.path === homepageToPublish) published += 1;
    else drafts += 1;
  }

  return { published, drafts };
}

/** `example.sparktype.site` from `https://example.sparktype.site/`. */
export function addressWithoutProtocol(url: string | null | undefined): string | null {
  if (!url) return null;
  const stripped = url.trim().replace(/^https?:\/\//i, '').replace(/\/+$/, '');
  return stripped || null;
}
