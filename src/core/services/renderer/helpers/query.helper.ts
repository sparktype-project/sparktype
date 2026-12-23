// src/core/services/theme-engine/helpers/query.helper.ts
import Handlebars from 'handlebars';
import type { ParsedMarkdownFile } from '@/core/types';
import type { SparktypeHelper } from './types';
import { getCollection, getCollectionContent } from '@/core/services/collections.service';
import { sortContentItems } from '@/core/services/contentSorting.service';
import { getItemUrl } from '../pagePaths';
import type { RenderOptions } from '../render.types';

interface QueryRootContext {
  contentFile?: ParsedMarkdownFile;
  options?: RenderOptions;
  pageNumber?: number;
}

// The helper factory receives the full siteData object, which it can use.
export const queryHelper: SparktypeHelper = (siteData) => ({
  /**
   * Fetches, filters, and sorts a list of content items from a collection.
   * The resulting array is made available to the inner block of the helper. Each item has a `url`.
   *
   * @example
   * {{#query source_collection="blog" limit=5}}
   *   {{#each this}} <a href="{{url}}">{{frontmatter.title}}</a> {{/each}}
   * {{/query}}
   *
   * The block-parameter form (`as |posts|`) is not supported: rendering it throws, because the
   * helper exposes the items through the block's context and does not pass `blockParams`.
   */
  // --- FIX: The function signature now correctly matches SparktypeHelperFunction ---
  // The 'this' context is now 'unknown' and is not used.
  query: function(this: unknown, ...args: unknown[]): string {
    const options = args[args.length - 1] as Handlebars.HelperOptions;
    const config = options.hash;

    const sourceCollectionSlug = config.source_collection;
    if (!sourceCollectionSlug || typeof sourceCollectionSlug !== 'string') {
      console.warn("Query helper called without a valid 'source_collection' string.");
      return options.inverse ? options.inverse(this) : '';
    }

    // A collection by its ID; otherwise the pages under a page with that address.
    const childPaths = new Set(
      siteData.manifest.structure.find((node) => node.slug === sourceCollectionSlug)?.children?.map((child) => child.path),
    );
    const isCollection = getCollection(siteData.manifest, sourceCollectionSlug) !== null;
    if (!isCollection && childPaths.size === 0) {
      console.warn(`Query could not find collection with slug: "${sourceCollectionSlug}"`);
      return options.inverse ? options.inverse(this) : '';
    }

    // No `published` filter here. Publication filtering happens once, when a build derives its
    // public snapshot (`builder/publication.ts`), so preview — which renders live site data —
    // shows a writer their drafts, and export never sees them. `render_collection` follows the
    // same rule, keeping both listing paths consistent.
    let items = isCollection
      ? getCollectionContent(siteData, sourceCollectionSlug)
      : (siteData.contentFiles ?? []).filter(f => childPaths.has(f.path));

    // Use centralized sorting logic
    const sortBy = config.sort_by || 'date';
    const sortOrder = config.sort_order || 'desc';
    items = sortContentItems(items, { sortBy, sortOrder });

    if (config.limit) {
      const limit = parseInt(config.limit, 10);
      if (!isNaN(limit)) {
        items = items.slice(0, limit);
      }
    }

    // Links need the page being rendered, which the root context carries.
    const root = options.data?.root as QueryRootContext | undefined;
    const { contentFile, options: renderOptions } = root ?? {};
    if (isCollection && contentFile && renderOptions) {
      items = items.map((item) => ({
        ...item,
        url: getItemUrl(siteData, item, renderOptions, contentFile, root?.pageNumber),
      }));
    }

    // Render the inner block, passing the queried items as a block parameter.
    if (options.data && options.fn) {
        const data = Handlebars.createFrame(options.data);
        const blockParamName = options.data.blockParams?.[0];
        if (blockParamName) {
            data[blockParamName] = items;
        }
        return options.fn(items, { data });
    }
    
    return options.fn(items);
  }
});