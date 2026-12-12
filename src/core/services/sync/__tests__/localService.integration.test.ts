/**
 * Integration check against a real, locally running `sparktype-services`.
 *
 * The whole suite is skipped unless both `SPARKTYPE_SERVICE_URL` and `SPARKTYPE_SERVICE_TOKEN`
 * are set, so `npm test` stays hermetic. Run it with the steps in `docs/services-sync.md`.
 *
 * The service client, the engine, the tree mapper and the builder pipeline are real. Only the
 * asset plumbing the builder already mocks in its own integration tests (theme files, merged
 * theme config, image preprocessing) is replaced, so the sync code is exercised end to end
 * against real HTTP, real Postgres and real MinIO. Local storage runs on fake IndexedDB, with the
 * blob namespace stubbed in memory so a 26 MB image can be stored without fake-indexeddb trying
 * to clone a `Blob`.
 *
 * Every test creates its own remote site (its name carries a random suffix) and deletes it with a
 * plain authenticated `DELETE` when the test ends, so the run leaves nothing behind.
 */
import type { LocalSiteData, ParsedMarkdownFile } from '@/core/types';
import type * as StorageModule from '@/core/services/storage/siteStorage.service';
import { clearMetadataStore } from '@/core/services/storage/siteStorage.service';
import {
  deleteSite,
  getAllDataFiles,
  getManifestById,
  getSiteContentFiles,
  getSiteLayoutFiles,
  getSiteThemeFiles,
  saveAllImageAssetsForSite,
  saveSite,
} from '@/core/services/localFileSystem.service';
import { loadLocalSnapshot } from '@/core/services/sync/applyTree';
import { buildPublicTree } from '@/core/services/sync/builtTree';
import { sha256Hex } from '@/core/services/sync/hash';
import { createServiceClient } from '@/core/services/sync/serviceClient';
import type { ServiceClient } from '@/core/services/sync/serviceClient';
import { useServicesSyncStore } from '@/core/services/sync/servicesSyncStore';
import { pullRevision, pushSnapshot } from '@/core/services/sync/syncOps';
import { servicesSyncState } from '@/core/services/sync/syncState';
import { siteToSourceTree, sourceTreeToSite } from '@/core/services/sync/treeMapper';
import { createSyncEngine } from '@/core/services/sync/syncEngine';
import type { SyncEngine } from '@/core/services/sync/syncEngine';
import type { TreeIndex } from '@/core/services/sync/types';
import { resetInMemoryBlobStore } from '@/test/support/blobStorageStub';
import { resetIndexedDbForTests } from '@/test/support/storage';

// The dynamic import is required: `vi.mock` factories run before this file's imports initialise.
vi.mock('@/core/services/storage/siteStorage.service', async (importOriginal) => {
  const { stubBlobBackend } = await import('@/test/support/blobStorageStub');
  return stubBlobBackend(() => importOriginal<typeof StorageModule>());
});

const THEME_MANIFEST = {
  name: 'starter',
  version: '1.0.0',
  files: [{ path: 'base.hbs', type: 'base' }],
  layouts: ['page', 'listing'],
  stylesheets: [],
};

const THEME_FILES: Record<string, string> = {
  'base.hbs':
    '<!DOCTYPE html><html><head><title>{{pageTitle}}</title></head><body>{{{body}}}</body></html>',
  'layouts/page/index.hbs': '<main data-layout="page">{{{content}}}</main>',
  'layouts/listing/index.hbs': '<section data-layout="listing">{{{content}}}</section>',
};

const LAYOUTS: Record<string, unknown> = {
  page: {
    id: 'page',
    name: 'Page',
    version: '1.0.0',
    layoutType: 'page',
    parentLayout: 'base',
    files: [],
  },
  listing: {
    id: 'listing',
    name: 'Listing',
    version: '1.0.0',
    layoutType: 'list',
    parentLayout: 'base',
    files: [],
  },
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
  getAssetContent: async (_context: unknown, _type: string, _id: string, fileName: string) =>
    resolveThemeAsset(fileName),
  getThemeAssetContent: async (_context: unknown, _theme: string, assetPath: string) =>
    resolveThemeAsset(assetPath),
  getJsonAsset: async (_context: unknown, assetType: string) =>
    assetType === 'theme' ? THEME_MANIFEST : null,
  getLayoutManifest: async (_context: unknown, layoutId: string) => LAYOUTS[layoutId] ?? null,
  getAvailableLayouts: async () => Object.values(LAYOUTS),
}));

vi.mock('@/core/services/images/imagePreprocessor.service', () => ({
  imagePreprocessor: {
    preprocessImages: async () => {},
    getProcessedImageUrl: () => null,
    getProcessedMarkdownImageUrl: () => null,
    getProcessedImages: () => new Map(),
  },
}));

const decoder = new TextDecoder();

const SERVICE_URL = process.env.SPARKTYPE_SERVICE_URL?.trim();
const SERVICE_TOKEN = process.env.SPARKTYPE_SERVICE_TOKEN?.trim();
const LIVE = Boolean(SERVICE_URL && SERVICE_TOKEN);

/** A name and id suffix per test, so two sites in one run never collide. */
function randomSuffix(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

/** A three-page site: two published pages (one homepage) and one draft. */
function makeSite(siteId: string, title: string): LocalSiteData {
  const page = (
    path: string,
    name: string,
    extra: Record<string, unknown> = {},
    content = 'alpha\nbeta\ngamma',
  ): ParsedMarkdownFile => ({
    path,
    slug: path.replace(/^content\//, '').replace(/\.md$/, ''),
    frontmatter: { title: name, layout: 'page', ...extra },
    content,
  });

  const contentFiles = [
    page('content/home.md', 'Home', { homepage: true }),
    page('content/about.md', 'About'),
    page('content/draft.md', 'Draft', { published: false }, 'alpha\nbeta\ngamma\nDRAFT-ONLY'),
  ];

  return {
    siteId,
    manifest: {
      siteId,
      generatorVersion: '1.0.0',
      title,
      description: `${title} description`,
      theme: { name: 'starter', config: {} },
      structure: contentFiles.map((file, index) => ({
        type: 'page' as const,
        title: String(file.frontmatter.title),
        slug: file.slug,
        path: file.path,
        navOrder: index + 1,
      })),
    },
    contentFiles,
    themeFiles: [],
    layoutFiles: [],
    dataFiles: {},
  };
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitFor(
  predicate: () => boolean | Promise<boolean>,
  label: string,
  timeoutMs = 30_000,
): Promise<void> {
  const started = Date.now();
  for (;;) {
    if (await predicate()) return;
    if (Date.now() - started > timeoutMs) throw new Error(`Timed out waiting for ${label}`);
    await delay(25);
  }
}

function statusOf(siteId: string): string | undefined {
  return useServicesSyncStore.getState().statuses[siteId]?.status;
}

function realClient(getToken: () => string | null = () => SERVICE_TOKEN ?? null): ServiceClient {
  return createServiceClient({ baseUrl: SERVICE_URL!, getToken });
}

/** Deletes a remote site through the plain API, as a person would from the site list. */
async function deleteRemoteSite(remoteSiteId: string): Promise<void> {
  const response = await fetch(`${SERVICE_URL}/v1/sites/${remoteSiteId}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${SERVICE_TOKEN}` },
  });

  if (!response.ok && response.status !== 404) {
    throw new Error(`Could not delete the remote site (${response.status})`);
  }
}

/** Edits a stored content file and writes the site back, emitting one local change. */
async function editLocalContent(siteId: string, path: string, body: string): Promise<void> {
  const manifest = await getManifestById(siteId);
  if (!manifest) throw new Error(`No manifest for ${siteId}`);

  const files = await getSiteContentFiles(siteId);
  const file = files.find((entry) => entry.path === path);
  if (!file) throw new Error(`No content file ${path} for ${siteId}`);

  file.content = body;
  await saveSite({
    siteId,
    manifest,
    contentFiles: files,
    layoutFiles: await getSiteLayoutFiles(siteId),
    themeFiles: await getSiteThemeFiles(siteId),
    dataFiles: await getAllDataFiles(siteId),
  });
}

/**
 * Pushes as a second device would: pull the current revision, edit the named pages, then push
 * the source and a freshly built tree back at the revision that was pulled.
 */
async function pushAsSecondDevice(
  client: ServiceClient,
  remoteSiteId: string,
  baseRevision: number,
  edits: Record<string, string>,
): Promise<number> {
  const pulled = await pullRevision(client, remoteSiteId, baseRevision);
  const { site } = sourceTreeToSite(pulled.files);

  for (const file of site.contentFiles ?? []) {
    const next = edits[file.path];
    if (next !== undefined) file.content = next;
  }

  const { snapshot } = await siteToSourceTree(site, {});
  const { snapshot: built } = await buildPublicTree(site);
  const { revision } = await pushSnapshot(client, remoteSiteId, {
    baseRevision,
    source: snapshot,
    built,
  });

  return revision;
}

async function readRemoteFile(
  client: ServiceClient,
  remoteSiteId: string,
  revision: number,
  path: string,
): Promise<string | null> {
  const manifest = await client.getManifest(remoteSiteId, revision);
  const entry = manifest.source[path];
  if (!entry) return null;

  const blobs = await client.downloadBlobs(remoteSiteId, revision, [entry.hash]);
  const bytes = blobs.get(entry.hash);
  return bytes ? decoder.decode(bytes) : null;
}

async function builtBodies(
  client: ServiceClient,
  remoteSiteId: string,
  revision: number,
): Promise<string[]> {
  const manifest = await client.getManifest(remoteSiteId, revision);
  if (!manifest.built) return [];

  const hashes = [...new Set(Object.values(manifest.built).map((entry) => entry.hash))];
  const blobs = await client.downloadBlobs(remoteSiteId, revision, hashes);
  return [...blobs.values()].map((bytes) => decoder.decode(bytes));
}

describe.skipIf(!LIVE)('services sync against a local service', () => {
  const engines: SyncEngine[] = [];
  const stops: Array<() => void> = [];
  const remoteSiteIds: string[] = [];

  function makeEngine(client: ServiceClient, debounceMs?: number): SyncEngine {
    const engine = createSyncEngine({ client, debounceMs });
    engines.push(engine);
    return engine;
  }

  function startEngine(engine: SyncEngine): void {
    stops.push(engine.start());
  }

  beforeAll(async () => {
    await resetIndexedDbForTests();
  });

  beforeEach(async () => {
    for (const stop of stops.splice(0)) stop();
    engines.length = 0;
    resetInMemoryBlobStore();
    useServicesSyncStore.setState({ statuses: {} });
    await clearMetadataStore('servicesSyncState');
    await delay(25);
    await clearMetadataStore('servicesSyncState');
    useServicesSyncStore.setState({ statuses: {} });
  });

  afterEach(async () => {
    for (const stop of stops.splice(0)) stop();
    for (const remoteSiteId of remoteSiteIds.splice(0)) {
      await deleteRemoteSite(remoteSiteId);
    }
  });

  test('connect pushes revision 1 with source and built trees that download byte for byte', async () => {
    const client = realClient();
    const suffix = randomSuffix();
    const siteId = `live-connect-${suffix}`;
    const site = makeSite(siteId, `Live Connect ${suffix}`);
    await saveSite(site);

    const engine = makeEngine(client);
    await engine.connect(siteId);

    const state = await servicesSyncState.get(siteId);
    expect(state).not.toBeNull();
    const remoteSiteId = state!.remoteSiteId;
    remoteSiteIds.push(remoteSiteId);

    expect(state).toMatchObject({
      lastSyncedRevision: 1,
      pending: false,
      status: 'synced',
    });
    expect(statusOf(siteId)).toBe('synced');

    const remote = await client.getSite(remoteSiteId);
    expect(remote.currentRevision).toBe(1);
    expect(remote.name).toBe(`Live Connect ${suffix}`);

    const manifest = await client.getManifest(remoteSiteId, 1);
    expect(manifest.source['manifest.json']).toBeDefined();
    expect(manifest.source['content/home.md']).toBeDefined();
    expect(manifest.source['content/about.md']).toBeDefined();
    expect(manifest.source['content/draft.md']).toBeDefined();
    expect(manifest.built).toBeDefined();
    expect(manifest.built!['index.html']).toBeDefined();

    // The remote source tree is exactly the local one: same paths, sizes and hashes.
    const local = await loadLocalSnapshot(siteId);
    expect(manifest.source).toEqual(local.snapshot.index);

    // Every source blob downloads and hashes back to the manifest's hash.
    const sourceHashes = [...new Set(Object.values(manifest.source).map((entry) => entry.hash))];
    const sourceBlobs = await client.downloadBlobs(remoteSiteId, 1, sourceHashes);
    expect(sourceBlobs.size).toBe(sourceHashes.length);

    for (const [path, entry] of Object.entries(manifest.source)) {
      const bytes = sourceBlobs.get(entry.hash);
      expect(bytes, path).toBeDefined();
      expect(bytes!.length).toBe(entry.size);
      expect(await sha256Hex(bytes!)).toBe(entry.hash);
    }

    const builtHashes = [...new Set(Object.values(manifest.built!).map((entry) => entry.hash))];
    const builtBlobs = await client.downloadBlobs(remoteSiteId, 1, builtHashes);
    for (const [path, entry] of Object.entries(manifest.built!)) {
      const bytes = builtBlobs.get(entry.hash);
      expect(bytes, path).toBeDefined();
      expect(await sha256Hex(bytes!)).toBe(entry.hash);
    }

    // A draft is in the source tree but never in the built tree.
    const bodies = [...builtBlobs.values()].map((bytes) => decoder.decode(bytes));
    expect(bodies.join('\n')).not.toContain('DRAFT-ONLY');
  });

  test('a content edit syncs after the debounce and a draft edit carries the built tree forward', async () => {
    const client = realClient();
    const suffix = randomSuffix();
    const siteId = `live-edit-${suffix}`;
    await saveSite(makeSite(siteId, `Live Edit ${suffix}`));

    let remoteReads = 0;
    const countingClient: ServiceClient = {
      ...client,
      getSite: async (id) => {
        remoteReads += 1;
        return client.getSite(id);
      },
    };

    const engine = makeEngine(countingClient, 40);
    await engine.connect(siteId);
    const remoteSiteId = (await servicesSyncState.get(siteId))!.remoteSiteId;
    remoteSiteIds.push(remoteSiteId);

    startEngine(engine);
    await waitFor(
      () => remoteReads >= 1 && statusOf(siteId) === 'synced',
      'the start cycle to settle',
    );

    await editLocalContent(siteId, 'content/home.md', 'EDITED\nbeta\ngamma');
    await waitFor(
      async () => (await client.getSite(remoteSiteId)).currentRevision === 2,
      'the debounced push of the content edit',
    );
    await waitFor(() => statusOf(siteId) === 'synced', 'the content edit to finish syncing');

    const second = await client.getManifest(remoteSiteId, 2);
    expect(await readRemoteFile(client, remoteSiteId, 2, 'content/home.md')).toContain('EDITED');
    expect(second.built).toBeDefined();

    const builtBefore = second.built;

    await editLocalContent(siteId, 'content/draft.md', 'alpha\nbeta\ngamma\nDRAFT EDITED');
    await waitFor(
      async () => (await client.getSite(remoteSiteId)).currentRevision === 3,
      'the debounced push of the draft edit',
    );
    await waitFor(() => statusOf(siteId) === 'synced', 'the draft edit to finish syncing');

    const third = await client.getManifest(remoteSiteId, 3);
    expect(await readRemoteFile(client, remoteSiteId, 3, 'content/draft.md')).toContain(
      'DRAFT EDITED',
    );
    // The draft edit changed source only; the built tree is carried forward unchanged.
    expect(third.built).toEqual(builtBefore);

    const bodies = await builtBodies(client, remoteSiteId, 3);
    expect(bodies.length).toBeGreaterThan(0);
    expect(bodies.join('\n')).not.toContain('DRAFT EDITED');
  });

  test('a second device editing a different page merges and keeps both edits', async () => {
    const client = realClient();
    const suffix = randomSuffix();
    const siteId = `live-different-${suffix}`;
    await saveSite(makeSite(siteId, `Live Different ${suffix}`));

    const engine = makeEngine(client);
    await engine.connect(siteId);
    const remoteSiteId = (await servicesSyncState.get(siteId))!.remoteSiteId;
    remoteSiteIds.push(remoteSiteId);

    await editLocalContent(siteId, 'content/home.md', 'LOCAL HOME\nbeta\ngamma');
    const deviceRevision = await pushAsSecondDevice(client, remoteSiteId, 1, {
      'content/about.md': 'REMOTE ABOUT\nbeta\ngamma',
    });
    expect(deviceRevision).toBe(2);

    await engine.syncNow(siteId);

    expect(await getLocalContent(siteId, 'content/home.md')).toBe('LOCAL HOME\nbeta\ngamma');
    expect(await getLocalContent(siteId, 'content/about.md')).toBe('REMOTE ABOUT\nbeta\ngamma');
    expect(statusOf(siteId)).toBe('synced');
    expect((await servicesSyncState.get(siteId))?.pending).toBe(false);

    const remote = await client.getSite(remoteSiteId);
    expect(remote.currentRevision).toBe(3);
    expect(await readRemoteFile(client, remoteSiteId, 3, 'content/home.md')).toContain(
      'LOCAL HOME',
    );
    expect(await readRemoteFile(client, remoteSiteId, 3, 'content/about.md')).toContain(
      'REMOTE ABOUT',
    );
  });

  test('a second device editing the same lines conflicts, accept-remote converges, and a later push succeeds', async () => {
    const client = realClient();
    const suffix = randomSuffix();
    const siteId = `live-conflict-${suffix}`;
    await saveSite(makeSite(siteId, `Live Conflict ${suffix}`));

    const engine = makeEngine(client);
    await engine.connect(siteId);
    const remoteSiteId = (await servicesSyncState.get(siteId))!.remoteSiteId;
    remoteSiteIds.push(remoteSiteId);

    await editLocalContent(siteId, 'content/home.md', 'alpha\nBETA-LOCAL\ngamma');
    await pushAsSecondDevice(client, remoteSiteId, 1, {
      'content/home.md': 'alpha\nBETA-REMOTE\ngamma',
    });

    await engine.syncNow(siteId);

    const conflictEntry = useServicesSyncStore.getState().statuses[siteId];
    expect(conflictEntry.status).toBe('conflict');
    expect(conflictEntry.conflicts).toEqual(['content/home.md']);
    expect((await servicesSyncState.get(siteId))?.pending).toBe(true);
    expect(await getLocalContent(siteId, 'content/home.md')).toBe(
      'alpha\nBETA-LOCAL\ngamma',
    );

    await engine.resolveConflicts(siteId, { 'content/home.md': 'accept-remote' });

    expect(await getLocalContent(siteId, 'content/home.md')).toBe(
      'alpha\nBETA-REMOTE\ngamma',
    );
    await waitFor(() => statusOf(siteId) === 'synced', 'the resolved conflict to settle');
    expect(useServicesSyncStore.getState().statuses[siteId].conflicts ?? []).toEqual([]);

    const beforePush = (await client.getSite(remoteSiteId)).currentRevision;
    await editLocalContent(siteId, 'content/about.md', 'alpha\nbeta\nAFTER CONFLICT');
    await engine.syncNow(siteId);

    expect(statusOf(siteId)).toBe('synced');
    const afterPush = (await client.getSite(remoteSiteId)).currentRevision;
    expect(afterPush).toBeGreaterThan(beforePush!);
    expect(await readRemoteFile(client, remoteSiteId, afterPush!, 'content/about.md')).toContain(
      'AFTER CONFLICT',
    );
  });

  test('openRemote recreates a deleted local site with the manifest siteId and the same hashes', async () => {
    const client = realClient();
    const suffix = randomSuffix();
    const siteId = `live-reopen-${suffix}`;
    await saveSite(makeSite(siteId, `Live Reopen ${suffix}`));

    const engine = makeEngine(client);
    await engine.connect(siteId);
    const remoteSiteId = (await servicesSyncState.get(siteId))!.remoteSiteId;
    remoteSiteIds.push(remoteSiteId);

    const beforeDelete = await loadLocalSnapshot(siteId);
    const remote = await client.getSite(remoteSiteId);
    const revision = remote.currentRevision!;

    await deleteSite(siteId);
    expect(await getManifestById(siteId)).toBeNull();
    expect(await servicesSyncState.get(siteId)).toBeNull();

    const reopened = await engine.openRemote(remoteSiteId);

    expect(reopened).toEqual({ siteId });
    expect((await getManifestById(siteId))?.siteId).toBe(siteId);

    const afterOpen = await loadLocalSnapshot(siteId);
    expect(afterOpen.snapshot.index).toEqual(beforeDelete.snapshot.index);

    const manifest = await client.getManifest(remoteSiteId, revision);
    expect(afterOpen.snapshot.index).toEqual(manifest.source);
    expect(afterOpen.snapshot.index['content/home.md']).toBeDefined();
    expect(afterOpen.snapshot.index['content/draft.md']).toBeDefined();

    const state = await servicesSyncState.get(siteId);
    expect(state).toMatchObject({
      remoteSiteId,
      lastSyncedRevision: revision,
      pending: false,
      status: 'synced',
    });
  });

  test('a file over 25 MB is skipped and reported while the rest syncs, and a 5001-path push is refused before any network call', async () => {
    const client = realClient();
    const suffix = randomSuffix();
    const siteId = `live-oversize-${suffix}`;
    await saveSite(makeSite(siteId, `Live Oversize ${suffix}`));

    const imagePath = 'assets/originals/huge.png';
    await saveAllImageAssetsForSite(siteId, {
      [imagePath]: new Blob([new Uint8Array(26 * 1024 * 1024)]),
    });

    const engine = makeEngine(client);
    await engine.connect(siteId);
    const remoteSiteId = (await servicesSyncState.get(siteId))!.remoteSiteId;
    remoteSiteIds.push(remoteSiteId);

    const skipped = useServicesSyncStore.getState().statuses[siteId].skipped ?? [];
    expect(skipped).toEqual([
      {
        path: `images/${imagePath}`,
        reason: 'too_large',
        size: 26 * 1024 * 1024,
      },
    ]);

    const first = await client.getManifest(remoteSiteId, 1);
    expect(first.source[`images/${imagePath}`]).toBeUndefined();
    expect(first.source['content/home.md']).toBeDefined();

    // The rest of the site still syncs after the skip.
    await editLocalContent(siteId, 'content/home.md', 'alpha\nbeta\nAFTER SKIP');
    await engine.syncNow(siteId);

    expect(statusOf(siteId)).toBe('synced');
    expect((await client.getSite(remoteSiteId)).currentRevision).toBe(2);
    expect(await readRemoteFile(client, remoteSiteId, 2, 'content/home.md')).toContain(
      'AFTER SKIP',
    );

    // A push of more than 5000 paths is refused by the client before any network call.
    let networkCalls = 0;
    const guarded = createServiceClient({
      baseUrl: SERVICE_URL!,
      getToken: () => SERVICE_TOKEN!,
      fetchImpl: (input, init) => {
        networkCalls += 1;
        return fetch(input, init);
      },
    });

    const index: TreeIndex = {};
    for (let number = 0; number < 5001; number += 1) {
      index[`content/file-${number}.md`] = { hash: `hash-${number}`, size: 1 };
    }

    await expect(
      pushSnapshot(guarded, remoteSiteId, {
        baseRevision: null,
        source: { index, files: new Map() },
      }),
    ).rejects.toMatchObject({ code: 'too_large' });
    expect(networkCalls).toBe(0);
  });

  test('an unauthorized token gives signed-out and keeps pending work', async () => {
    const goodClient = realClient();
    const suffix = randomSuffix();
    const siteId = `live-signed-out-${suffix}`;
    await saveSite(makeSite(siteId, `Live Signed Out ${suffix}`));

    // Count remote reads so the test can tell the fire-and-forget start cycle has settled
    // before it edits; the stored status is already "synced" from connect.
    let remoteReads = 0;
    const countingClient: ServiceClient = {
      ...goodClient,
      getSite: async (id) => {
        remoteReads += 1;
        return goodClient.getSite(id);
      },
    };

    const engine = makeEngine(countingClient, 60_000);
    await engine.connect(siteId);
    const remoteSiteId = (await servicesSyncState.get(siteId))!.remoteSiteId;
    remoteSiteIds.push(remoteSiteId);

    startEngine(engine);
    await waitFor(
      () => remoteReads >= 1 && statusOf(siteId) === 'synced',
      'the start cycle to settle',
    );

    await editLocalContent(siteId, 'content/home.md', 'alpha\nbeta\nUNSENT');
    await waitFor(
      async () => (await servicesSyncState.get(siteId))?.pending === true,
      'the local edit to be marked pending',
    );

    for (const stop of stops.splice(0)) stop();

    const badEngine = makeEngine(realClient(() => `${SERVICE_TOKEN}-wrong`));
    await badEngine.syncNow(siteId);

    expect(statusOf(siteId)).toBe('signed-out');
    const state = await servicesSyncState.get(siteId);
    expect(state).toMatchObject({ status: 'signed-out', pending: true });
    expect(await getLocalContent(siteId, 'content/home.md')).toBe('alpha\nbeta\nUNSENT');
    expect((await goodClient.getSite(remoteSiteId)).currentRevision).toBe(1);
  });
});

async function getLocalContent(siteId: string, path: string): Promise<string | undefined> {
  const files = await getSiteContentFiles(siteId);
  return files.find((file) => file.path === path)?.content;
}
