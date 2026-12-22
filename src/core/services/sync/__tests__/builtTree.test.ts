/**
 * The built tree: the public snapshot mapped to a service tree, and the cheap public hash.
 *
 * The builder is real (only theme assets, merged theme config and image preprocessing are mocked,
 * as in the SEO output integration test), so the draft-filtering assertions exercise the actual
 * `createPublicSiteSnapshot` path. Drafts must never appear in the built tree.
 */
import type {
  LayoutManifest,
  LocalSiteData,
  ParsedMarkdownFile,
  ThemeManifest,
} from '@/core/types';
import { resetIndexedDbForTests } from '@/test/support/storage';

const themeState = vi.hoisted(() => ({ huge: false }));

const THEME_MANIFEST: ThemeManifest = {
  name: 'starter',
  version: '1.0.0',
  files: [{ path: 'base.hbs', type: 'base' }],
  layouts: ['page'],
  stylesheets: [],
};

const LAYOUT_MANIFESTS: Record<string, LayoutManifest> = {
  page: { id: 'page', name: 'Page', version: '1.0.0', layoutType: 'page', parentLayout: 'base', files: [] },
};

const THEME_FILES: Record<string, string> = {
  'base.hbs':
    '<!DOCTYPE html><html><head><title>{{pageTitle}}</title></head>' +
    '<body><header><nav>{{#each navLinks}}<a href="{{href}}">{{label}}</a>{{/each}}</nav></header>' +
    '{{{body}}}<footer>Footer</footer></body></html>',
  'layouts/page/index.hbs': '<main data-layout="page">{{{content}}}</main>',
};

function resolveThemeAsset(assetPath: string): string | null {
  if (assetPath === 'theme.json') return JSON.stringify(THEME_MANIFEST);
  return THEME_FILES[assetPath] ?? null;
}

vi.mock('@/core/services/config/theme.service', () => ({
  getMergedThemeDataForForm: async (_name: string, config: Record<string, unknown>) => ({
    schema: null,
    initialConfig: config,
  }),
}));

vi.mock('@/core/services/config/configHelpers.service', () => ({
  clearAssetContentCache: () => {},
  getAssetContent: async (_context: unknown, _assetType: string, _assetId: string, fileName: string) =>
    resolveThemeAsset(fileName),
  getThemeAssetContent: async (_context: unknown, _themeName: string, assetPath: string) =>
    resolveThemeAsset(assetPath),
  getJsonAsset: async (_context: unknown, assetType: string) => {
    if (assetType !== 'theme') return null;
    const files = themeState.huge
      ? [...THEME_MANIFEST.files, { path: 'huge.txt', type: 'asset' }]
      : THEME_MANIFEST.files;
    return { ...THEME_MANIFEST, files };
  },
  getLayoutManifest: async (_context: unknown, layoutId: string) =>
    LAYOUT_MANIFESTS[layoutId] ?? null,
  getAvailableLayouts: async () => Object.values(LAYOUT_MANIFESTS),
}));

vi.mock('@/core/services/images/imagePreprocessor.service', () => ({
  imagePreprocessor: {
    preprocessImages: async () => {},
    getProcessedImageUrl: () => null,
    getProcessedMarkdownImageUrl: () => null,
    getProcessedImages: () => new Map(),
  },
}));

import { buildPublicTree, publicSnapshotHash, treeIndexHash } from '../builtTree';
import { MAX_FILE_BYTES } from '../treeMapper';
import type { TreeIndex } from '../types';

const decoder = new TextDecoder();

function page(
  path: string,
  title: string,
  extra: Record<string, unknown> = {},
  content = `${title} body`,
): ParsedMarkdownFile {
  return {
    path,
    slug: path.replace(/^content\//, '').replace(/\.md$/, ''),
    frontmatter: { title, layout: 'page', ...extra },
    content,
  };
}

function createSite(files: ParsedMarkdownFile[]): LocalSiteData {
  return {
    siteId: 'built-tree-site',
    manifest: {
      siteId: 'built-tree-site',
      generatorVersion: '1.0.0',
      title: 'Built Tree Site',
      description: 'Built tree site',
      theme: { name: 'starter', config: {} },
      structure: files.map((file, index) => ({
        type: 'page' as const,
        title: String(file.frontmatter.title),
        slug: file.slug,
        path: file.path,
        navOrder: index + 1,
      })),
    },
    contentFiles: files,
    themeFiles: [],
    layoutFiles: [],
    dataFiles: {},
  };
}

function bodyOf(built: Map<string, Uint8Array>, path: string): string {
  const bytes = built.get(path);
  if (!bytes) throw new Error(`No built file at ${path}`);
  return decoder.decode(bytes);
}

describe('buildPublicTree', () => {
  beforeAll(async () => {
    await resetIndexedDbForTests();
  });

  afterEach(() => {
    themeState.huge = false;
  });

  test('uploads _headers like any other built file', async () => {
    const { snapshot, skipped } = await buildPublicTree(
      createSite([page('content/home.md', 'Home', { homepage: true }, 'Body')]),
    );

    expect(skipped).toEqual([]);
    expect(bodyOf(snapshot.files, '_headers')).toBe('/_site/*\n  Access-Control-Allow-Origin: *\n');
  });

  test('keeps the published page output and omits the draft page entirely', async () => {
    const site = createSite([
      page('content/home.md', 'Home', { homepage: true }, 'PUBLIC-MARKER body'),
      page('content/draft.md', 'Draft', { published: false }, 'DRAFT-SECRET-MARKER body'),
    ]);

    const { snapshot, treeHash, skipped } = await buildPublicTree(site);

    expect(skipped).toEqual([]);
    expect(snapshot.index['index.html']).toBeDefined();
    expect(bodyOf(snapshot.files, 'index.html')).toContain('PUBLIC-MARKER');
    expect(snapshot.index['draft/index.html']).toBeUndefined();

    for (const bytes of snapshot.files.values()) {
      expect(decoder.decode(bytes)).not.toContain('DRAFT-SECRET-MARKER');
    }

    expect(treeHash).toBe(await treeIndexHash(snapshot.index));
  });

  test('reports a built file over the limit in skipped and leaves it out', async () => {
    themeState.huge = true;
    THEME_FILES['huge.txt'] = 'x'.repeat(MAX_FILE_BYTES + 1);
    const site = createSite([page('content/home.md', 'Home', { homepage: true }, 'Home body')]);

    try {
      const { snapshot, skipped } = await buildPublicTree(site);

      expect(skipped).toEqual([
        { path: '_site/themes/starter/huge.txt', reason: 'too_large', size: MAX_FILE_BYTES + 1 },
      ]);
      expect(snapshot.index['_site/themes/starter/huge.txt']).toBeUndefined();
      expect(snapshot.index['index.html']).toBeDefined();
    } finally {
      delete THEME_FILES['huge.txt'];
    }
  });

  test('strips auth, image provider configuration and secrets from every built file', async () => {
    const site = createSite([page('content/home.md', 'Home', { homepage: true }, 'Home body')]);
    site.manifest.auth = {
      publicKey: 'AUTH-PUBLIC-KEY-MARKER',
      credentialId: 'AUTH-CREDENTIAL-MARKER',
      requiresAuth: true,
      registeredAt: '2026-12-01T00:00:00Z',
    };
    site.manifest.publishingConfig = {
      provider: 'github',
      github: { owner: 'PUBLISHING-OWNER-MARKER', repo: 'PUBLISHING-REPO-MARKER' },
    };
    site.manifest.settings = {
      imageService: 'cloudinary',
      imageProviders: {
        cloudinary: {
          cloudName: 'PROVIDER-CLOUD-MARKER',
          apiKey: 'PROVIDER-KEY-MARKER',
        },
      },
    };
    site.secrets = {
      publishing: { netlify: { apiToken: 'SECRET-TOKEN-MARKER' } },
    } as never;

    const first = await buildPublicTree(site);
    const markers = [
      'AUTH-PUBLIC-KEY-MARKER',
      'AUTH-CREDENTIAL-MARKER',
      'PUBLISHING-OWNER-MARKER',
      'PUBLISHING-REPO-MARKER',
      'PROVIDER-CLOUD-MARKER',
      'PROVIDER-KEY-MARKER',
      'SECRET-TOKEN-MARKER',
    ];

    for (const [path, bytes] of first.snapshot.files) {
      const text = decoder.decode(bytes);
      for (const marker of markers) {
        expect(text, `${path} contains ${marker}`).not.toContain(marker);
      }
    }

    const manifest = JSON.parse(bodyOf(first.snapshot.files, '_site/manifest.json'));
    expect(manifest.title).toBe('Built Tree Site');
    expect(manifest.structure).toEqual(site.manifest.structure);
    expect(manifest.auth).toBeUndefined();
    expect(manifest.publishingConfig).toBeUndefined();
    expect(manifest.settings?.imageProviders).toBeUndefined();
    expect(manifest.settings?.imageService).toBe('cloudinary');

    const media = JSON.parse(bodyOf(first.snapshot.files, '_site/data/media.json'));
    expect(media.providerId).toBe('cloudinary');
    expect(media.providers).toBeUndefined();

    const second = await buildPublicTree(site);
    expect(second.treeHash).toBe(first.treeHash);
  });

  test('treeHash is stable for the same input and changes when a file changes', async () => {
    const site = createSite([page('content/home.md', 'Home', { homepage: true }, 'First body')]);

    const first = await buildPublicTree(site);
    const second = await buildPublicTree(site);
    expect(second.treeHash).toBe(first.treeHash);

    site.contentFiles![0].content = 'Second body';
    const third = await buildPublicTree(site);
    expect(third.treeHash).not.toBe(first.treeHash);
  });
});

describe('publicSnapshotHash', () => {
  function siteWithDraft(): LocalSiteData {
    return createSite([
      page('content/home.md', 'Home', { homepage: true }, 'Home body'),
      page('content/draft.md', 'Draft', { published: false }, 'Draft body'),
    ]);
  }

  const IMAGE_INDEX: TreeIndex = { 'images/assets/originals/hero.png': { hash: 'aa11', size: 12 } };

  test('ignores a draft body or frontmatter change', async () => {
    const site = siteWithDraft();
    const base = await publicSnapshotHash(site, IMAGE_INDEX);

    const draft = site.contentFiles!.find((file) => file.path === 'content/draft.md')!;
    draft.content = 'Draft body edited';

    expect(await publicSnapshotHash(site, IMAGE_INDEX)).toBe(base);

    draft.frontmatter.title = 'Draft title edited';
    expect(await publicSnapshotHash(site, IMAGE_INDEX)).toBe(base);
  });

  test('changes when a published page changes', async () => {
    const site = siteWithDraft();
    const base = await publicSnapshotHash(site, IMAGE_INDEX);

    site.contentFiles!.find((file) => file.path === 'content/home.md')!.content = 'Home edited';

    expect(await publicSnapshotHash(site, IMAGE_INDEX)).not.toBe(base);
  });

  test('changes when a page is published or unpublished', async () => {
    const site = siteWithDraft();
    const draft = site.contentFiles!.find((file) => file.path === 'content/draft.md')!;
    const base = await publicSnapshotHash(site, IMAGE_INDEX);

    draft.frontmatter.published = true;
    const published = await publicSnapshotHash(site, IMAGE_INDEX);
    expect(published).not.toBe(base);

    draft.frontmatter.published = false;
    expect(await publicSnapshotHash(site, IMAGE_INDEX)).toBe(base);
  });

  test('changes when an images/ entry changes', async () => {
    const site = siteWithDraft();
    const base = await publicSnapshotHash(site, IMAGE_INDEX);

    expect(
      await publicSnapshotHash(site, {
        'images/assets/originals/hero.png': { hash: 'bb22', size: 34 },
      }),
    ).not.toBe(base);
  });

  function siteWithCustomThemes(activeTheme: string): LocalSiteData {
    const site = siteWithDraft();
    site.manifest.theme = { name: activeTheme, config: {} };
    site.customThemes = {
      editorial: {
        'theme.json': '{"name":"editorial","version":"1"}',
        'layouts/page/index.hbs': '<main class="active">{{{content}}}</main>',
      },
      other: {
        'theme.json': '{"name":"other","version":"1"}',
      },
    };
    return site;
  }

  test('changes when a file of the active uploaded theme changes', async () => {
    const site = siteWithCustomThemes('editorial');
    const base = await publicSnapshotHash(site, IMAGE_INDEX);

    site.customThemes!.editorial['layouts/page/index.hbs'] =
      '<main class="active edited">{{{content}}}</main>';

    expect(await publicSnapshotHash(site, IMAGE_INDEX)).not.toBe(base);
  });

  test('ignores a change to an uploaded theme that is not active', async () => {
    const site = siteWithCustomThemes('editorial');
    const base = await publicSnapshotHash(site, IMAGE_INDEX);

    site.customThemes!.other['theme.json'] = '{"name":"other","version":"2"}';
    site.customThemes!.newTheme = { 'theme.json': '{"name":"new"}' };

    expect(await publicSnapshotHash(site, IMAGE_INDEX)).toBe(base);
  });

  test('changes when the active theme itself changes', async () => {
    const site = siteWithCustomThemes('editorial');
    const base = await publicSnapshotHash(site, IMAGE_INDEX);

    site.manifest.theme = { name: 'other', config: {} };
    expect(await publicSnapshotHash(site, IMAGE_INDEX)).not.toBe(base);
  });
});
