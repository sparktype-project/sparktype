import type { LocalSiteData, StructureNode } from '@/core/types';
import { getMovedAddress, getPageAddress } from '../pageAddress.service';

const node = (path: string, extra: Partial<StructureNode> = {}): StructureNode => ({
  type: 'page', title: path, slug: path.replace(/^content\//, '').replace(/\.md$/, ''), path, ...extra,
});
const file = (path: string, frontmatter: Record<string, unknown> = {}) => ({
  slug: path, path, content: '', frontmatter: { title: path, layout: 'page', ...frontmatter },
});

const structure: StructureNode[] = [
  node('content/index.md'),
  node('content/about.md', { children: [node('content/about/team.md')] }),
  node('content/our-news.md'),
  node('content/about/our-news.md'),
];
structure[1].children!.push(node('content/about/our-blog.md'));

const site = {
  siteId: 's',
  manifest: { siteId: 's', title: 'T', structure, collections: [{ id: 'news', name: 'News', contentPath: 'content/news', defaultItemLayout: 'post' }] },
  contentFiles: [
    file('content/index.md', { homepage: true }), file('content/about.md'), file('content/about/team.md'),
    file('content/our-news.md', { collection: 'news' }), file('content/about/our-blog.md', { collection: 'news' }),
  ],
} as unknown as LocalSiteData;

describe('getPageAddress', () => {
  test('a normal page is its path from the content folder', () => {
    expect(getPageAddress(structure[1], site)).toBe('/about');
    expect(getPageAddress(structure[1].children![0], site)).toBe('/about/team');
  });

  test('the homepage is the site root', () => {
    expect(getPageAddress(structure[0], site)).toBe('/');
  });

  test('a collection page is its collection id, wherever it sits and whatever it is called', () => {
    expect(getPageAddress(structure[2], site)).toBe('/news');
    expect(getPageAddress(structure[1].children![1], site)).toBe('/news');
  });
});

describe('getMovedAddress', () => {
  test('a normal page takes its new path', () => {
    expect(getMovedAddress(structure[1].children![0], node('content/team.md'), site)).toBe('/team');
  });

  test('a collection page keeps its collection address', () => {
    expect(getMovedAddress(structure[2], node('content/about/our-news.md'), site)).toBe('/news');
  });

  test('a page with the older object-style collection setting is a collection page only while its slug is the collection id', () => {
    const old = {
      ...site,
      contentFiles: [...site.contentFiles!, file('content/news.md', { collection: { sort: 'date' } })],
    } as unknown as LocalSiteData;
    const before = node('content/news.md');
    expect(getPageAddress(before, old)).toBe('/news');
    expect(getMovedAddress(before, node('content/about/news.md'), old)).toBe('/about/news');
  });
});
