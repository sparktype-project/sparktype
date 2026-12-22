import { createSiteFixture } from '@/test/support/siteFixtures';
import { sha256Hex } from '@/core/services/sync/hash';
import type { LocalSiteData, Manifest } from '@/core/types';
import {
  MAX_FILE_BYTES,
  normalizeTreePath,
  siteToSourceTree,
  sourceTreeToSite,
} from '@/core/services/sync/treeMapper';

const encoder = new TextEncoder();
const decoder = new TextDecoder();

function bytes(text: string): Uint8Array {
  return encoder.encode(text);
}

function text(value: Uint8Array): string {
  return decoder.decode(value);
}

async function blobBytes(blob: Blob): Promise<Uint8Array> {
  return new Uint8Array(await blob.arrayBuffer());
}

function binaryBlob(fill: number, length = 96): Blob {
  const data = new Uint8Array(length);
  for (let index = 0; index < data.length; index += 1) {
    data[index] = (index + fill) % 256;
  }
  return new Blob([data], { type: 'image/png' });
}

const IMAGES = {
  'assets/originals/hero.png': binaryBlob(3),
  'assets/originals/logo.png': binaryBlob(200),
};

function buildRichSite(): LocalSiteData {
  const base = createSiteFixture('collectionSite');

  const site: LocalSiteData = {
    ...base,
    contentFiles: [
      {
        path: 'content/home.md',
        slug: 'home',
        frontmatter: {
          title: 'Home',
          layout: 'page',
          homepage: true,
          date: new Date('2025-01-10T09:30:00.000Z'),
          draft: false,
          priority: 3,
          seo: { description: 'A nested description', keywords: ['one', 'two'] },
          authors: [{ name: 'Ada', role: 'editor' }],
          tags: { topic: ['sync', 'storage'] },
        },
        content: '# Hello\n\nThe **body** stays put.',
      },
      {
        path: 'content/posts/launch-day.md',
        slug: 'posts/launch-day',
        frontmatter: {
          title: 'Launch Day',
          layout: 'post',
          date: '2025-02-01',
          published: true,
          image: { src: 'assets/originals/hero.png', alt: 'Hero' },
        },
        content: 'A collection item body.\n\nWith a second paragraph.',
      },
    ],
    layoutFiles: [
      {
        path: 'layouts/editorial-post/layout.json',
        content: JSON.stringify({ files: ['index.hbs'] }),
      },
      { path: 'layouts/editorial-post/index.hbs', content: '<article>{{{content}}}</article>' },
    ],
    dataFiles: {
      'data/media.json': JSON.stringify({ version: 1, images: {} }),
      'data/categories.json': '["news","essays"]',
    },
  };

  return site;
}

describe('siteToSourceTree and sourceTreeToSite', () => {
  it('round trips content, layouts, themes, data and image bytes', async () => {
    const site = buildRichSite();

    const { snapshot, skipped } = await siteToSourceTree(site, IMAGES);
    expect(skipped).toEqual([]);

    expect([...snapshot.files.keys()].sort()).toEqual(
      [
        'manifest.json',
        'content/home.md',
        'content/posts/launch-day.md',
        'layouts/editorial-post/layout.json',
        'layouts/editorial-post/index.hbs',
        'themes/starter/theme.json',
        'themes/starter/base.hbs',
        'themes/starter/layouts/page/index.hbs',
        'themes/starter/layouts/listing/index.hbs',
        'themes/starter/layouts/post/index.hbs',
        'data/categories.json',
        'data/media.json',
        'images/assets/originals/hero.png',
        'images/assets/originals/logo.png',
      ].sort()
    );

    const roundTripped = sourceTreeToSite(snapshot.files);

    expect(roundTripped.site).toEqual(site);
    expect(roundTripped.site).not.toHaveProperty('secrets');
    expect(Object.keys(roundTripped.images).sort()).toEqual(Object.keys(IMAGES).sort());
    for (const [path, blob] of Object.entries(IMAGES)) {
      expect(roundTripped.images[path]).toEqual(await blobBytes(blob));
    }
  });

  it('preserves non-trivial frontmatter types and field order', async () => {
    const site = buildRichSite();
    const { snapshot } = await siteToSourceTree(site, {});
    const raw = text(snapshot.files.get('content/home.md')!);

    // Field order is the object's insertion order, not alphabetical.
    expect(raw.indexOf('title:')).toBeLessThan(raw.indexOf('layout:'));
    expect(raw.indexOf('layout:')).toBeLessThan(raw.indexOf('homepage:'));
    expect(raw.indexOf('homepage:')).toBeLessThan(raw.indexOf('date:'));
    expect(raw.indexOf('date:')).toBeLessThan(raw.indexOf('draft:'));
    expect(raw.indexOf('draft:')).toBeLessThan(raw.indexOf('priority:'));
    expect(raw.indexOf('priority:')).toBeLessThan(raw.indexOf('seo:'));
    expect(raw.indexOf('seo:')).toBeLessThan(raw.indexOf('authors:'));

    const roundTripped = sourceTreeToSite(snapshot.files);
    const home = roundTripped.site.contentFiles?.find((file) => file.path === 'content/home.md');

    expect(home?.frontmatter.date).toBeInstanceOf(Date);
    expect(home?.frontmatter.date).toEqual(new Date('2025-01-10T09:30:00.000Z'));
    expect(home?.frontmatter.draft).toBe(false);
    expect(home?.frontmatter.priority).toBe(3);
    expect(home?.frontmatter.seo).toEqual({
      description: 'A nested description',
      keywords: ['one', 'two'],
    });
    expect(home?.frontmatter.authors).toEqual([{ name: 'Ada', role: 'editor' }]);
    expect(home?.frontmatter.tags).toEqual({ topic: ['sync', 'storage'] });
    expect(home?.content).toBe('# Hello\n\nThe **body** stays put.');
  });

  it('keeps content paths and derives the slug from the path', async () => {
    const site = buildRichSite();
    const { snapshot } = await siteToSourceTree(site, {});
    const roundTripped = sourceTreeToSite(snapshot.files);

    const item = roundTripped.site.contentFiles?.find(
      (file) => file.path === 'content/posts/launch-day.md'
    );
    expect(item?.slug).toBe('posts/launch-day');
  });

  it('sorts manifest.json keys at every level so identical manifests hash identically', async () => {
    const site = buildRichSite();
    const first = await siteToSourceTree(site, {});
    const second = await siteToSourceTree(site, {});

    const firstManifest = text(first.snapshot.files.get('manifest.json')!);
    const secondManifest = text(second.snapshot.files.get('manifest.json')!);
    expect(firstManifest).toBe(secondManifest);

    const parsed = JSON.parse(firstManifest) as Manifest & Record<string, unknown>;
    const rootKeys = Object.keys(parsed);
    expect(rootKeys).toEqual([...rootKeys].sort());
    const settingsKeys = Object.keys(parsed.settings ?? {});
    expect(settingsKeys).toEqual([...settingsKeys].sort());
    const themeKeys = Object.keys(parsed.theme);
    expect(themeKeys).toEqual([...themeKeys].sort());

    expect(first.snapshot.index['manifest.json'].hash).toBe(
      second.snapshot.index['manifest.json'].hash
    );
    expect(first.snapshot.index).toEqual(second.snapshot.index);
  });

  it('records the hash and size of every entry', async () => {
    const site = buildRichSite();
    const { snapshot } = await siteToSourceTree(site, IMAGES);

    for (const [path, body] of snapshot.files) {
      expect(snapshot.index[path]).toEqual({
        hash: await sha256Hex(body),
        size: body.length,
      });
    }
  });

  it('strips secrets, manifest auth and image provider settings (Review Focus 5)', async () => {
    const marker = 'SECRET-MARKER-7f3a9c';
    const site = createSiteFixture('basicSite');
    site.secrets = {
      cloudinary: { uploadPreset: marker },
      publishing: { netlify: { apiToken: marker } },
    };
    site.manifest.auth = {
      publicKey: marker,
      credentialId: marker,
      requiresAuth: true,
      registeredAt: '2025-01-01T00:00:00.000Z',
    };
    site.manifest.settings = {
      imageService: 'local',
      imageProviders: { cloudinary: { cloudName: marker, apiKey: marker } },
    };

    const { snapshot } = await siteToSourceTree(site, {});

    for (const body of snapshot.files.values()) {
      expect(text(body)).not.toContain(marker);
    }

    const manifest = JSON.parse(text(snapshot.files.get('manifest.json')!));
    expect(manifest).not.toHaveProperty('auth');
    expect(manifest.settings).not.toHaveProperty('imageProviders');
    expect(manifest.settings.imageService).toBe('local');
    expect(site.secrets.cloudinary?.uploadPreset).toBe(marker);
  });

  it('keeps the previous device auth and image providers when a previous site is given', async () => {
    const site = createSiteFixture('basicSite');
    site.manifest.auth = {
      publicKey: 'local-public-key',
      credentialId: 'local-credential',
      requiresAuth: true,
      registeredAt: '2025-01-01T00:00:00.000Z',
    };
    site.manifest.settings = {
      imageService: 'local',
      imageProviders: { cloudinary: { cloudName: 'local-cloud' } },
    };

    const { snapshot } = await siteToSourceTree(site, {});
    const { site: rebuilt } = sourceTreeToSite(snapshot.files, site);

    expect(rebuilt.manifest.auth).toEqual(site.manifest.auth);
    expect(rebuilt.manifest.settings?.imageProviders).toEqual({
      cloudinary: { cloudName: 'local-cloud' },
    });
    expect(rebuilt.manifest.settings?.imageService).toBe('local');
  });

  it('leaves auth and image providers absent without a previous site', async () => {
    const site = createSiteFixture('basicSite');
    site.manifest.auth = {
      publicKey: 'local-public-key',
      credentialId: 'local-credential',
      requiresAuth: true,
      registeredAt: '2025-01-01T00:00:00.000Z',
    };
    site.manifest.settings = { imageProviders: { cloudinary: { cloudName: 'local-cloud' } } };

    const { snapshot } = await siteToSourceTree(site, {});
    const { site: rebuilt } = sourceTreeToSite(snapshot.files);

    expect(rebuilt.manifest.auth).toBeUndefined();
    expect(rebuilt.manifest.settings?.imageProviders).toBeUndefined();
  });

  it('keeps the linked local site id and ignores a different siteId in the pulled manifest.json', async () => {
    const pulled = createSiteFixture('collectionSite', { siteId: 'remote-site-id' });
    const previous = createSiteFixture('basicSite', { siteId: 'local-site-id' });

    const { snapshot } = await siteToSourceTree(pulled, {});
    const { site } = sourceTreeToSite(snapshot.files, previous);

    expect(site.siteId).toBe('local-site-id');
    expect(site.manifest.siteId).toBe('local-site-id');
    expect(site.manifest.title).toBe(pulled.manifest.title);
  });

  it('uses the linked local site id even when the pulled manifest has no siteId', async () => {
    const pulled = createSiteFixture('basicSite', { siteId: 'remote-site-id' });
    const previous = createSiteFixture('basicSite', { siteId: 'local-site-id' });
    const { snapshot } = await siteToSourceTree(pulled, {});
    const files = new Map(snapshot.files);
    const manifest = JSON.parse(text(files.get('manifest.json')!));
    delete manifest.siteId;
    files.set('manifest.json', bytes(JSON.stringify(manifest)));

    const { site } = sourceTreeToSite(files, previous);

    expect(site.siteId).toBe('local-site-id');
    expect(site.manifest.siteId).toBe('local-site-id');
  });

  it('strips manifest publishingConfig from the source tree', async () => {
    const marker = 'PUBLISHING-MARKER-5b1e';
    const site = createSiteFixture('basicSite');
    site.manifest.publishingConfig = {
      provider: 'github',
      github: { owner: marker, repo: marker },
    };

    const { snapshot } = await siteToSourceTree(site, {});

    for (const body of snapshot.files.values()) {
      expect(text(body)).not.toContain(marker);
    }

    const manifest = JSON.parse(text(snapshot.files.get('manifest.json')!));
    expect(manifest).not.toHaveProperty('publishingConfig');
  });

  it('keeps the previous device publishingConfig and ignores one in a pulled tree', async () => {
    const site = createSiteFixture('basicSite');
    site.manifest.publishingConfig = {
      provider: 'github',
      github: { owner: 'device-owner', repo: 'device-repo' },
    };

    const { snapshot } = await siteToSourceTree(site, {});
    const { site: rebuilt } = sourceTreeToSite(snapshot.files, site);
    expect(rebuilt.manifest.publishingConfig).toEqual(site.manifest.publishingConfig);

    const files = new Map(snapshot.files);
    const manifest = JSON.parse(text(files.get('manifest.json')!));
    manifest.publishingConfig = { provider: 'netlify', netlify: { siteId: 'pulled-target' } };
    files.set('manifest.json', bytes(JSON.stringify(manifest)));

    const { site: fromPulled } = sourceTreeToSite(files, site);
    expect(fromPulled.manifest.publishingConfig).toEqual(site.manifest.publishingConfig);
  });

  it('leaves publishingConfig absent on a first open, even when the tree carries one', async () => {
    const site = createSiteFixture('basicSite');
    const { snapshot } = await siteToSourceTree(site, {});
    const files = new Map(snapshot.files);
    const manifest = JSON.parse(text(files.get('manifest.json')!));
    manifest.publishingConfig = { provider: 'netlify', netlify: { siteId: 'pulled-target' } };
    files.set('manifest.json', bytes(JSON.stringify(manifest)));

    const { site: opened } = sourceTreeToSite(files);

    expect(opened.manifest.publishingConfig).toBeUndefined();
  });

  it('throws a clear error when manifest.json is missing or invalid', async () => {
    const site = createSiteFixture('basicSite');
    const { snapshot } = await siteToSourceTree(site, {});

    const withoutManifest = new Map(snapshot.files);
    withoutManifest.delete('manifest.json');
    expect(() => sourceTreeToSite(withoutManifest)).toThrow(/manifest\.json/);

    const invalid = new Map(snapshot.files);
    invalid.set('manifest.json', bytes('{ not json'));
    expect(() => sourceTreeToSite(invalid)).toThrow(/manifest\.json/);

    const missingSiteId = new Map(snapshot.files);
    missingSiteId.set('manifest.json', bytes(JSON.stringify({ title: 'No id' })));
    expect(() => sourceTreeToSite(missingSiteId)).toThrow(/siteId/);
  });

  it('skips a file over MAX_FILE_BYTES and keeps the rest of the tree (Review Focus 1)', async () => {
    const site = createSiteFixture('basicSite');
    const oversizedPath = 'images/assets/originals/huge.png';
    const images = {
      'assets/originals/huge.png': new Blob([new Uint8Array(MAX_FILE_BYTES + 1)]),
    };

    const { snapshot, skipped } = await siteToSourceTree(site, images);

    expect(skipped).toEqual([
      {
        path: oversizedPath,
        reason: 'too_large',
        size: MAX_FILE_BYTES + 1,
        origin: { kind: 'image', key: 'assets/originals/huge.png' },
      },
    ]);
    expect(snapshot.files.has(oversizedPath)).toBe(false);
    expect(snapshot.index[oversizedPath]).toBeUndefined();
    expect(snapshot.files.has('content/home.md')).toBe(true);
    expect(snapshot.files.has('manifest.json')).toBe(true);
  });

  it('accepts a file of exactly MAX_FILE_BYTES', async () => {
    const site = createSiteFixture('basicSite');
    const images = { 'assets/originals/limit.png': new Blob([new Uint8Array(MAX_FILE_BYTES)]) };

    const { snapshot, skipped } = await siteToSourceTree(site, images);

    expect(skipped).toEqual([]);
    expect(snapshot.index['images/assets/originals/limit.png'].size).toBe(MAX_FILE_BYTES);
  });

  it('skips invalid paths without stopping the rest of the tree', async () => {
    const site = createSiteFixture('basicSite');
    site.contentFiles = [
      ...(site.contentFiles ?? []),
      {
        path: 'content/bad\u0000name.md',
        slug: 'bad',
        frontmatter: { title: 'Bad', layout: 'page' },
        content: 'bad',
      },
    ];

    const { snapshot, skipped } = await siteToSourceTree(site, {});

    expect(skipped).toContainEqual({
      path: 'content/bad\u0000name.md',
      reason: 'invalid_path',
      origin: { kind: 'content', key: 'content/bad\u0000name.md' },
    });
    expect([...snapshot.files.keys()].some((path) => path.includes('\u0000'))).toBe(false);
    expect(snapshot.files.has('content/home.md')).toBe(true);
  });

  it('records where every skipped file came from, including data files', async () => {
    const site = createSiteFixture('basicSite');
    site.dataFiles = { 'data/bad\u0000file.json': '{"bad":true}' };
    site.layoutFiles = [{ path: 'layouts/bad\u0000layout.hbs', content: '<div></div>' }];
    site.themeFiles = [{ path: 'themes/bad\u0000theme.css', content: 'body{}' }];

    const { skipped } = await siteToSourceTree(site, {});

    expect(skipped).toEqual(
      expect.arrayContaining([
        {
          path: 'data/bad\u0000file.json',
          reason: 'invalid_path',
          origin: { kind: 'data', key: 'data/bad\u0000file.json' },
        },
        {
          path: 'layouts/bad\u0000layout.hbs',
          reason: 'invalid_path',
          origin: { kind: 'layout', key: 'layouts/bad\u0000layout.hbs' },
        },
        {
          path: 'themes/bad\u0000theme.css',
          reason: 'invalid_path',
          origin: { kind: 'theme', key: 'themes/bad\u0000theme.css' },
        },
      ]),
    );
  });

  it('maps Windows line endings and a trailing newline stably', async () => {
    const site = createSiteFixture('basicSite');
    site.contentFiles = [
      {
        path: 'content/windows.md',
        slug: 'windows',
        frontmatter: { title: 'Windows', layout: 'page' },
        content: 'First line\r\nSecond line\r\n',
      },
    ];

    const first = await siteToSourceTree(site, {});
    const raw = text(first.snapshot.files.get('content/windows.md')!);

    // Internal CRLF is preserved; the trailing newline is dropped by the parser's trim,
    // so the mapper applies the same trim to stay stable.
    expect(raw).toContain('First line\r\nSecond line');
    expect(raw.endsWith('Second line')).toBe(true);

    const rebuilt = sourceTreeToSite(first.snapshot.files);
    expect(rebuilt.site.contentFiles?.[0].content).toBe('First line\r\nSecond line');

    const second = await siteToSourceTree(rebuilt.site, {});
    expect(second.snapshot.index['content/windows.md'].hash).toBe(
      first.snapshot.index['content/windows.md'].hash
    );
  });
});

describe('custom (uploaded) themes', () => {
  const FONT_BYTES = new Uint8Array([0, 1, 2, 250, 251, 252, 0, 255, 128, 7]);
  const IMAGE_BYTES = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13]);

  function siteWithThemes(): LocalSiteData {
    const site = createSiteFixture('customThemeSite', { siteId: 'theme-site' });

    return {
      ...site,
      customThemes: {
        editorial: {
          'theme.json': JSON.stringify({ name: 'editorial', version: '1.0.0' }),
          'layouts/page/index.hbs': '<main>{{{content}}}</main>',
          'styles/café.css': '/* Thème — accents: é, ü, ☕ */\nbody { color: #0f766e; }',
          'fonts/display.woff2': new Blob([FONT_BYTES], { type: 'font/woff2' }),
          'images/hero.png': new Blob([IMAGE_BYTES], { type: 'image/png' }),
        },
      },
    };
  }

  it('round trips text, non-ASCII text and binary theme files byte for byte', async () => {
    const site = siteWithThemes();
    const { snapshot, skipped } = await siteToSourceTree(site, {});

    expect(skipped).toEqual([]);
    expect(
      [...snapshot.files.keys()].filter((path) => path.startsWith('custom-themes/')).sort(),
    ).toEqual(
      [
        'custom-themes/editorial/fonts/display.woff2',
        'custom-themes/editorial/images/hero.png',
        'custom-themes/editorial/layouts/page/index.hbs',
        'custom-themes/editorial/styles/café.css',
        'custom-themes/editorial/theme.json',
      ].sort(),
    );

    const { site: rebuilt } = sourceTreeToSite(snapshot.files);
    const themes = rebuilt.customThemes ?? {};

    expect(Object.keys(themes)).toEqual(['editorial']);
    expect(themes.editorial['theme.json']).toBe(site.customThemes!.editorial['theme.json']);
    expect(themes.editorial['layouts/page/index.hbs']).toBe(
      '<main>{{{content}}}</main>',
    );
    expect(themes.editorial['styles/café.css']).toBe(
      '/* Thème — accents: é, ü, ☕ */\nbody { color: #0f766e; }',
    );

    const font = themes.editorial['fonts/display.woff2'];
    expect(font).toBeInstanceOf(Blob);
    expect(await blobBytes(font as Blob)).toEqual(FONT_BYTES);

    const image = themes.editorial['images/hero.png'];
    expect(image).toBeInstanceOf(Blob);
    expect(await blobBytes(image as Blob)).toEqual(IMAGE_BYTES);
  });

  it('keeps custom themes separate from the themes/ tree files', async () => {
    const site = siteWithThemes();
    const { snapshot } = await siteToSourceTree(site, {});

    // The fixture's own `themes/` files are still mapped under their existing prefix.
    expect(snapshot.files.has('themes/editorial/theme.json')).toBe(true);
    expect(snapshot.files.has('custom-themes/editorial/theme.json')).toBe(true);
    expect([...snapshot.files.keys()].filter((path) => path.startsWith('custom-themes/'))).toHaveLength(5);
  });

  it('reports over-limit and invalid custom theme files with their origin', async () => {
    const site = createSiteFixture('basicSite', { siteId: 'theme-skip-site' });
    site.customThemes = {
      broken: {
        'bad\u0000name.css': 'body{}',
        'huge.png': new Blob([new Uint8Array(MAX_FILE_BYTES + 1)], { type: 'image/png' }),
        'ok.css': 'body{}',
      },
    };

    const { snapshot, skipped } = await siteToSourceTree(site, {});

    expect(skipped).toEqual(
      expect.arrayContaining([
        {
          path: 'custom-themes/broken/bad\u0000name.css',
          reason: 'invalid_path',
          origin: { kind: 'customTheme', key: 'broken/bad\u0000name.css' },
        },
        {
          path: 'custom-themes/broken/huge.png',
          reason: 'too_large',
          size: MAX_FILE_BYTES + 1,
          origin: { kind: 'customTheme', key: 'broken/huge.png' },
        },
      ]),
    );
    expect(snapshot.files.has('custom-themes/broken/ok.css')).toBe(true);
    expect([...snapshot.files.keys()].some((path) => path.includes('\u0000'))).toBe(false);
  });

  it('indexes the same themes identically on every mapping', async () => {
    const site = siteWithThemes();
    const first = await siteToSourceTree(site, {});
    const second = await siteToSourceTree(siteWithThemes(), {});

    expect(first.snapshot.index).toEqual(second.snapshot.index);
  });

  it('adds nothing for an empty customThemes record', async () => {
    const without = createSiteFixture('basicSite', { siteId: 'theme-empty-site' });
    const empty: LocalSiteData = { ...without, customThemes: {} };

    const plain = await siteToSourceTree(without, {});
    const withEmpty = await siteToSourceTree(empty, {});

    expect(withEmpty.snapshot.index).toEqual(plain.snapshot.index);
    expect([...withEmpty.snapshot.files.keys()].some((path) => path.startsWith('custom-themes/'))).toBe(false);
    expect(sourceTreeToSite(withEmpty.snapshot.files).site.customThemes).toBeUndefined();
  });
});

describe('pulled path maps do not touch built-ins', () => {
  it('a pulled custom-themes/constructor/assign cannot mutate Object.assign or prototypes', async () => {
    const originalAssign = Object.assign;
    const base = createSiteFixture('basicSite');
    const { snapshot } = await siteToSourceTree(base, {});
    const files = new Map(snapshot.files);
    files.set('custom-themes/constructor/assign', bytes('not a function'));
    files.set('custom-themes/constructor/available.txt', bytes('pulled text'));
    files.set('custom-themes/__proto__/polluted', bytes('polluted'));
    files.set('data/__proto__', bytes('not data'));
    files.set('__proto__', bytes('not a file'));
    files.set('images/__proto__', new Uint8Array([1, 2, 3]));

    try {
      const { site, images } = sourceTreeToSite(files);

      expect(Object.assign).toBe(originalAssign);
      expect((Object.prototype as unknown as Record<string, unknown>).polluted).toBeUndefined();
      expect(({} as Record<string, unknown>).polluted).toBeUndefined();
      expect(Object.getPrototypeOf(site.dataFiles)).toBe(Object.prototype);
      expect(Object.getPrototypeOf(images)).toBe(Object.prototype);

      const themes = site.customThemes as Record<string, Record<string, unknown>>;
      expect(Object.prototype.hasOwnProperty.call(themes, 'constructor')).toBe(true);
      const constructorTheme = Object.getOwnPropertyDescriptor(themes, 'constructor')?.value as Record<
        string,
        unknown
      >;
      expect(Object.prototype.hasOwnProperty.call(constructorTheme, 'assign')).toBe(true);
      expect(constructorTheme['available.txt']).toBe('pulled text');
      expect(Object.prototype.hasOwnProperty.call(themes, '__proto__')).toBe(true);
      expect(themes['__proto__'].polluted).toBeInstanceOf(Blob);
      expect(Object.prototype.hasOwnProperty.call(images, '__proto__')).toBe(true);
      expect(Array.from(images['__proto__'])).toEqual([1, 2, 3]);
    } finally {
      Object.assign = originalAssign;
      delete (Object.prototype as unknown as Record<string, unknown>).polluted;
    }
  });
});

describe('normalizeTreePath', () => {
  it('returns the NFC form of a path', () => {
    expect(normalizeTreePath('Cafe\u0301.md')).toBe('Caf\u00e9.md');
  });

  it('returns a path unchanged when it is already valid', () => {
    expect(normalizeTreePath('content/about/team.md')).toBe('content/about/team.md');
  });

  it('rejects control characters', () => {
    expect(normalizeTreePath('a\u0000b')).toBeNull();
    expect(normalizeTreePath('a\u001fb')).toBeNull();
    expect(normalizeTreePath('a\u007fb')).toBeNull();
  });

  it('rejects ill-formed UTF-16', () => {
    expect(normalizeTreePath('\ud800')).toBeNull();
    expect(normalizeTreePath('a\udc00b')).toBeNull();
  });

  it('rejects __proto__ as a key or a segment', () => {
    expect(normalizeTreePath('__proto__')).toBeNull();
    expect(normalizeTreePath('a/__proto__/b')).toBeNull();
  });

  it('rejects an empty path', () => {
    expect(normalizeTreePath('')).toBeNull();
  });
});
