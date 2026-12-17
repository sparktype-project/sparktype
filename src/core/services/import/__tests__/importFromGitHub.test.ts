import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { stringifyToMarkdown } from '@/core/libraries/markdownParser';
import { importSiteFromGitHub, parseGitHubUrl } from '../importFromGitHub';

const COMMIT_SHA = 'c0mm17';
const ROOT_TREE = 'r00t';
const SITE_TREE = 's17e';
const API = 'https://api.github.com/repos/octo/site';
const RAW = `https://raw.githubusercontent.com/octo/site/${COMMIT_SHA}/_site`;

const manifest = JSON.stringify({
  siteId: 'gh-site',
  generatorVersion: '1.0.0',
  title: 'GH',
  description: '',
  theme: { name: 'starter', config: {} },
  structure: [],
  dataFiles: ['data/media.json'],
});
const home = stringifyToMarkdown({ title: 'Home', layout: 'page', homepage: true }, 'Hello');
const media = JSON.stringify({
  version: 1,
  imageService: 'local',
  images: {
    'assets/originals/photo.jpg': { path: 'assets/originals/photo.jpg', referencedIn: [], metadata: { sizeBytes: 4 } },
    'assets/originals/gone.jpg': { path: 'assets/originals/gone.jpg', referencedIn: [], metadata: { sizeBytes: 4 } },
  },
});
const photoBytes = new Uint8Array([0xff, 0xd8, 0x00, 0x80, 0xfe]);

const json = (body: unknown, init?: ResponseInit) =>
  new Response(JSON.stringify(body), { status: 200, ...init });

type Routes = Record<string, () => Response>;

function siteTree(extra: object[] = [], truncated = false) {
  return {
    truncated,
    tree: [
      { path: 'manifest.json', type: 'blob', mode: '100644' },
      { path: 'secrets.json', type: 'blob', mode: '100644' },
      { path: 'content', type: 'tree', mode: '040000' },
      { path: 'content/home.md', type: 'blob', mode: '100644' },
      { path: 'data/media.json', type: 'blob', mode: '100644' },
      { path: 'assets/originals/photo.jpg', type: 'blob', mode: '100644' },
      { path: 'link.md', type: 'blob', mode: '120000' },
      { path: 'vendor', type: 'commit', mode: '160000' },
      ...extra,
    ],
  };
}

function happyRoutes(): Routes {
  return {
    [`${API}/commits/HEAD`]: () => json({ sha: COMMIT_SHA, commit: { tree: { sha: ROOT_TREE } } }),
    [`${API}/git/trees/${ROOT_TREE}`]: () =>
      json({ truncated: false, tree: [{ path: '_site', type: 'tree', sha: SITE_TREE }] }),
    [`${API}/git/trees/${SITE_TREE}?recursive=1`]: () => json(siteTree()),
    [`${RAW}/manifest.json`]: () => new Response(manifest),
    [`${RAW}/content/home.md`]: () => new Response(home),
    [`${RAW}/data/media.json`]: () => new Response(media),
    [`${RAW}/assets/originals/photo.jpg`]: () => new Response(photoBytes),
  };
}

describe('importSiteFromGitHub', () => {
  let fetchMock: ReturnType<typeof vi.fn>;
  let routes: Routes;

  beforeEach(() => {
    routes = happyRoutes();
    fetchMock = vi.fn(async (url: string) => {
      const route = routes[url];
      return route ? route() : new Response('missing', { status: 404 });
    });
    vi.stubGlobal('fetch', fetchMock);
    vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.spyOn(console, 'warn').mockImplementation(() => {});
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  const urls = () => fetchMock.mock.calls.map(([url]) => url as string);

  it('imports text and binary files unchanged, all from the commit SHA', async () => {
    const result = await importSiteFromGitHub('https://github.com/octo/site');

    expect(result.siteId).toBe('gh-site');
    expect(result.contentFiles!.map((f) => f.path)).toEqual(['content/home.md']);
    const photo = result.imageAssetsToSave!['assets/originals/photo.jpg'];
    expect(new Uint8Array(await photo.arrayBuffer())).toEqual(photoBytes);
    expect(result.missingImages).toEqual(['assets/originals/gone.jpg']);

    const rawUrls = urls().filter((u) => u.startsWith('https://raw.githubusercontent.com/'));
    expect(rawUrls.length).toBe(4);
    rawUrls.forEach((u) => expect(u.startsWith(`${RAW}/`)).toBe(true));
    fetchMock.mock.calls.forEach(([, init]) => {
      expect(init).toMatchObject({ credentials: 'omit' });
      expect(init?.headers?.Authorization).toBeUndefined();
    });
  });

  it('requests HEAD when no branch is given', async () => {
    await importSiteFromGitHub('https://github.com/octo/site');
    expect(urls()[0]).toBe(`${API}/commits/HEAD`);
  });

  it('encodes a branch with slashes as one segment', async () => {
    routes[`${API}/commits/feature%2Fx`] = routes[`${API}/commits/HEAD`];
    await importSiteFromGitHub('https://github.com/octo/site', 'feature/x');
    expect(urls()[0]).toBe(`${API}/commits/feature%2Fx`);
  });

  it('encodes a pasted-URL branch once and a typed branch as given', async () => {
    routes[`${API}/commits/caf%C3%A9%231`] = routes[`${API}/commits/HEAD`];
    await importSiteFromGitHub('https://github.com/octo/site/tree/caf%C3%A9%231');
    expect(urls()[0]).toBe(`${API}/commits/caf%C3%A9%231`);

    fetchMock.mockClear();
    routes[`${API}/commits/100%25`] = routes[`${API}/commits/HEAD`];
    await importSiteFromGitHub('https://github.com/octo/site', '100%');
    expect(urls()[0]).toBe(`${API}/commits/100%25`);
  });

  it('never downloads secrets.json, symlinks or submodules', async () => {
    await importSiteFromGitHub('https://github.com/octo/site');
    const joined = urls().join('\n');
    expect(joined).not.toContain('secrets.json');
    expect(joined).not.toContain('link.md');
    expect(joined).not.toContain('vendor');
  });

  it('encodes raw paths, including #, ? , % and spaces', async () => {
    routes[`${API}/git/trees/${SITE_TREE}?recursive=1`] = () =>
      json(siteTree([{ path: 'assets/originals/a #1?%20 b.jpg', type: 'blob', mode: '100644' }]));
    routes[`${RAW}/assets/originals/a%20%231%3F%2520%20b.jpg`] = () => new Response(photoBytes);
    await importSiteFromGitHub('https://github.com/octo/site');
    expect(urls()).toContain(`${RAW}/assets/originals/a%20%231%3F%2520%20b.jpg`);
  });

  it('never requests derivatives', async () => {
    routes[`${API}/git/trees/${SITE_TREE}?recursive=1`] = () =>
      json(siteTree([{ path: 'assets/derivatives/photo-400.webp', type: 'blob', mode: '100644' }]));
    await importSiteFromGitHub('https://github.com/octo/site');
    expect(urls().join('\n')).not.toContain('derivatives');
  });

  it('skips secrets.json at any depth and in any case', async () => {
    routes[`${API}/git/trees/${SITE_TREE}?recursive=1`] = () =>
      json(
        siteTree([
          { path: 'Secrets.json', type: 'blob', mode: '100644' },
          { path: 'themes/x/secrets.json', type: 'blob', mode: '100644' },
        ])
      );
    await importSiteFromGitHub('https://github.com/octo/site');
    expect(urls().join('\n').toLowerCase()).not.toContain('secrets.json');
  });

  it('downloads six files at a time and keeps results in order', async () => {
    const names = Array.from({ length: 14 }, (_, i) => `assets/originals/img${i}.jpg`);
    routes[`${API}/git/trees/${SITE_TREE}?recursive=1`] = () =>
      json(siteTree(names.map((path) => ({ path, type: 'blob', mode: '100644' }))));
    let active = 0;
    let peak = 0;
    fetchMock.mockImplementation(async (url: string) => {
      if (url.includes('/assets/originals/img')) {
        const n = Number(/img(\d+)\.jpg/.exec(url)![1]);
        active += 1;
        peak = Math.max(peak, active);
        // Earlier files finish later.
        await new Promise((r) => setTimeout(r, (14 - n) * 3));
        active -= 1;
        return new Response(new Uint8Array([n]));
      }
      const route = routes[url];
      return route ? route() : new Response('missing', { status: 404 });
    });
    routes[`${RAW}/data/media.json`] = () =>
      new Response(JSON.stringify({ version: 1, imageService: 'local', images: Object.fromEntries(names.map((p) => [p, { path: p, referencedIn: [], metadata: { sizeBytes: 1 } }])) }));
    const result = await importSiteFromGitHub('https://github.com/octo/site');
    expect(peak).toBe(6);
    for (let i = 0; i < 14; i += 1) {
      const blob = result.imageAssetsToSave![`assets/originals/img${i}.jpg`];
      expect(new Uint8Array(await blob.arrayBuffer())).toEqual(new Uint8Array([i]));
    }
  });

  it('fails when a download fails', async () => {
    routes[`${RAW}/assets/originals/photo.jpg`] = () => new Response('', { status: 500 });
    await expect(importSiteFromGitHub('https://github.com/octo/site')).rejects.toThrow(
      /^Failed to import site from GitHub: .*assets\/originals\/photo\.jpg/
    );
  });

  describe('errors', () => {
    const PREFIX = 'Failed to import site from GitHub: ';

    it('reports a missing _site folder', async () => {
      routes[`${API}/git/trees/${ROOT_TREE}`] = () => json({ truncated: false, tree: [] });
      await expect(importSiteFromGitHub('https://github.com/octo/site')).rejects.toThrow(
        `${PREFIX}No _site folder found in this repository. Make sure it contains a published Sparktype site.`
      );
    });

    it('reports 404', async () => {
      routes[`${API}/commits/HEAD`] = () => new Response('', { status: 404 });
      await expect(importSiteFromGitHub('https://github.com/octo/site')).rejects.toThrow(
        `${PREFIX}Repository or branch not found. Private repositories can't be imported.`
      );
    });

    it.each([403, 429])('reports the hourly limit for %i', async (status) => {
      routes[`${API}/commits/HEAD`] = () => new Response('', { status });
      await expect(importSiteFromGitHub('https://github.com/octo/site')).rejects.toThrow(
        `${PREFIX}GitHub's hourly limit has been reached. Try again later.`
      );
    });

    it('does not blame the limit for a 403 with requests remaining', async () => {
      routes[`${API}/commits/HEAD`] = () =>
        new Response('', { status: 403, headers: { 'x-ratelimit-remaining': '42' } });
      await expect(importSiteFromGitHub('https://github.com/octo/site')).rejects.toThrow(
        `${PREFIX}GitHub refused the request (403).`
      );
    });

    it('reports an empty repository', async () => {
      routes[`${API}/commits/HEAD`] = () => new Response('', { status: 409 });
      await expect(importSiteFromGitHub('https://github.com/octo/site')).rejects.toThrow(
        `${PREFIX}This repository is empty. There is no site to import.`
      );
    });

    it('reports a truncated tree', async () => {
      routes[`${API}/git/trees/${SITE_TREE}?recursive=1`] = () => json(siteTree([], true));
      await expect(importSiteFromGitHub('https://github.com/octo/site')).rejects.toThrow(
        `${PREFIX}This site has too many files to import from GitHub. Import it from its web address instead.`
      );
    });

    it('treats 422 from the commit request as a missing branch', async () => {
      routes[`${API}/commits/nope`] = () => new Response('', { status: 422 });
      await expect(importSiteFromGitHub('https://github.com/octo/site', 'nope')).rejects.toThrow(
        `${PREFIX}Repository or branch not found. Private repositories can't be imported.`
      );
    });

    it('reports a truncated root tree when _site is not found', async () => {
      routes[`${API}/git/trees/${ROOT_TREE}`] = () => json({ truncated: true, tree: [] });
      await expect(importSiteFromGitHub('https://github.com/octo/site')).rejects.toThrow(
        `${PREFIX}This site has too many files to import from GitHub. Import it from its web address instead.`
      );
    });

    it.each([
      ['a symlink', { path: '_site', type: 'blob', mode: '120000', sha: SITE_TREE }],
      ['a submodule', { path: '_site', type: 'commit', mode: '160000', sha: SITE_TREE }],
    ])('does not accept _site as %s', async (_name, entry) => {
      routes[`${API}/git/trees/${ROOT_TREE}`] = () => json({ truncated: false, tree: [entry] });
      await expect(importSiteFromGitHub('https://github.com/octo/site')).rejects.toThrow(
        `${PREFIX}No _site folder found in this repository. Make sure it contains a published Sparktype site.`
      );
    });

    it('stops on an unsafe path before requesting any file', async () => {
      routes[`${API}/git/trees/${SITE_TREE}?recursive=1`] = () =>
        json(siteTree([{ path: 'content/../../evil.md', type: 'blob', mode: '100644' }]));
      await expect(importSiteFromGitHub('https://github.com/octo/site')).rejects.toThrow(
        `${PREFIX}This repository lists a file with an unsafe path: content/../../evil.md`
      );
      expect(urls().some((u) => u.startsWith('https://raw.githubusercontent.com/'))).toBe(false);
    });

    it('rejects a non-GitHub address', async () => {
      await expect(importSiteFromGitHub('https://example.com/a/b')).rejects.toThrow(
        'Invalid GitHub URL. Please provide a valid GitHub repository URL.'
      );
    });
  });
});

describe('parseGitHubUrl', () => {
  it('decodes a branch from a pasted URL once', () => {
    expect(parseGitHubUrl('https://github.com/octo/site/tree/caf%C3%A9%231/x')?.branch).toBe('café#1/x');
  });

  it('returns null for a malformed branch encoding', () => {
    expect(parseGitHubUrl('https://github.com/octo/site/tree/%E0%A4%A')).toBeNull();
  });

  it('strips a .git suffix from a clone URL', () => {
    expect(parseGitHubUrl('https://github.com/octo/site.git')).toEqual({
      owner: 'octo',
      repo: 'site',
      branch: undefined,
    });
  });
});
