import { describe, expect, test } from 'vitest';
import type { LocalSiteData, ParsedMarkdownFile } from '@/core/types';
import { getExportPagePath, getItemUrl } from '../pagePaths';

const file = (path: string, slug: string, extra = {}): ParsedMarkdownFile => ({
  path,
  slug,
  frontmatter: { title: slug, layout: 'page', ...extra },
  content: '',
});

const home = file('content/home.md', 'home', { homepage: true });
const shelf = file('content/bookshelf.md', 'bookshelf');
const team = file('content/about/team.md', 'about/team');
const matilda = file('content/reviews/matilda.md', 'reviews/matilda');
const extra = file('content/reviews-archive/old.md', 'reviews-archive/old');

const site = {
  siteId: 's',
  manifest: {
    siteId: 's',
    generatorVersion: '1.0.0',
    title: 'S',
    description: '',
    theme: { name: 't', config: {} },
    structure: [],
    collections: [
      { id: 'reviews', name: 'Reviews', contentPath: 'content/reviews', defaultItemLayout: 'review' },
      { id: 'reviews-archive', name: 'Archive', contentPath: 'content/reviews-archive', defaultItemLayout: 'review' },
    ],
    collectionItems: [
      { collectionId: 'reviews', slug: 'matilda', path: matilda.path, title: 'Matilda', url: '' },
    ],
  },
  contentFiles: [home, shelf, team, matilda, extra],
} as unknown as LocalSiteData;

describe('getExportPagePath', () => {
  test.each([
    ['the homepage', home, undefined, 'index.html'],
    ['a page', shelf, undefined, 'bookshelf/index.html'],
    ['page 2 of a listing', shelf, 2, 'bookshelf/page/2/index.html'],
    ['a nested page', team, undefined, 'about/team/index.html'],
    ['a collection item', matilda, undefined, 'reviews/matilda/index.html'],
  ])('finds the exported file of %s', (_label, contentFile, pageNumber, expected) => {
    expect(getExportPagePath(site, contentFile, pageNumber)).toBe(expected);
  });
});

describe('getItemUrl', () => {
  const exporting = { siteRootPath: '/', isExport: true };

  test('is relative to the page showing the item in an export', () => {
    expect(getItemUrl(site, matilda, exporting, home)).toBe('./reviews/matilda/index.html');
    expect(getItemUrl(site, matilda, exporting, shelf, 2)).toBe('../../../reviews/matilda/index.html');
  });

  test('is rooted at the site root in a preview', () => {
    expect(getItemUrl(site, matilda, { siteRootPath: '/', isExport: false }, home)).toBe('/reviews/matilda');
  });

  test('does not mistake a collection whose folder starts with another one', () => {
    expect(getItemUrl(site, extra, exporting, home)).toBe('./reviews-archive/old/index.html');
  });
});
