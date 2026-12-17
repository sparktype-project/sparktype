import type { LocalSiteData, StructureNode } from '@/core/types';
import { getListingPages, getPageListing, isSlugTaken } from '../collectionPage.service';

const node = (path: string, title: string, extra: Partial<StructureNode> = {}): StructureNode => ({
  type: 'page',
  title,
  slug: path.replace(/^content\//, '').replace(/\.md$/, ''),
  path,
  ...extra,
});

const file = (path: string, frontmatter: Record<string, unknown>) => ({
  slug: path.replace(/^content\//, '').replace(/\.md$/, ''),
  path,
  content: '',
  frontmatter: { title: path, layout: 'page', ...frontmatter },
});

describe('getPageListing', () => {
  test('returns the collection id from layoutConfig', () => {
    expect(getPageListing({ layoutConfig: { collectionId: 'news', layout: 'list' } })).toEqual({
      collectionIds: ['news'],
    });
  });

  test('returns a legacy collection id string', () => {
    expect(getPageListing({ collection: 'news' })).toEqual({ collectionIds: ['news'] });
  });

  test('treats an old object collection form as a listing with no known id', () => {
    expect(getPageListing({ collection: { some: 'shape' } })).toEqual({ collectionIds: [] });
  });

  test('treats a half-set-up displayCollection page as a listing with no known id', () => {
    expect(getPageListing({ displayCollection: true })).toEqual({ collectionIds: [] });
  });

  test('reports the collection of a displayCollection page that has one', () => {
    expect(
      getPageListing({ displayCollection: true, layoutConfig: { collectionId: 'news', layout: 'list' } }),
    ).toEqual({ collectionIds: ['news'] });
  });

  test('returns null for an ordinary page', () => {
    expect(getPageListing({})).toBeNull();
    expect(getPageListing({ layoutConfig: { collectionId: '', layout: 'list' } })).toBeNull();
    expect(getPageListing({ displayCollection: false })).toBeNull();
  });

  test('de-duplicates the ids from both signals, keeping the collection first', () => {
    expect(
      getPageListing({ collection: 'a', layoutConfig: { collectionId: 'b', layout: 'list' } }),
    ).toEqual({ collectionIds: ['a', 'b'] });
    expect(
      getPageListing({ collection: 'a', layoutConfig: { collectionId: 'a', layout: 'list' } }),
    ).toEqual({ collectionIds: ['a'] });
  });
});

describe('getListingPages', () => {
  const site = {
    manifest: {
      siteId: 's1',
      structure: [
        node('content/home.md', 'Home'),
        node('content/our-news.md', 'Our news', {
          children: [node('content/nested.md', 'Nested')],
        }),
        node('content/news-2.md', 'News two'),
        node('content/events.md', 'Events'),
      ],
    },
    contentFiles: [
      file('content/home.md', {}),
      file('content/our-news.md', { layoutConfig: { collectionId: 'news', layout: 'list' } }),
      file('content/nested.md', { layoutConfig: { collectionId: 'news', layout: 'list' } }),
      file('content/news-2.md', { collection: 'news' }),
      file('content/events.md', { layoutConfig: { collectionId: 'events', layout: 'list' } }),
    ],
  } as unknown as LocalSiteData;

  test('returns every listing of the collection in tree order, including nested ones', () => {
    expect(getListingPages(site, 'news')).toEqual([
      { path: 'content/our-news.md', slug: 'our-news', title: 'Our news' },
      { path: 'content/nested.md', slug: 'nested', title: 'Nested' },
      { path: 'content/news-2.md', slug: 'news-2', title: 'News two' },
    ]);
  });

  test('returns nothing for a collection with no listings', () => {
    expect(getListingPages(site, 'missing')).toEqual([]);
  });
});

describe('isSlugTaken', () => {
  const site = {
    contentFiles: [
      file('content/news.md', {}),
      { ...file('content/posts/a.md', {}), slug: 'posts/a' },
    ],
  } as unknown as LocalSiteData;

  test('is true for a slug any content file has', () => {
    expect(isSlugTaken(site, 'news')).toBe(true);
    expect(isSlugTaken(site, 'posts/a')).toBe(true);
  });

  test('is false for a free slug or a site with no files', () => {
    expect(isSlugTaken(site, 'about')).toBe(false);
    expect(isSlugTaken({ contentFiles: undefined }, 'news')).toBe(false);
  });

  test('is true for an old collection page address even when no file has that slug', () => {
    const legacySite = {
      manifest: {
        siteId: 's1',
        structure: [
          {
            type: 'page',
            title: 'Blog',
            slug: 'blog',
            path: 'content/blog.md',
            children: [],
          },
        ],
        collections: [
          { id: 'news', name: 'News', contentPath: 'content/news', defaultItemLayout: 'post' },
        ],
      },
      contentFiles: [file('content/blog.md', { collection: 'news' })],
    } as unknown as LocalSiteData;

    expect(isSlugTaken(legacySite, 'news')).toBe(true);
    expect(isSlugTaken(legacySite, 'blog')).toBe(true);
    expect(isSlugTaken(legacySite, 'about')).toBe(false);
  });
});
