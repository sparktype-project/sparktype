import JSZip from 'jszip';
import { stringifyToMarkdown } from '@/core/libraries/markdownParser';
import type { Manifest } from '@/core/types';

const { importMediaManifestMock } = vi.hoisted(() => ({
  importMediaManifestMock: vi.fn(),
}));

vi.mock('../images/mediaManifest.service', () => ({
  importMediaManifest: importMediaManifestMock,
}));

import { importSiteFromUrl, parseGitHubUrl, processSiteZip } from '../remoteImport.service';

async function createSiteArchive(includeMedia = true): Promise<ArrayBuffer> {
  const zip = new JSZip();
  zip.file(
    '_site/manifest.json',
    JSON.stringify({
      siteId: 'remote-site',
      generatorVersion: '1.0.0',
      title: 'Remote Site',
      description: 'Imported',
      theme: { name: 'starter', config: {} },
      structure: [],
      dataFiles: includeMedia ? ['data/media.json'] : [],
    })
  );
  zip.file('_site/content/.DS_Store', 'junk');
  zip.file('_site/content/blog/notes.txt', 'not a page');
  zip.file('_site/secrets.json', JSON.stringify({ publishing: { token: 'secret' } }));
  zip.file(
    '_site/content/home.md',
    stringifyToMarkdown({ title: 'Home', layout: 'page', homepage: true }, 'Hello import')
  );
  if (includeMedia) {
    zip.file(
      '_site/data/media.json',
      JSON.stringify({
        version: 1,
        imageService: 'local',
        images: {
          'assets/originals/photo.jpg': {
            path: 'assets/originals/photo.jpg',
            referencedIn: ['content/home.md'],
            metadata: { sizeBytes: 5 },
          },
        },
      })
    );
    zip.file('_site/assets/originals/photo.jpg', 'hello');
  }

  return zip.generateAsync({ type: 'arraybuffer' });
}

describe('remoteImport.service', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  test('parses GitHub repository URLs with optional branches', () => {
    expect(parseGitHubUrl('https://github.com/openai/sparktype')).toEqual({
      owner: 'openai',
      repo: 'sparktype',
      branch: undefined,
    });
    expect(parseGitHubUrl('https://github.com/openai/sparktype/tree/feature/tests')).toEqual({
      owner: 'openai',
      repo: 'sparktype',
      branch: 'feature/tests',
    });
    expect(parseGitHubUrl('https://example.com/openai/sparktype')).toBeNull();
  });

  test('imports media.json and only original images listed in the manifest', async () => {
    importMediaManifestMock.mockResolvedValue({
      success: true,
      imagesImported: 1,
      errors: [],
    });

    const result = await processSiteZip(await createSiteArchive(true));

    expect(importMediaManifestMock).toHaveBeenCalledWith(
      expect.objectContaining({
        images: expect.objectContaining({
          'assets/originals/photo.jpg': expect.any(Object),
        }),
      }),
      'remote-site',
      expect.objectContaining({
        preserveExisting: false,
        validateReferences: false,
      })
    );
    // Only Markdown under content/: other files, inside it or not, are not pages.
    expect(result.contentFiles).toEqual([
      expect.objectContaining({ path: 'content/home.md', slug: 'home' }),
    ]);
    expect(result.secrets).toEqual({});
    expect(result.imageAssetsToSave).toEqual({
      'assets/originals/photo.jpg': expect.any(Blob),
    });
    // The index travels with the imported site so its image metadata survives a
    // round trip (and an overwrite, which clears the registry built above).
    expect(result.dataFiles).toEqual({
      'data/media.json': expect.stringContaining('assets/originals/photo.jpg'),
    });
  });

  test('continues when media manifest import fails', async () => {
    importMediaManifestMock.mockResolvedValue({
      success: false,
      imagesImported: 0,
      errors: ['bad manifest'],
    });

    const result = await processSiteZip(await createSiteArchive(true));

    expect(result.imageAssetsToSave).toEqual({});
    // The index is still handed to the caller, which rebuilds the registry once
    // the site exists.
    expect(result.dataFiles).toEqual({
      'data/media.json': expect.stringContaining('assets/originals/photo.jpg'),
    });
  });

  describe('importSiteFromUrl', () => {
    const baseUrl = 'https://example.com/site/';

    function createUrlImportManifest(includeMedia = true): Manifest {
      return {
        siteId: 'remote-site',
        generatorVersion: '1.0.0',
        title: 'Remote Site',
        description: 'Imported from URL',
        theme: { name: 'starter', config: {} },
        structure: [
          {
            type: 'page' as const,
            title: 'Home',
            slug: 'home',
            path: 'content/home.md',
          },
        ],
        collectionItems: [
          {
            collectionId: 'blog',
            slug: 'post-1',
            path: 'content/blog/post-1.md',
            title: 'Post 1',
            url: '/blog/post-1/',
          },
        ],
        dataFiles: includeMedia ? ['data/media.json'] : [],
      };
    }

    function createRemoteFiles(options?: {
      requiresAuth?: boolean;
      includeSecrets?: boolean;
      includeMedia?: boolean;
    }): Record<string, string | Uint8Array> {
      const includeSecrets = options?.includeSecrets ?? true;
      const includeMedia = options?.includeMedia ?? true;
      const manifest = createUrlImportManifest(includeMedia);

      if (options?.requiresAuth) {
        manifest.auth = {
          publicKey: 'pk-1',
          credentialId: 'cred-1',
          requiresAuth: true,
          registeredAt: '2025-01-01T00:00:00.000Z',
        };
      }

      const files: Record<string, string | Uint8Array> = {
        [`${baseUrl}_site/manifest.json`]: JSON.stringify(manifest),
        [`${baseUrl}_site/content/home.md`]: stringifyToMarkdown(
          { title: 'Home', layout: 'page', homepage: true },
          'Hello import'
        ),
        [`${baseUrl}_site/content/blog/post-1.md`]: stringifyToMarkdown(
          { title: 'Post 1', layout: 'blog-post' },
          'Post body'
        ),
        [`${baseUrl}_site/themes/starter/theme.json`]: JSON.stringify({
          name: 'starter',
          version: '1.0.0',
          files: [
            { path: 'theme.json', type: 'manifest' },
            { path: 'base.hbs', type: 'base' },
            { path: 'styles.css', type: 'stylesheet' },
          ],
          layouts: ['page', 'blog-post'],
        }),
        [`${baseUrl}_site/themes/starter/base.hbs`]: '<html>{{{body}}}</html>',
        [`${baseUrl}_site/themes/starter/styles.css`]: 'body { color: black; }',
        [`${baseUrl}_site/themes/starter/layouts/page/layout.json`]: JSON.stringify({
          id: 'page',
          name: 'Page',
          version: '1.0.0',
          layoutType: 'page',
          files: [{ path: 'index.hbs', type: 'template' }],
        }),
        [`${baseUrl}_site/themes/starter/layouts/page/index.hbs`]: '<main>{{{content}}}</main>',
        [`${baseUrl}_site/themes/starter/layouts/blog-post/layout.json`]: JSON.stringify({
          id: 'blog-post',
          name: 'Blog Post',
          version: '1.0.0',
          layoutType: 'item',
          files: [{ path: 'index.hbs', type: 'template' }],
        }),
        [`${baseUrl}_site/themes/starter/layouts/blog-post/index.hbs`]: '<article>{{{content}}}</article>',
      };

      if (includeSecrets) {
        files[`${baseUrl}_site/secrets.json`] = JSON.stringify({ publishing: { token: 'secret' } });
      }

      if (includeMedia) {
        files[`${baseUrl}_site/data/media.json`] = JSON.stringify({
          version: 1,
          imageService: 'local',
          images: {
            'assets/originals/photo.jpg': {
              path: 'assets/originals/photo.jpg',
              referencedIn: ['content/home.md'],
              metadata: { sizeBytes: 5 },
            },
          },
        });
        files[`${baseUrl}_site/assets/originals/photo.jpg`] = new Uint8Array([1, 2, 3]);
      }

      return files;
    }

    interface FetchOptions {
      /** Milliseconds before a URL answers. */
      delay?: (url: string) => number;
      /** What the host sends for a file it doesn't have. A 404 when omitted. */
      fallback?: string;
      /** The status and text sent for a file it doesn't have. 404 Not Found when omitted. */
      missing?: { status: number; statusText: string };
    }

    function mockRemoteFetch(files: Record<string, string | Uint8Array>, options: FetchOptions = {}) {
      const stats = { urls: [] as string[], inFlight: 0, maxInFlight: 0 };
      vi.stubGlobal(
        'fetch',
        vi.fn(async (input: string | URL) => {
          const url = input.toString();
          stats.urls.push(url);
          stats.inFlight += 1;
          stats.maxInFlight = Math.max(stats.maxInFlight, stats.inFlight);
          await new Promise((resolve) => setTimeout(resolve, options.delay?.(url) ?? 0));
          stats.inFlight -= 1;

          const file = files[url] ?? options.fallback;
          if (file === undefined) {
            const { status, statusText } = options.missing ?? { status: 404, statusText: 'Not Found' };
            return new Response('Not found', { status, statusText });
          }
          return new Response(file, { status: 200, statusText: 'OK' });
        })
      );
      return stats;
    }

    const HOME_PAGE = '<!doctype html><html><body>Home</body></html>';
    const PHOTO = 'assets/originals/photo.jpg';

    /** Replaces the site's content with `count` posts and returns their paths in manifest order. */
    function usePosts(files: Record<string, string | Uint8Array>, count: number): string[] {
      const paths = Array.from({ length: count }, (_, i) => `content/blog/post-${i}.md`);
      const manifest = createUrlImportManifest();
      manifest.structure = [];
      manifest.collectionItems = paths.map((path, i) => ({
        collectionId: 'blog', slug: `post-${i}`, path, title: `Post ${i}`, url: '',
      }));
      files[`${baseUrl}_site/manifest.json`] = JSON.stringify(manifest);
      for (const path of paths) {
        files[`${baseUrl}_site/${path}`] = stringifyToMarkdown({ title: path, layout: 'page' }, 'Body');
      }
      return paths;
    }

    afterEach(() => {
      vi.unstubAllGlobals();
    });

    test('imports a site from URL through the existing ZIP processing path', async () => {
      importMediaManifestMock.mockResolvedValue({
        success: true,
        imagesImported: 1,
        errors: [],
      });
      const { urls } = mockRemoteFetch(createRemoteFiles());

      const result = await importSiteFromUrl(baseUrl);

      expect(result.siteId).toBe('remote-site');
      expect(result.contentFiles).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ path: 'content/home.md' }),
          expect.objectContaining({ path: 'content/blog/post-1.md' }),
        ])
      );
      expect(result.themeFiles).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ path: 'themes/starter/theme.json' }),
          expect.objectContaining({ path: 'themes/starter/layouts/page/index.hbs' }),
          expect.objectContaining({ path: 'themes/starter/layouts/blog-post/index.hbs' }),
        ])
      );
      expect(result.secrets).toEqual({});
      expect(urls).not.toContain(`${baseUrl}_site/secrets.json`);
      expect(result.missingImages).toEqual([]);
      expect(result.imageAssetsToSave).toEqual({
        'assets/originals/photo.jpg': expect.any(Blob),
      });
      expect(importMediaManifestMock).toHaveBeenCalled();
    });

    test('authenticates protected sites before continuing import', async () => {
      importMediaManifestMock.mockResolvedValue({
        success: true,
        imagesImported: 1,
        errors: [],
      });
      const { urls } = mockRemoteFetch(createRemoteFiles({ requiresAuth: true }));
      const authenticate = vi.fn(async () => {
        expect(urls).toEqual([`${baseUrl}_site/manifest.json`]);
        return { success: true, credentialId: 'cred-1' };
      });

      await importSiteFromUrl(baseUrl, authenticate);

      expect(authenticate).toHaveBeenCalledWith(
        'remote-site',
        expect.objectContaining({ credentialId: 'cred-1', requiresAuth: true })
      );
    });

    test('fails when passkey authentication fails', async () => {
      mockRemoteFetch(createRemoteFiles({ requiresAuth: true }));

      await expect(
        importSiteFromUrl(baseUrl, vi.fn().mockResolvedValue({ success: false, error: 'Denied' }))
      ).rejects.toThrow('Failed to import site from URL: Denied');
    });

    test.each([404, 410])('says the address is not a Sparktype site when the manifest is a %s', async (status) => {
      mockRemoteFetch({}, { missing: { status, statusText: '' } });

      const error = await importSiteFromUrl(baseUrl).catch((e: Error) => e);

      expect((error as Error).message).toBe("This address isn't a Sparktype site. Check the address and try again.");
    });

    test('keeps the status for other manifest fetch failures', async () => {
      mockRemoteFetch({}, { missing: { status: 500, statusText: 'Server Error' } });

      await expect(importSiteFromUrl(baseUrl)).rejects.toThrow(
        'Failed to import site from URL: Failed to fetch _site/manifest.json: 500 Server Error'
      );
    });

    test('fails when a referenced content file is missing', async () => {
      const files = createRemoteFiles();
      delete files[`${baseUrl}_site/content/blog/post-1.md`];
      mockRemoteFetch(files);

      await expect(importSiteFromUrl(baseUrl)).rejects.toThrow(
        'Failed to import site from URL: Failed to fetch required content file "content/blog/post-1.md": 404 Not Found'
      );
    });

    test('fails when a required layout file is missing', async () => {
      const files = createRemoteFiles();
      delete files[`${baseUrl}_site/themes/starter/layouts/blog-post/index.hbs`];
      mockRemoteFetch(files);

      await expect(importSiteFromUrl(baseUrl)).rejects.toThrow(
        'Failed to import site from URL: Failed to fetch layout file "themes/starter/layouts/blog-post/index.hbs": 404 Not Found'
      );
    });

    test('succeeds without optional secrets or media files', async () => {
      importMediaManifestMock.mockResolvedValue({
        success: true,
        imagesImported: 0,
        errors: [],
      });
      mockRemoteFetch(createRemoteFiles({ includeSecrets: false, includeMedia: false }));

      const result = await importSiteFromUrl(baseUrl);

      expect(result.secrets).toEqual({});
      expect(result.imageAssetsToSave).toEqual({});
    });

    test.each([
      ['www.example.com/site', 'https://www.example.com/site/'],
      ['example.com:8443/site', 'https://example.com:8443/site/'],
      ['http://example.com/site?x=1#top', 'http://example.com/site/'],
    ])('fetches %s as %s', async (typed, base) => {
      const { urls } = mockRemoteFetch({});

      await expect(importSiteFromUrl(typed)).rejects.toThrow("This address isn't a Sparktype site");

      expect(urls).toEqual([`${base}_site/manifest.json`]);
    });

    test('rejects addresses that are not web addresses', async () => {
      const { urls } = mockRemoteFetch({});

      await expect(importSiteFromUrl('ftp://example.com/site')).rejects.toThrow('Invalid site URL');
      expect(urls).toEqual([]);
    });

    test.each([
      ['HTML', HOME_PAGE],
      ['HTML after a comment', `\n<!-- built by x -->\n<html lang="en"></html>`],
    ])('says the address is not a Sparktype site when the manifest is %s', async (_name, body) => {
      mockRemoteFetch({}, { fallback: body });

      await expect(importSiteFromUrl(baseUrl)).rejects.toThrow(
        "This address isn't a Sparktype site. Check the address and try again."
      );
    });

    describe('backup .zip addresses', () => {
      async function createBackup(options: { secrets?: boolean; manifest?: boolean } = {}): Promise<Uint8Array> {
        const zip = new JSZip();
        if (options.manifest !== false) {
          zip.file('_site/manifest.json', JSON.stringify({ siteId: 'backup-site', title: 'Backup Site' }));
        }
        zip.file('_site/content/home.md', stringifyToMarkdown({ title: 'Home', layout: 'page', homepage: true }, 'Hi'));
        if (options.secrets) {
          zip.file('_site/secrets.json', JSON.stringify({ publishing: { token: 'secret' } }));
        }
        return zip.generateAsync({ type: 'uint8array' });
      }

      test('imports a backup through the backup importer, keeps the query and makes one request', async () => {
        const url = 'https://example.com/backups/site.ZIP?x=1';
        const { urls } = mockRemoteFetch({ [url]: await createBackup() });

        const result = await importSiteFromUrl(url);

        expect(urls).toEqual([url]);
        expect(result.siteId).toBe('backup-site');
        expect(result.contentFiles?.map((file) => file.path)).toEqual(['content/home.md']);
      });

      test.each(['/100%.zip', '/backup%E9.zip'])('imports a backup whose file name %s is not valid UTF-8', async (path) => {
        const url = `https://example.com${path}`;
        mockRemoteFetch({ [url]: await createBackup() });

        const result = await importSiteFromUrl(url);

        expect(result.siteId).toBe('backup-site');
      });

      test('adds https to an address without a scheme', async () => {
        const { urls } = mockRemoteFetch({ 'https://example.com/site.zip': await createBackup() });

        await importSiteFromUrl('example.com/site.zip');

        expect(urls).toEqual(['https://example.com/site.zip']);
      });

      test('returns no secrets even when the backup holds a token', async () => {
        mockRemoteFetch({ 'https://example.com/site.zip': await createBackup({ secrets: true }) });

        const result = await importSiteFromUrl('https://example.com/site.zip');

        expect(result.secrets).toEqual({});
      });

      test('a malformed secrets.json does not fail the import, because secrets are discarded', async () => {
        const zip = new JSZip();
        zip.file('_site/manifest.json', JSON.stringify({ siteId: 'backup-site', title: 'Backup Site' }));
        zip.file('_site/content/home.md', stringifyToMarkdown({ title: 'Home', layout: 'page', homepage: true }, 'Hi'));
        zip.file('_site/secrets.json', '{ "publishing": { "netlify": { "apiToken": "tok-SECRET" ');
        mockRemoteFetch({ 'https://example.com/site.zip': await zip.generateAsync({ type: 'uint8array' }) });

        const result = await importSiteFromUrl('https://example.com/site.zip');

        expect(result.siteId).toBe('backup-site');
        expect(result.secrets).toEqual({});
      });

      test('does not ask a protected backup for passkey authentication', async () => {
        const zip = new JSZip();
        zip.file(
          '_site/manifest.json',
          JSON.stringify({
            siteId: 'backup-site',
            title: 'Backup Site',
            auth: { publicKey: 'pk', credentialId: 'c', requiresAuth: true, registeredAt: '2025-01-01T00:00:00.000Z' },
          })
        );
        mockRemoteFetch({ 'https://example.com/site.zip': await zip.generateAsync({ type: 'uint8array' }) });
        const authenticate = vi.fn();

        const result = await importSiteFromUrl('https://example.com/site.zip', authenticate);

        expect(result.siteId).toBe('backup-site');
        expect(authenticate).not.toHaveBeenCalled();
      });

      test('reports the status when the file cannot be fetched', async () => {
        mockRemoteFetch({});

        await expect(importSiteFromUrl('https://example.com/site.zip')).rejects.toThrow(
          'Failed to import site from URL: Failed to fetch the backup: 404 Not Found'
        );
      });

      test.each([
        ['HTML', () => HOME_PAGE],
        ['text that is not a zip', () => 'hello'],
      ])('says it is not a backup when the .zip holds %s', async (_name, body) => {
        mockRemoteFetch({ 'https://example.com/site.zip': body() });

        await expect(importSiteFromUrl('https://example.com/site.zip')).rejects.toThrow(
          "This file isn't a Sparktype backup. Check the address and try again."
        );
      });

      test('says it is not a backup when the zip has no Sparktype manifest', async () => {
        mockRemoteFetch({ 'https://example.com/site.zip': await createBackup({ manifest: false }) });

        await expect(importSiteFromUrl('https://example.com/site.zip')).rejects.toThrow(
          "This file isn't a Sparktype backup."
        );
      });

      test('keeps the specific explanation for a damaged backup', async () => {
        const zip = new JSZip();
        zip.file('_site/manifest.json', '{ not json');
        mockRemoteFetch({ 'https://example.com/site.zip': await zip.generateAsync({ type: 'uint8array' }) });

        await expect(importSiteFromUrl('https://example.com/site.zip')).rejects.toThrow(
          'Failed to import site from URL: Invalid backup file: manifest.json is not valid JSON'
        );
      });

      test('keeps the specific explanation for a truncated archive', async () => {
        const data = await createBackup();
        mockRemoteFetch({ 'https://example.com/site.zip': data.slice(0, data.length - 40) });

        await expect(importSiteFromUrl('https://example.com/site.zip')).rejects.toThrow(
          'Failed to import site from URL: Invalid backup file: the archive could not be read'
        );
      });

      test('still treats a path that only mentions zip as a site', async () => {
        const { urls } = mockRemoteFetch({});

        await expect(importSiteFromUrl('https://example.com/zip/')).rejects.toThrow("This address isn't a Sparktype site");

        expect(urls).toEqual(['https://example.com/zip/_site/manifest.json']);
      });
    });

    test('imports the rest of the site when an image is missing', async () => {
      importMediaManifestMock.mockResolvedValue({ success: true, imagesImported: 1, errors: [] });
      const files = createRemoteFiles();
      delete files[`${baseUrl}_site/${PHOTO}`];
      mockRemoteFetch(files);

      const result = await importSiteFromUrl(baseUrl);

      expect(result.missingImages).toEqual([PHOTO]);
      expect(result.imageAssetsToSave).toEqual({});
      expect(result.contentFiles).toHaveLength(2);
    });

    test('counts an image the host answers with its home page as missing', async () => {
      importMediaManifestMock.mockResolvedValue({ success: true, imagesImported: 1, errors: [] });
      const files = createRemoteFiles();
      delete files[`${baseUrl}_site/${PHOTO}`];
      mockRemoteFetch(files, { fallback: HOME_PAGE });

      const result = await importSiteFromUrl(baseUrl);

      expect(result.missingImages).toEqual([PHOTO]);
      expect(result.imageAssetsToSave).toEqual({});
    });

    test('keeps SVG images, which are also markup', async () => {
      importMediaManifestMock.mockResolvedValue({ success: true, imagesImported: 1, errors: [] });
      const files = createRemoteFiles();
      files[`${baseUrl}_site/${PHOTO}`] = '<?xml version="1.0"?><!DOCTYPE svg><svg></svg>';
      mockRemoteFetch(files);

      const result = await importSiteFromUrl(baseUrl);

      expect(result.missingImages).toEqual([]);
      expect(Object.keys(result.imageAssetsToSave ?? {})).toEqual([PHOTO]);
    });

    test.each([
      ['the home page', HOME_PAGE],
      ['broken JSON', '{"images":'],
    ])('imports without images when media.json is %s', async (_name, body) => {
      const files = createRemoteFiles();
      files[`${baseUrl}_site/data/media.json`] = body;
      mockRemoteFetch(files);

      const result = await importSiteFromUrl(baseUrl);

      expect(result.dataFiles).toEqual({});
      expect(result.imageAssetsToSave).toEqual({});
      expect(result.missingImages).toEqual([]);
    });

    test('does not import the home page in place of a content file', async () => {
      const files = createRemoteFiles();
      delete files[`${baseUrl}_site/content/blog/post-1.md`];
      mockRemoteFetch(files, { fallback: HOME_PAGE });

      await expect(importSiteFromUrl(baseUrl)).rejects.toThrow(
        'Failed to import site from URL: Failed to fetch required content file "content/blog/post-1.md"'
      );
    });

    test('fetches several files at once, but never more than 6', async () => {
      importMediaManifestMock.mockResolvedValue({ success: true, imagesImported: 1, errors: [] });
      const files = createRemoteFiles();
      usePosts(files, 20);
      const stats = mockRemoteFetch(files, { delay: () => 2 });

      await importSiteFromUrl(baseUrl);

      expect(stats.maxInFlight).toBeGreaterThan(1);
      expect(stats.maxInFlight).toBeLessThanOrEqual(6);
    });

    test('keeps manifest order however quickly each file arrives', async () => {
      importMediaManifestMock.mockResolvedValue({ success: true, imagesImported: 1, errors: [] });
      const files = createRemoteFiles();
      const paths = usePosts(files, 6);
      mockRemoteFetch(files, {
        delay: (url) => Math.max(0, 5 - paths.findIndex((path) => url.endsWith(path))) * 5,
      });

      const result = await importSiteFromUrl(baseUrl);

      expect(result.contentFiles?.map((file) => file.path)).toEqual(paths);
    });

    test('reports the first missing file in manifest order and stops fetching', async () => {
      const files = createRemoteFiles();
      const paths = usePosts(files, 20);
      delete files[`${baseUrl}_site/${paths[1]}`];
      delete files[`${baseUrl}_site/${paths[3]}`];
      const { urls } = mockRemoteFetch(files, { delay: (url) => (url.endsWith(paths[1]) ? 20 : 2) });

      await expect(importSiteFromUrl(baseUrl)).rejects.toThrow(
        `Failed to fetch required content file "${paths[1]}": 404 Not Found`
      );
      expect(urls.length).toBeLessThan(20);
    });

    describe('paths listed by the remote site', () => {
      const SITE = `${baseUrl}_site/`;

      function editJson(
        files: Record<string, string | Uint8Array>,
        path: string,
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        edit: (json: any) => void,
      ) {
        const json = JSON.parse(files[SITE + path] as string);
        edit(json);
        files[SITE + path] = JSON.stringify(json);
      }

      const setContent = (path: string | undefined) => (files: Record<string, string | Uint8Array>) =>
        editJson(files, 'manifest.json', (json) => { json.collectionItems[0].path = path; });
      const setTheme = (name: string) => (files: Record<string, string | Uint8Array>) =>
        editJson(files, 'manifest.json', (json) => { json.theme.name = name; });
      const addThemeFile = (path: string) => (files: Record<string, string | Uint8Array>) =>
        editJson(files, 'themes/starter/theme.json', (json) => { json.files.push({ path, type: 'base' }); });
      const setLayout = (id: string) => (files: Record<string, string | Uint8Array>) => {
        files[`${SITE}content/home.md`] = stringifyToMarkdown({ title: 'Home', layout: id }, 'Hi');
      };
      const addLayoutFile = (path: string) => (files: Record<string, string | Uint8Array>) =>
        editJson(files, 'themes/starter/layouts/page/layout.json', (json) => { json.files.push({ path }); });
      const addImage = (path: string) => (files: Record<string, string | Uint8Array>) =>
        editJson(files, 'data/media.json', (json) => {
          json.images[path] = { referencedIn: [], metadata: { sizeBytes: 1 } };
        });

      /** Every request must stay in the folders an import reads, once a browser has resolved it. */
      function expectOnlyAllowedRequests(urls: string[]) {
        for (const url of urls) {
          const { pathname } = new URL(url);
          expect(pathname).toMatch(
            /^\/site\/_site\/(manifest\.json|data\/media\.json|content\/.+\.md|themes\/.+|assets\/originals\/.+)$/
          );
          expect(pathname).not.toContain('secrets.json');
        }
      }

      test.each([
        ['content: ..', setContent('content/../secrets.json'), 'content/../secrets.json'],
        ['content: .. to Markdown', setContent('content/../x.md'), 'content/../x.md'],
        ['content: %2e%2e', setContent('content/%2e%2e/secrets.json'), 'content/%2e%2e/secrets.json'],
        ['content: backslash', setContent('content/..\\secrets.json'), 'content/..\\secrets.json'],
        ['content: backslash to Markdown', setContent('content/..\\x.md'), 'content/..\\x.md'],
        ['content: outside content/', setContent('secrets.json'), 'secrets.json'],
        ['content: no path', setContent(undefined), 'undefined'],
        ['theme name: ..', setTheme('t/../..'), 'themes/t/../../theme.json'],
        ['theme name: backslash', setTheme('..\\..'), 'themes/..\\../theme.json'],
        ['theme file: ..', addThemeFile('../../secrets.json'), 'themes/starter/../../secrets.json'],
        ['theme file: backslash', addThemeFile('..\\..\\secrets.json'), 'themes/starter/..\\..\\secrets.json'],
        ['layout id: ..', setLayout('../../..'), 'themes/starter/layouts/../../../layout.json'],
        ['layout id: backslash', setLayout('..\\..'), 'themes/starter/layouts/..\\../layout.json'],
        ['layout file: ..', addLayoutFile('../../../../secrets.json'), 'themes/starter/layouts/page/../../../../secrets.json'],
        ['image: ..', addImage('assets/originals/..'), 'assets/originals/..'],
        ['image: .. in the folder', addImage('assets/../x.png'), 'assets/../x.png'],
        ['image: backslash', addImage('assets/originals/..\\..\\secrets.json'), 'assets/originals/..\\..\\secrets.json'],
      ])('rejects %s', async (_name, edit, path) => {
        const files = createRemoteFiles();
        edit(files);
        const { urls } = mockRemoteFetch(files, { fallback: '{"token":"secret"}' });

        await expect(importSiteFromUrl(baseUrl)).rejects.toThrow(
          `Failed to import site from URL: This site lists a file with an unsafe path: ${path}`
        );
        expectOnlyAllowedRequests(urls);
      });

      test('requests no content at all when one content path is unsafe', async () => {
        const files = createRemoteFiles();
        setContent('content/../secrets.json')(files);
        const { urls } = mockRemoteFetch(files);

        await expect(importSiteFromUrl(baseUrl)).rejects.toThrow('unsafe path');
        expect(urls).toEqual([`${SITE}manifest.json`]);
      });

      test.each([
        ['content', setContent('content/%2e%2e/x.md'), 'content/%252e%252e/x.md'],
        ['theme name', setTheme('%2e%2e'), 'themes/%252e%252e/theme.json'],
        ['theme file', addThemeFile('%2e%2e/%2e%2e/secrets.txt'), 'themes/starter/%252e%252e/%252e%252e/secrets.txt'],
        ['layout id', setLayout('%2e%2e'), 'themes/starter/layouts/%252e%252e/layout.json'],
      ])('treats an encoded .. in a %s as a literal name', async (_name, edit, requested) => {
        const files = createRemoteFiles();
        edit(files);
        const { urls } = mockRemoteFetch(files);

        await expect(importSiteFromUrl(baseUrl)).rejects.toThrow('404 Not Found');
        expect(urls).toContain(SITE + requested);
        expectOnlyAllowedRequests(urls);
      });

      test('treats an encoded .. in an image as a literal name', async () => {
        importMediaManifestMock.mockResolvedValue({ success: true, imagesImported: 1, errors: [] });
        const files = createRemoteFiles();
        addImage('assets/originals/%2e%2e')(files);
        const { urls } = mockRemoteFetch(files);

        const result = await importSiteFromUrl(baseUrl);

        expect(result.missingImages).toEqual(['assets/originals/%2e%2e']);
        expect(urls).toContain(`${SITE}assets/originals/%252e%252e`);
        expectOnlyAllowedRequests(urls);
      });

      test('requests names with special characters and stores them unchanged', async () => {
        importMediaManifestMock.mockResolvedValue({ success: true, imagesImported: 2, errors: [] });
        const files = createRemoteFiles();
        const page = 'content/blog/C# & café? 100%.md';
        const image = 'assets/originals/my photo #1.png';
        setContent(page)(files);
        addImage(image)(files);
        files[`${SITE}content/blog/C%23%20%26%20caf%C3%A9%3F%20100%25.md`] = stringifyToMarkdown(
          { title: 'Odd', layout: 'page' }, 'Body'
        );
        files[`${SITE}assets/originals/my%20photo%20%231.png`] = new Uint8Array([1]);
        mockRemoteFetch(files);

        const result = await importSiteFromUrl(baseUrl);

        expect(result.contentFiles?.map((file) => file.path)).toEqual(['content/home.md', page]);
        expect(Object.keys(result.imageAssetsToSave ?? {})).toEqual([PHOTO, image]);
        expect(result.missingImages).toEqual([]);
      });
    });

    test.each([
      ['media.json is rejected', true],
      ['the manifest does not list media.json', false],
    ])('reports every image as missing when %s', async (_name, listed) => {
      importMediaManifestMock.mockResolvedValue({ success: !listed, imagesImported: 0, errors: ['bad'] });
      const files = createRemoteFiles();
      if (!listed) files[`${baseUrl}_site/manifest.json`] = JSON.stringify(createUrlImportManifest(false));
      mockRemoteFetch(files);

      const result = await importSiteFromUrl(baseUrl);

      expect(result.imageAssetsToSave).toEqual({});
      expect(result.missingImages).toEqual([PHOTO]);
    });
  });
});
