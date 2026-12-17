// src/core/state/slices/content/collectionPageActions.ts

import yaml from 'js-yaml';

import type { MarkdownFrontmatter } from '@/core/types';
import { getCollection } from '@/core/services/collections.service';
import { cleanPageAddress, isSlugTaken } from '@/core/services/collectionPage.service';
import { getDefaultCollectionLayout } from '@/core/services/collectionLayout.service';
import { slugify } from '@/core/libraries/utils';
import type { ContentSlice, ContentSliceFragment } from '@/core/state/slices/contentSlice';

export type CreateCollectionPageResult =
  | { ok: true; path: string; slug: string }
  | { ok: false; reason: 'no-such-collection' | 'address-taken' | 'invalid-address' | 'save-failed' };

/**
 * Creates a collection listing page: a draft page with the first list layout and
 * `layoutConfig.collectionId`, and no legacy `collection` or `displayCollection` fields.
 * Callers decide what to toast or where to navigate based on the typed result.
 */
export const createCollectionPageActions: ContentSliceFragment<
  Pick<ContentSlice, 'createCollectionPage'>
> = (_set, get) => ({
  createCollectionPage: async (siteId, { collectionId, title, slug: requestedSlug }) => {
    const site = get().getSiteById(siteId);
    if (!site) return { ok: false, reason: 'no-such-collection' };

    const collection = getCollection(site.manifest, collectionId);
    if (!collection) return { ok: false, reason: 'no-such-collection' };

    const trimmedTitle = title?.trim();
    const resolvedTitle = trimmedTitle || collection.name;
    const trimmedSlug = requestedSlug?.trim();
    let slug: string;
    if (trimmedSlug) {
      const cleaned = cleanPageAddress(trimmedSlug);
      if (cleaned === null || cleaned === '') {
        return { ok: false, reason: 'invalid-address' };
      }
      slug = cleaned;
    } else {
      slug = (trimmedTitle ? slugify(trimmedTitle) : '') || collection.id;
    }

    if (isSlugTaken(site, slug)) {
      return { ok: false, reason: 'address-taken' };
    }

    const defaultListLayout = await getDefaultCollectionLayout(site);
    const layoutId = defaultListLayout?.id ?? 'list-view';

    const frontmatter: MarkdownFrontmatter = {
      title: resolvedTitle,
      layout: layoutId,
      published: false,
      layoutConfig: {
        collectionId: collection.id,
        layout: collection.defaultItemLayout,
      },
    };

    const filePath = `content/${slug}.md`;
    const rawContent = `---\n${yaml.dump(frontmatter)}---\n\n`;

    try {
      const saved = await get().addOrUpdateContentFile(siteId, filePath, rawContent);
      if (!saved) return { ok: false, reason: 'save-failed' };
    } catch (error) {
      console.error('[createCollectionPage] Failed to save collection page:', error);
      return { ok: false, reason: 'save-failed' };
    }

    return { ok: true, path: filePath, slug };
  },
});
