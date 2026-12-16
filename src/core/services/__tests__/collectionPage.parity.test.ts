import type { LocalSiteData, ParsedMarkdownFile, StructureNode } from '@/core/types';
import { generateNavLinks } from '../navigationStructure.service';
import { getMenuRows } from '@/features/menus/menuTree';
import { shouldUseCollectionDisplayEditor } from '@/features/editor/utils/editorRoute';
import { getPageAddress } from '../pageAddress.service';
import type { CollectionContext } from '@/core/services/collectionContext.service';

const pageContext: CollectionContext = {
  isCollectionItem: false,
  contextType: 'page',
  displayName: 'Page',
  isNewFile: false,
};

const file = (path: string, slug: string, frontmatter: Record<string, unknown> = {}): ParsedMarkdownFile => ({
  path,
  slug,
  content: '',
  frontmatter: { title: slug, layout: 'page', ...frontmatter },
});

const node = (path: string, slug: string, children: StructureNode[] = []): StructureNode => ({
  type: 'page',
  title: slug,
  slug,
  path,
  navOrder: 1,
  children,
});

/**
 * Six pages, one per signal combination. The last five are listings; the first is an
 * ordinary page. Each has a child page so nav and menu behaviour can be compared.
 */
const pages = [
  { key: 'ordinary', path: 'content/about.md', slug: 'about' },
  { key: 'legacyString', path: 'content/our-posts.md', slug: 'our-posts' },
  { key: 'legacyObject', path: 'content/legacy-blog.md', slug: 'legacy-blog' },
  { key: 'displayAndLayout', path: 'content/updates.md', slug: 'updates' },
  { key: 'newListing', path: 'content/latest.md', slug: 'latest' },
  { key: 'halfSetUp', path: 'content/features.md', slug: 'features' },
] as const;

const frontmatterByKey: Record<(typeof pages)[number]['key'], Record<string, unknown>> = {
  ordinary: { layout: 'page' },
  legacyString: { layout: 'page', collection: 'posts' },
  legacyObject: { layout: 'page', collection: { type: 'posts' } },
  displayAndLayout: {
    layout: 'list',
    displayCollection: true,
    layoutConfig: { collectionId: 'posts', layout: 'post' },
  },
  newListing: { layout: 'list', layoutConfig: { collectionId: 'posts', layout: 'post' } },
  halfSetUp: { layout: 'page', displayCollection: true },
};

function buildSite(): LocalSiteData {
  const structure = pages.map((page) =>
    node(page.path, page.slug, [
      node(`content/${page.slug}/child.md`, `${page.slug}/child`),
    ]),
  );
  const contentFiles = [
    ...pages.map((page) => file(page.path, page.slug, frontmatterByKey[page.key])),
    ...pages.map((page) => file(`content/${page.slug}/child.md`, `${page.slug}/child`)),
  ];

  return {
    siteId: 's1',
    manifest: {
      siteId: 's1',
      generatorVersion: '1.0.0',
      title: 'Parity site',
      description: '',
      theme: { name: 'starter', config: {} },
      structure,
      collections: [
        { id: 'posts', name: 'Posts', contentPath: 'content/posts', defaultItemLayout: 'post' },
      ],
    },
    contentFiles,
  };
}

describe('listing parity across every signal', () => {
  const site = buildSite();
  const navLinks = generateNavLinks(site, 'content/index.md', {
    isExport: true,
    siteRootPath: '',
  });
  const rows = getMenuRows(site);

  test.each(pages.map((page) => [page.key, page] as const))(
    '%s is treated as a listing in nav, menu and editor',
    (key, page) => {
      const frontmatter = frontmatterByKey[key];
      const link = navLinks.find((item) => item.label === page.slug)!;
      const row = rows.find((item) => item.path === page.path)!;
      const isListing = key !== 'ordinary';

      expect(Boolean(link.children?.length)).toBe(!isListing);
      expect(row.isCollection).toBe(isListing);
      expect(shouldUseCollectionDisplayEditor(frontmatter as never, pageContext)).toBe(isListing);
    },
  );

  test('old pages keep the addresses they had before', () => {
    const byPath = (path: string) => site.manifest.structure.find((item) => item.path === path)!;
    // Recorded from the current code: a string collection keeps /<collection id>.
    expect(getPageAddress(byPath('content/our-posts.md'), site)).toBe('/posts');
    // The older object form matches by the page's slug; with no match it keeps its slug.
    expect(getPageAddress(byPath('content/legacy-blog.md'), site)).toBe('/legacy-blog');
  });
});
