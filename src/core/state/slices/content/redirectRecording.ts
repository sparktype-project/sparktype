import type { AddressMove } from '@/core/services/seo/redirectRecords';
import { recordOldAddresses } from '@/core/services/seo/redirectRecords';
import type { ContentSlice } from '@/core/state/slices/contentSlice';

type Store = Pick<ContentSlice, 'updateContentFileOnly'> & {
  getSiteById: (siteId: string) => { contentFiles?: Array<{ path: string; frontmatter: Record<string, unknown>; content: string; slug: string }> } | undefined;
};

/**
 * Writes each moved page's old address into its `redirect_from`, so the old links keep working.
 * Call after the files have moved: `moves[].path` is the page's new path.
 */
export async function recordRedirects(get: () => unknown, siteId: string, moves: AddressMove[]): Promise<void> {
  const store = get() as Store;
  const files = store.getSiteById(siteId)?.contentFiles ?? [];
  const updates = recordOldAddresses({
    moves,
    frontmatterByPath: Object.fromEntries(files.map((file) => [file.path, file.frontmatter])),
  });
  for (const update of updates) {
    const file = files.find((f) => f.path === update.path);
    if (!file) continue;
    const frontmatter = { ...file.frontmatter };
    if (update.redirect_from) frontmatter.redirect_from = update.redirect_from;
    else delete frontmatter.redirect_from;
    await store.updateContentFileOnly(siteId, { ...file, frontmatter } as never);
  }
}
