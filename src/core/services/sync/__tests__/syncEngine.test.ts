/**
 * The sync engine end to end against the in-memory service and fake IndexedDB.
 *
 * Two-device tests simulate the other device by pushing that device's tree to the fake service
 * directly (`pushDevice`): a second engine cannot own a second local site for the same remote,
 * because `applySnapshotToLocal` always stores the pulled site under the shared
 * `manifest.siteId`. The engine under test sees exactly what it would see from another device.
 *
 * IndexedDB is reset once per file and every test uses its own site ids: resetting per test
 * deadlocks fake-indexeddb. Timers are faked except `setImmediate`, which fake-indexeddb needs.
 */
import { createSiteFixture } from '@/test/support/siteFixtures';
import { resetIndexedDbForTests } from '@/test/support/storage';
import { resetInMemoryBlobStore } from '@/test/support/blobStorageStub';
import type * as StorageModule from '@/core/services/storage/siteStorage.service';
import type { LocalSiteData, ParsedMarkdownFile } from '@/core/types';
import {
  deleteContentFile,
  getAllDataFiles,
  getAllImageAssetsForSite,
  getManifestById,
  getSiteContentFiles,
  getSiteLayoutFiles,
  getSiteThemeFiles,
  listImageAssetPaths,
  saveAllImageAssetsForSite,
  saveContentFile,
  saveSite,
} from '@/core/services/localFileSystem.service';
import { clearMetadataStore } from '@/core/services/storage/siteStorage.service';
import {
  getAllCustomThemeFiles,
  getAllCustomThemes,
  getCustomThemeFileContent,
  saveCustomThemeBundle,
} from '@/core/services/assetStorage.service';
import { onSiteChange } from '@/core/services/sync/changeBus';
import { buildPublicTree, treeIndexHash } from '@/core/services/sync/builtTree';
import { ServiceError } from '@/core/services/sync/serviceClient';
import { pullRevision, pushSnapshot } from '@/core/services/sync/syncOps';
import { MAX_FILE_BYTES, siteToSourceTree, sourceTreeToSite } from '@/core/services/sync/treeMapper';
import { sha256Hex } from '@/core/services/sync/hash';
import type { SourceSnapshot } from '@/core/services/sync/types';
import { servicesSyncState, pendingRemoteDeletes, type ServicesSyncState } from '@/core/services/sync/syncState';
import { useServicesSyncStore } from '@/core/services/sync/servicesSyncStore';
import { gitSyncService } from '@/core/services/publishing/gitSync.service';
import { buildSiteBundle } from '@/core/services/siteBuilder.service';
import { useAppStore } from '@/core/state/useAppStore';
import * as localFileSystem from '@/core/services/localFileSystem.service';
import { createFakeServiceClient, type FakeServiceClient } from './fakeServiceClient';
import { createSyncEngine, LocalSiteExistsError, LocalSiteIdConflictError, withSiteSyncLock, type EditorHooks, type SyncEngine } from '../syncEngine';
import { notifySiteOpened, registerSyncEngine } from '../engineRegistry';
import { reportTermsAccepted } from '../termsGate';

const { toastErrorMock } = vi.hoisted(() => ({ toastErrorMock: vi.fn() }));

vi.mock('sonner', () => ({
  toast: { error: toastErrorMock, success: vi.fn(), warning: vi.fn(), info: vi.fn() },
}));

vi.mock('@/core/services/storage/siteStorage.service', async (importOriginal) => {
  const { stubBlobBackend } = await import('@/test/support/blobStorageStub');
  return stubBlobBackend(() => importOriginal<typeof StorageModule>());
});

/**
 * The engine tests are about which built tree the engine pushes, not the builder's HTML. A small
 * deterministic bundle derived from the publication-filtered snapshot keeps builds fast and makes
 * drafts, publishing and unpublishing observable as file-set changes.
 */
vi.mock('@/core/services/siteBuilder.service', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/core/services/siteBuilder.service')>();
  const { createPublicSiteSnapshot } = await import('@/core/services/builder/publication');

  return {
    ...actual,
    buildSiteBundle: vi.fn(async (site: LocalSiteData): Promise<Record<string, string>> => {
      const publicSite = createPublicSiteSnapshot(site);
      const bundle: Record<string, string> = {
        '404.html': '<html><body>Not found</body></html>',
      };

      for (const file of publicSite.contentFiles ?? []) {
        const dir = file.frontmatter.homepage === true ? '' : `${file.slug}/`;
        const title = String(file.frontmatter.title ?? '');
        bundle[`${dir}index.html`] =
          `<html><body><h1>${title}</h1><main>${file.content ?? ''}</main></body></html>`;
        bundle[`_site/${file.path}`] = `${title}\n${file.content ?? ''}`;
      }

      bundle['_site/manifest.json'] = JSON.stringify(publicSite.manifest);
      return bundle;
    }),
  };
});

const decoder = new TextDecoder();

function tick(): Promise<void> {
  return new Promise((resolve) => setImmediate(resolve));
}

async function flush(times = 10): Promise<void> {
  for (let index = 0; index < times; index += 1) {
    await tick();
  }
}

/**
 * Polls until the predicate holds, or fails after a real-time deadline. The sync code hashes
 * files with `crypto.subtle.digest`, which runs on the thread pool, so how many event-loop ticks
 * the work needs depends on the platform (Linux CI needs far more than a Mac). A tick count would
 * give up in milliseconds; `performance.now()` is not faked by the fake timers used here.
 */
async function flushUntil(
  predicate: () => boolean | Promise<boolean>,
  label = 'condition',
  timeoutMs = 10_000,
): Promise<void> {
  const deadline = performance.now() + timeoutMs;
  while (performance.now() < deadline) {
    if (await predicate()) return;
    await tick();
  }
  throw new Error(`Timed out waiting for ${label}`);
}

function storedStatus(siteId: string): string | undefined {
  return useServicesSyncStore.getState().statuses[siteId]?.status;
}

/**
 * Waits for the fire-and-forget start cycle to settle. Building the public tree makes the first
 * cycle slower, so a test that pushes as another device straight after `start()` must not race it.
 */
async function settleStart(fake: FakeServiceClient, siteId: string): Promise<void> {
  await flushUntil(
    () => fake.calls.getSite >= 1 && storedStatus(siteId) === 'synced',
    'start cycle settled',
  );
}

/** A two-content-page site whose pages share the same body, so line edits are easy to control. */
function lineSite(siteId: string): LocalSiteData {
  const site = createSiteFixture('basicSite', { siteId, title: 'Line Site' });

  site.contentFiles = [
    {
      path: 'content/home.md',
      slug: 'home',
      frontmatter: { title: 'Home', layout: 'page', homepage: true },
      content: 'alpha\nbeta\ngamma',
    },
    {
      path: 'content/about.md',
      slug: 'about',
      frontmatter: { title: 'About', layout: 'page' },
      content: 'alpha\nbeta\ngamma',
    },
  ];
  site.manifest = {
    ...site.manifest,
    structure: [
      { type: 'page', path: 'content/home.md', slug: 'home', title: 'Home' },
      { type: 'page', path: 'content/about.md', slug: 'about', title: 'About' },
    ],
  };

  return site;
}

/** `lineSite` plus a third page, so a new conflict can appear for a path that was not in the
 * original conflict set. */
function threePageSite(siteId: string): LocalSiteData {
  const site = lineSite(siteId);

  site.contentFiles = [
    ...(site.contentFiles ?? []),
    {
      path: 'content/extra.md',
      slug: 'extra',
      frontmatter: { title: 'Extra', layout: 'page' },
      content: 'alpha\nbeta\ngamma',
    },
  ];
  site.manifest = {
    ...site.manifest,
    structure: [
      ...(site.manifest.structure ?? []),
      { type: 'page', path: 'content/extra.md', slug: 'extra', title: 'Extra' },
    ],
  };

  return site;
}

/** `lineSite` whose manifest names `activeTheme`; custom themes are stored separately. */
function themeLineSite(siteId: string, activeTheme = 'editorial'): LocalSiteData {
  const site = lineSite(siteId);
  site.manifest = { ...site.manifest, theme: { name: activeTheme, config: {} } };
  return site;
}

/** `lineSite` plus a draft page, so draft-only edits can be pushed without a build. */
function draftSite(siteId: string): LocalSiteData {
  const site = lineSite(siteId);

  site.contentFiles = [
    ...(site.contentFiles ?? []),
    {
      path: 'content/draft.md',
      slug: 'draft',
      frontmatter: { title: 'Draft', layout: 'page', published: false },
      content: 'draft body',
    },
  ];
  site.manifest = {
    ...site.manifest,
    structure: [
      ...(site.manifest.structure ?? []),
      { type: 'page', path: 'content/draft.md', slug: 'draft', title: 'Draft' },
    ],
  };

  return site;
}

function conflictPaths(siteId: string): string[] {
  return useServicesSyncStore.getState().statuses[siteId]?.conflicts ?? [];
}

/** Edits a stored content file and writes the site back, which emits one local change event. */
async function editLocalContent(siteId: string, path: string, body: string): Promise<void> {
  const manifest = await getManifestById(siteId);
  if (!manifest) throw new Error(`No manifest for ${siteId}`);

  const files = await getSiteContentFiles(siteId);
  const file = files.find((entry) => entry.path === path);
  if (!file) throw new Error(`No content file ${path} for ${siteId}`);

  file.content = body;
  await saveSite({ siteId, manifest, contentFiles: files });
}

/** Like `editLocalContent`, but writes every other collection back instead of emptying them. */
async function editLocalContentKeepingCollections(
  siteId: string,
  path: string,
  body: string,
): Promise<void> {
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

/** Patches a stored content file's frontmatter (for publishing, unpublishing and the like). */
async function setLocalFrontmatter(
  siteId: string,
  path: string,
  patch: Record<string, unknown>,
): Promise<void> {
  const manifest = await getManifestById(siteId);
  if (!manifest) throw new Error(`No manifest for ${siteId}`);

  const files = await getSiteContentFiles(siteId);
  const file = files.find((entry) => entry.path === path);
  if (!file) throw new Error(`No content file ${path} for ${siteId}`);

  file.frontmatter = { ...file.frontmatter, ...patch };
  await saveSite({ siteId, manifest, contentFiles: files });
}

/** Saves the stored site with one extra data file, preserving the other collections. */
async function addLocalDataFile(siteId: string, path: string, content: string): Promise<void> {
  const manifest = await getManifestById(siteId);
  if (!manifest) throw new Error(`No manifest for ${siteId}`);

  await saveSite({
    siteId,
    manifest,
    contentFiles: await getSiteContentFiles(siteId),
    layoutFiles: await getSiteLayoutFiles(siteId),
    themeFiles: await getSiteThemeFiles(siteId),
    dataFiles: { ...(await getAllDataFiles(siteId)), [path]: content },
  });
}

/** Every built file body in a revision, decoded, for "is this content public?" assertions. */
async function builtBodies(
  fake: FakeServiceClient,
  remoteSiteId: string,
  revision: number,
): Promise<string[]> {
  const trees = fake.getRevision(remoteSiteId, revision);
  if (!trees?.built) return [];

  const hashes = [...new Set(Object.values(trees.built).map((entry) => entry.hash))];
  const blobs = await fake.downloadBlobs(remoteSiteId, revision, hashes);
  return [...blobs.values()].map((bytes) => decoder.decode(bytes));
}

/** Builds the tree another device would push: the pulled revision with selected bodies edited. */
/** Pushes, as another device would, the current revision with selected bodies edited. */
async function pushDevice(
  fake: FakeServiceClient,
  remoteSiteId: string,
  baseRevision: number,
  edits: Record<string, string>,
): Promise<number> {
  const pulled = await pullRevision(fake, remoteSiteId, baseRevision);
  const { site } = sourceTreeToSite(pulled.files);

  for (const file of site.contentFiles ?? []) {
    const next = edits[file.path];
    if (next !== undefined) file.content = next;
  }

  const { snapshot } = await siteToSourceTree(site, {});
  // Another device carries its built tree with every push, as this client does.
  const { snapshot: builtSnapshot } = await buildPublicTree(site);
  const { revision } = await pushSnapshot(fake, remoteSiteId, {
    baseRevision,
    source: snapshot,
    built: builtSnapshot,
  });
  return revision;
}

/** Pushes, as another device would, the current revision with its uploaded themes mutated. */
async function pushThemeDevice(
  fake: FakeServiceClient,
  remoteSiteId: string,
  baseRevision: number,
  mutate: (themes: Record<string, Record<string, string | Blob>>) => void,
): Promise<number> {
  const pulled = await pullRevision(fake, remoteSiteId, baseRevision);
  const { site } = sourceTreeToSite(pulled.files);
  const themes = site.customThemes ?? {};
  mutate(themes);

  const next: LocalSiteData = { ...site, customThemes: themes };
  const { snapshot } = await siteToSourceTree(next, {});
  const { snapshot: builtSnapshot } = await buildPublicTree(next);
  const { revision } = await pushSnapshot(fake, remoteSiteId, {
    baseRevision,
    source: snapshot,
    built: builtSnapshot,
  });
  return revision;
}

async function readRemoteFile(
  fake: FakeServiceClient,
  remoteSiteId: string,
  revision: number,
  path: string,
): Promise<string | null> {
  const trees = fake.getRevision(remoteSiteId, revision);
  const entry = trees?.source[path];
  if (!entry) return null;

  const bytes = await fake.downloadBlobs(remoteSiteId, revision, [entry.hash]);
  const data = bytes.get(entry.hash);
  return data ? decoder.decode(data) : null;
}

async function localContent(siteId: string, path: string): Promise<string | undefined> {
  const files: ParsedMarkdownFile[] = await getSiteContentFiles(siteId);
  return files.find((file) => file.path === path)?.content;
}

/** Replaces selected manifest keys in a source snapshot, as an older or untrusted device could. */
async function rewriteManifest(
  snapshot: SourceSnapshot,
  mutate: (manifest: Record<string, unknown>) => void,
): Promise<SourceSnapshot> {
  const files = new Map(snapshot.files);
  const manifest = JSON.parse(decoder.decode(files.get('manifest.json')!)) as Record<string, unknown>;
  mutate(manifest);
  const bytes = new TextEncoder().encode(`${JSON.stringify(manifest, null, 2)}\n`);
  files.set('manifest.json', bytes);
  const index = {
    ...snapshot.index,
    'manifest.json': { hash: await sha256Hex(bytes), size: bytes.length },
  };
  return { index, files };
}

async function connectEngine(
  siteId: string,
  site: LocalSiteData,
  options: {
    client?: FakeServiceClient;
    hooks?: EditorHooks;
    debounceMs?: number;
    backoffStartMs?: number;
    backoffMaxMs?: number;
  } = {},
): Promise<{ fake: FakeServiceClient; engine: SyncEngine; remoteSiteId: string }> {
  const fake = options.client ?? createFakeServiceClient();
  const engine = createSyncEngine({
    client: fake,
    hooks: options.hooks,
    debounceMs: options.debounceMs,
    backoffStartMs: options.backoffStartMs,
    backoffMaxMs: options.backoffMaxMs,
  });

  await saveSite(site);
  await engine.connect(siteId);

  const state = await servicesSyncState.get(siteId);
  if (!state) throw new Error('connect did not store sync state');

  return { fake, engine, remoteSiteId: state.remoteSiteId };
}

function storedState(siteId: string): Promise<ServicesSyncState | null> {
  return servicesSyncState.get(siteId);
}

function stateFor(siteId: string): ServicesSyncState {
  return {
    siteId,
    remoteSiteId: `remote-${siteId}`,
    lastSyncedRevision: 1,
    baseIndex: { 'manifest.json': { hash: 'aa', size: 1 } },
    lastBuiltHash: null,
    pending: false,
    status: 'synced',
    lastError: null,
    lastSyncedAt: 1,
  };
}

describe('sync engine', () => {
  beforeAll(async () => {
    await resetIndexedDbForTests();
  });

  beforeEach(async () => {
    resetInMemoryBlobStore();
    useServicesSyncStore.setState({ statuses: {} });
    registerSyncEngine(null);
    // Fresh sync states per test without resetting IndexedDB: a wake-up pass over old sites
    // would otherwise cycle other tests' sites against this test's fake service. A previous test's
    // cycle may still be finishing asynchronously (building a tree takes ticks), so let it settle
    // and clear the state it writes late too.
    await clearMetadataStore('servicesSyncState');
    await flush(50);
    await clearMetadataStore('servicesSyncState');
    useServicesSyncStore.setState({ statuses: {} });
    toastErrorMock.mockClear();
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
  });

  afterEach(() => {
    registerSyncEngine(null);
    vi.clearAllTimers();
    vi.useRealTimers();
  });

  test('connect creates a remote site, pushes revision 1 and stores the state', async () => {
    const fake = createFakeServiceClient();
    const engine = createSyncEngine({ client: fake });
    const site = createSiteFixture('basicSite', { siteId: 'connect-site' });
    await saveSite(site);

    await engine.connect('connect-site');

    expect(fake.calls.createSite).toBe(1);
    const remote = await fake.getSite('fake-site-1');
    expect(remote.name).toBe('Basic Site');
    expect(remote.currentRevision).toBe(1);

    const state = await storedState('connect-site');
    expect(state).toMatchObject({
      remoteSiteId: 'fake-site-1',
      role: 'owner',
      lastSyncedRevision: 1,
      pending: false,
      status: 'synced',
    });
    expect(state?.baseIndex).toEqual(fake.getRevision('fake-site-1', 1)?.source);
    expect(storedStatus('connect-site')).toBe('synced');
  });

  test('connect reports upload progress for the files the service was missing', async () => {
    const fake = createFakeServiceClient();
    const engine = createSyncEngine({ client: fake });
    await saveSite(createSiteFixture('basicSite', { siteId: 'progress-site' }));

    const progress: Array<{ done: number; total: number }> = [];
    await engine.connect('progress-site', {
      slug: 'progress-address',
      onProgress: (next) => progress.push({ ...next }),
    });

    // A fresh site has nothing stored, so every file in both trees is uploaded exactly once.
    const total = fake.uploadedHashes.length;
    expect(total).toBeGreaterThan(0);
    expect(progress[0]).toEqual({ done: 0, total });
    expect(progress[progress.length - 1]).toEqual({ done: total, total });
    expect(progress.map((entry) => entry.done)).toEqual(
      Array.from({ length: total + 1 }, (_, index) => index),
    );
    expect(progress.every((entry) => entry.total === total)).toBe(true);
  });

  test('connect passes the chosen address to the service, and none when it is not given', async () => {
    const fake = createFakeServiceClient();
    const createSite = vi.spyOn(fake, 'createSite');
    const engine = createSyncEngine({ client: fake });
    await saveSite(createSiteFixture('basicSite', { siteId: 'slug-site' }));
    await saveSite(createSiteFixture('basicSite', { siteId: 'no-slug-site' }));

    await engine.connect('slug-site', { slug: 'my-address' });
    await engine.connect('no-slug-site');

    expect(createSite).toHaveBeenNthCalledWith(1, 'Basic Site', 'my-address');
    expect(createSite).toHaveBeenNthCalledWith(2, 'Basic Site', undefined);
  });

  test('a content change pushes once after the debounce, not per change', async () => {
    const { fake, engine, remoteSiteId } = await connectEngine(
      'debounce-site',
      lineSite('debounce-site'),
    );
    const stop = engine.start();
    await flush(100);

    try {
      await editLocalContent('debounce-site', 'content/home.md', 'one\nbeta\ngamma');
      await vi.advanceTimersByTimeAsync(1000);
      await editLocalContent('debounce-site', 'content/home.md', 'two\nbeta\ngamma');

      await vi.advanceTimersByTimeAsync(4999);
      expect(fake.revisionCount(remoteSiteId)).toBe(1);

      await vi.advanceTimersByTimeAsync(1);
      await flushUntil(() => storedStatus('debounce-site') === 'synced', 'push after debounce');

      expect(fake.revisionCount(remoteSiteId)).toBe(2);
      expect(await readRemoteFile(fake, remoteSiteId, 2, 'content/home.md')).toContain('two');
    } finally {
      stop();
    }
  });

  test("openRemote on a second device pulls revision 1, creates the local site with the manifest's siteId and stores the state", async () => {
    const fake = createFakeServiceClient();
    const origin = createSiteFixture('basicSite', { siteId: 'remote-origin' });
    const remote = fake.addSite('Remote Origin');
    const { snapshot } = await siteToSourceTree(origin, {});
    await pushSnapshot(fake, remote.id, { baseRevision: null, source: snapshot });

    const engine = createSyncEngine({ client: fake });
    const result = await engine.openRemote(remote.id);

    expect(result).toEqual({ siteId: 'remote-origin' });
    expect(await getManifestById('remote-origin')).toMatchObject({ siteId: 'remote-origin' });
    expect(await localContent('remote-origin', 'content/home.md')).toContain('Sparktype');

    const state = await storedState('remote-origin');
    expect(state).toMatchObject({
      remoteSiteId: remote.id,
      lastSyncedRevision: 1,
      pending: false,
      status: 'synced',
    });
    expect(storedStatus('remote-origin')).toBe('synced');
  });

  test('openRemote reports each downloaded file through onProgress', async () => {
    const fake = createFakeServiceClient();
    const origin = createSiteFixture('basicSite', { siteId: 'progress-origin' });
    const remote = fake.addSite('Progress Origin');
    const { snapshot } = await siteToSourceTree(origin, {});
    await pushSnapshot(fake, remote.id, { baseRevision: null, source: snapshot });

    const progress: Array<{ done: number; total: number }> = [];
    const engine = createSyncEngine({ client: fake });
    await engine.openRemote(remote.id, {
      onProgress: (next) => progress.push({ ...next }),
    });

    const total = Object.keys(snapshot.index).length;
    expect(progress.length).toBe(total + 1);
    expect(progress[0]).toEqual({ done: 0, total });
    expect(progress[progress.length - 1]).toEqual({ done: total, total });
    expect(progress.map((entry) => entry.done)).toEqual(
      Array.from({ length: total + 1 }, (_, index) => index),
    );
  });

  test('openRemote refuses when the tree site id belongs to a different local site and changes nothing', async () => {
    const fake = createFakeServiceClient();
    const origin = createSiteFixture('basicSite', { siteId: 'existing-local' });
    const remote = fake.addSite('Existing Local');
    const { snapshot } = await siteToSourceTree(origin, {});
    await pushSnapshot(fake, remote.id, { baseRevision: null, source: snapshot });

    const kept = createSiteFixture('basicSite', { siteId: 'existing-local', title: 'Kept Local' });
    await saveSite(kept);
    const keptContent = await localContent('existing-local', 'content/home.md');

    const engine = createSyncEngine({ client: fake });
    const error = await engine.openRemote(remote.id).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(LocalSiteIdConflictError);
    expect((error as Error).message).toBe(
      "This cloud site's data belongs to a different site on this device, so it can't be opened here.",
    );

    await expect(storedState('existing-local')).resolves.toBeNull();
    expect((await getManifestById('existing-local'))?.title).toBe('Kept Local');
    expect(await localContent('existing-local', 'content/home.md')).toBe(keptContent);
  });

  test('openRemote treats a remote already linked to a local site as on this device, even if the tree id changed', async () => {
    const { fake, engine, remoteSiteId } = await connectEngine('already-linked', lineSite('already-linked'));
    const pulled = await pullRevision(fake, remoteSiteId, 1);
    const tampered = await rewriteManifest(pulled, (manifest) => {
      manifest.siteId = 'different-local';
    });
    await pushSnapshot(fake, remoteSiteId, { baseRevision: 1, source: tampered });

    const error = await engine.openRemote(remoteSiteId).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(LocalSiteExistsError);
    expect((error as LocalSiteExistsError).siteId).toBe('already-linked');
    expect(await getManifestById('different-local')).toBeNull();
    await expect(storedState('different-local')).resolves.toBeNull();
    expect(await localContent('already-linked', 'content/home.md')).toBe('alpha\nbeta\ngamma');
  });

  test('a pull whose manifest has another siteId changes only the linked site', async () => {
    const { fake, engine, remoteSiteId } = await connectEngine('linked-site', lineSite('linked-site'));
    const other = createSiteFixture('basicSite', { siteId: 'other-site', title: 'Other Site' });
    other.contentFiles = [
      {
        path: 'content/home.md',
        slug: 'home',
        frontmatter: { title: 'Other home', layout: 'page' },
        content: 'Other site stays put',
      },
    ];
    await saveSite(other);

    const pulled = await pullRevision(fake, remoteSiteId, 1);
    const { site } = sourceTreeToSite(pulled.files);
    const home = site.contentFiles?.find((file) => file.path === 'content/home.md');
    if (!home) throw new Error('missing home');
    home.content = 'PULLED FROM OTHER SITE';
    site.manifest = { ...site.manifest, siteId: 'other-site', title: 'Pulled title' };
    const { snapshot } = await siteToSourceTree(site, {});
    const { snapshot: builtSnapshot } = await buildPublicTree(site);
    await pushSnapshot(fake, remoteSiteId, {
      baseRevision: 1,
      source: snapshot,
      built: builtSnapshot,
    });

    await engine.syncNow('linked-site');

    expect(storedStatus('linked-site')).toBe('synced');
    expect(useServicesSyncStore.getState().statuses['linked-site']?.conflicts ?? []).toEqual([]);
    expect((await getManifestById('linked-site'))?.siteId).toBe('linked-site');
    expect((await getManifestById('linked-site'))?.title).toBe('Pulled title');
    expect(await localContent('linked-site', 'content/home.md')).toBe('PULLED FROM OTHER SITE');

    expect((await getManifestById('other-site'))?.title).toBe('Other Site');
    expect(await localContent('other-site', 'content/home.md')).toBe('Other site stays put');
    await expect(storedState('other-site')).resolves.toBeNull();

    const latest = fake.revisionCount(remoteSiteId);
    const remoteManifest = await readRemoteFile(fake, remoteSiteId, latest, 'manifest.json');
    expect(JSON.parse(remoteManifest!).siteId).toBe('linked-site');
  });

  test('a push strips the device publishingConfig from the source and built trees', async () => {
    const fake = createFakeServiceClient();
    const engine = createSyncEngine({ client: fake });
    const site = createSiteFixture('basicSite', { siteId: 'publishing-strip' });
    site.manifest.publishingConfig = {
      provider: 'github',
      github: { owner: 'device-owner', repo: 'device-repo' },
    };
    await saveSite(site);

    await engine.connect('publishing-strip');

    const remote = await fake.getSite('fake-site-1');
    const revision = fake.getRevision(remote.id, remote.currentRevision!)!;
    const hashes = [
      revision.source['manifest.json']?.hash,
      revision.built?.['_site/manifest.json']?.hash,
    ].filter((hash): hash is string => Boolean(hash));
    expect(hashes.length).toBeGreaterThanOrEqual(1);
    const blobs = await fake.downloadBlobs(remote.id, remote.currentRevision!, hashes);
    expect(blobs.size).toBeGreaterThanOrEqual(1);
    for (const bytes of blobs.values()) {
      const text = decoder.decode(bytes);
      expect(text).not.toContain('device-owner');
      expect(JSON.parse(text)).not.toHaveProperty('publishingConfig');
    }
    expect(revision.built?.['_site/manifest.json']).toBeDefined();
  });

  test('a pull ignores a remote publishingConfig, keeps the device one and never conflicts', async () => {
    const fake = createFakeServiceClient();
    const remote = fake.addSite('Legacy Publishing');
    const legacy = createSiteFixture('basicSite', { siteId: 'publishing-legacy', title: 'Legacy Site' });
    const { snapshot: baseSnapshot } = await siteToSourceTree(legacy, {});
    const base = await rewriteManifest(baseSnapshot, (manifest) => {
      manifest.publishingConfig = { provider: 'netlify', netlify: { siteId: 'old-target' } };
    });
    await pushSnapshot(fake, remote.id, { baseRevision: null, source: base });

    const local = createSiteFixture('basicSite', { siteId: 'publishing-legacy', title: 'Legacy Site' });
    local.manifest.publishingConfig = {
      provider: 'github',
      github: { owner: 'device-owner', repo: 'device-repo' },
    };
    await saveSite(local);
    await servicesSyncState.save({
      siteId: 'publishing-legacy',
      remoteSiteId: remote.id,
      lastSyncedRevision: 1,
      baseIndex: base.index,
      lastBuiltHash: null,
      lastPublicHash: null,
      lastBuiltIndex: null,
      pending: false,
      status: 'synced',
      lastError: null,
      lastSyncedAt: 1,
    });

    const rev2 = await rewriteManifest(base, (manifest) => {
      manifest.publishingConfig = { provider: 'netlify', netlify: { siteId: 'remote-target' } };
    });
    await pushSnapshot(fake, remote.id, { baseRevision: 1, source: rev2 });

    const engine = createSyncEngine({ client: fake });
    await engine.syncNow('publishing-legacy');

    expect(storedStatus('publishing-legacy')).toBe('synced');
    expect(useServicesSyncStore.getState().statuses['publishing-legacy']?.conflicts ?? []).toEqual([]);
    const state = await servicesSyncState.get('publishing-legacy');
    expect(state?.status).toBe('synced');
    expect(state?.pending).toBe(false);
    expect((await getManifestById('publishing-legacy'))?.publishingConfig).toEqual(
      local.manifest.publishingConfig,
    );

    const latest = fake.revisionCount(remote.id);
    expect(latest).toBeGreaterThan(2);
    const remoteManifest = await readRemoteFile(fake, remote.id, latest, 'manifest.json');
    const parsed = JSON.parse(remoteManifest!);
    expect(parsed).not.toHaveProperty('publishingConfig');
  });

  test('openRemote ignores a pulled publishingConfig on first open', async () => {
    const fake = createFakeServiceClient();
    const origin = createSiteFixture('basicSite', { siteId: 'open-publishing' });
    const { snapshot } = await siteToSourceTree(origin, {});
    const withConfig = await rewriteManifest(snapshot, (manifest) => {
      manifest.publishingConfig = {
        provider: 'github',
        github: { owner: 'pulled-owner', repo: 'pulled-repo' },
      };
    });
    const remote = fake.addSite('Open Publishing');
    await pushSnapshot(fake, remote.id, { baseRevision: null, source: withConfig });

    const engine = createSyncEngine({ client: fake });
    const result = await engine.openRemote(remote.id);

    expect(result).toEqual({ siteId: 'open-publishing' });
    expect((await getManifestById('open-publishing'))?.publishingConfig).toBeUndefined();
  });

  test('two devices editing different files merge without conflict', async () => {
    const { fake, engine, remoteSiteId } = await connectEngine(
      'merge-files',
      lineSite('merge-files'),
    );

    await editLocalContent('merge-files', 'content/home.md', 'local home\nbeta\ngamma');
    await pushDevice(fake, remoteSiteId, 1, {
      'content/about.md': 'remote about\nbeta\ngamma',
    });

    await engine.syncNow('merge-files');

    expect(await localContent('merge-files', 'content/home.md')).toBe('local home\nbeta\ngamma');
    expect(await localContent('merge-files', 'content/about.md')).toBe('remote about\nbeta\ngamma');

    expect(fake.revisionCount(remoteSiteId)).toBe(3);
    expect(await readRemoteFile(fake, remoteSiteId, 3, 'content/home.md')).toContain('local home');
    expect(await readRemoteFile(fake, remoteSiteId, 3, 'content/about.md')).toContain('remote about');

    const state = await storedState('merge-files');
    expect(state).toMatchObject({ lastSyncedRevision: 3, pending: false, status: 'synced' });
    expect(storedStatus('merge-files')).toBe('synced');
  });

  test('two devices editing different lines of the same page merge', async () => {
    const { fake, engine, remoteSiteId } = await connectEngine(
      'merge-lines',
      lineSite('merge-lines'),
    );

    await editLocalContent('merge-lines', 'content/home.md', 'ALPHA\nbeta\ngamma');
    await pushDevice(fake, remoteSiteId, 1, { 'content/home.md': 'alpha\nbeta\nGAMMA' });

    await engine.syncNow('merge-lines');

    expect(await localContent('merge-lines', 'content/home.md')).toBe('ALPHA\nbeta\nGAMMA');
    expect(fake.revisionCount(remoteSiteId)).toBe(3);
    expect(await readRemoteFile(fake, remoteSiteId, 3, 'content/home.md')).toContain('ALPHA');

    expect(storedStatus('merge-lines')).toBe('synced');
    expect((await storedState('merge-lines'))?.pending).toBe(false);
  });

  test('two devices editing the same line report a conflict and stop pushing; resolveConflicts accepts a mix of local and remote', async () => {
    const { fake, engine, remoteSiteId } = await connectEngine(
      'conflict-site',
      lineSite('conflict-site'),
    );

    await editLocalContent('conflict-site', 'content/home.md', 'alpha\nBETA-LOCAL\ngamma');
    await editLocalContent('conflict-site', 'content/about.md', 'alpha\nBETA-LOCAL\ngamma');
    await pushDevice(fake, remoteSiteId, 1, {
      'content/home.md': 'alpha\nBETA-REMOTE\ngamma',
      'content/about.md': 'alpha\nBETA-REMOTE\ngamma',
    });

    await engine.syncNow('conflict-site');

    const entry = useServicesSyncStore.getState().statuses['conflict-site'];
    expect(entry.status).toBe('conflict');
    expect([...(entry.conflicts ?? [])].sort()).toEqual(['content/about.md', 'content/home.md']);
    expect(fake.revisionCount(remoteSiteId)).toBe(2);
    expect((await storedState('conflict-site'))?.pending).toBe(true);
    expect(await localContent('conflict-site', 'content/home.md')).toBe(
      'alpha\nBETA-LOCAL\ngamma',
    );

    await expect(
      engine.resolveConflicts('conflict-site', { 'content/home.md': 'keep-local' }),
    ).resolves.toBeUndefined();
    expect(storedStatus('conflict-site')).toBe('conflict');

    await engine.resolveConflicts('conflict-site', {
      'content/home.md': 'keep-local',
      'content/about.md': 'accept-remote',
    });

    expect(await localContent('conflict-site', 'content/home.md')).toBe(
      'alpha\nBETA-LOCAL\ngamma',
    );
    expect(await localContent('conflict-site', 'content/about.md')).toBe(
      'alpha\nBETA-REMOTE\ngamma',
    );

    expect(fake.revisionCount(remoteSiteId)).toBe(3);
    expect(await readRemoteFile(fake, remoteSiteId, 3, 'content/home.md')).toContain(
      'BETA-LOCAL',
    );
    expect(await readRemoteFile(fake, remoteSiteId, 3, 'content/about.md')).toContain(
      'BETA-REMOTE',
    );

    expect(storedStatus('conflict-site')).toBe('synced');
    const state = await storedState('conflict-site');
    expect(state).toMatchObject({ lastSyncedRevision: 3, pending: false, status: 'synced' });
  });

  test('conflict choices submitted after a reload are applied by the next cycle', async () => {
    const siteId = 'reload-choices';
    const { fake, engine, remoteSiteId } = await connectEngine(siteId, lineSite(siteId));

    await editLocalContent(siteId, 'content/home.md', 'alpha\nBETA-LOCAL\ngamma');
    await pushDevice(fake, remoteSiteId, 1, {
      'content/home.md': 'alpha\nBETA-REMOTE\ngamma',
    });
    await engine.syncNow(siteId);
    expect(storedStatus(siteId)).toBe('conflict');

    // The dialog state is gone (the app reloaded); a fresh engine only knows the site id.
    const afterReload = createSyncEngine({ client: fake });
    await afterReload.resolveConflicts(siteId, { 'content/home.md': 'accept-remote' });

    expect(storedStatus(siteId)).toBe('synced');
    expect(await localContent(siteId, 'content/home.md')).toBe('alpha\nBETA-REMOTE\ngamma');
    const latest = fake.revisionCount(remoteSiteId);
    expect(await readRemoteFile(fake, remoteSiteId, latest, 'content/home.md')).toContain(
      'BETA-REMOTE',
    );
    expect((await storedState(siteId))?.pending).toBe(false);
  });

  test('a stale commit pulls, merges and retries', async () => {
    const { fake, engine, remoteSiteId } = await connectEngine(
      'stale-site',
      lineSite('stale-site'),
    );

    await editLocalContent('stale-site', 'content/home.md', 'local home\nbeta\ngamma');

    let firstCommit = true;
    fake.failures.commit = async () => {
      if (!firstCommit) return;
      firstCommit = false;
      await pushDevice(fake, remoteSiteId, 1, {
        'content/about.md': 'remote about\nbeta\ngamma',
      });
      throw new ServiceError('stale', 409);
    };

    await engine.syncNow('stale-site');

    expect(firstCommit).toBe(false);
    expect(fake.revisionCount(remoteSiteId)).toBe(3);
    expect(await localContent('stale-site', 'content/home.md')).toBe('local home\nbeta\ngamma');
    expect(await localContent('stale-site', 'content/about.md')).toBe(
      'remote about\nbeta\ngamma',
    );

    const state = await storedState('stale-site');
    expect(state).toMatchObject({ lastSyncedRevision: 3, pending: false, status: 'synced' });
  });

  test('an applied pull does not trigger a push of itself', async () => {
    const { fake, engine, remoteSiteId } = await connectEngine(
      'quiet-pull',
      lineSite('quiet-pull'),
    );

    await pushDevice(fake, remoteSiteId, 1, {
      'content/about.md': 'remote about\nbeta\ngamma',
    });

    const events: Array<[string, string]> = [];
    const unsubscribe = onSiteChange((siteId, reason) => events.push([siteId, reason]));

    try {
      await engine.syncNow('quiet-pull');
    } finally {
      unsubscribe();
    }

    expect(events).toEqual([]);
    expect(fake.revisionCount(remoteSiteId)).toBe(2);
    const state = await storedState('quiet-pull');
    expect(state).toMatchObject({ lastSyncedRevision: 2, pending: false, status: 'synced' });
    expect(storedStatus('quiet-pull')).toBe('synced');
  });

  test('a pull refreshes the app store so a later save from the editor keeps the remote paragraph', async () => {
    const siteId = 'store-refresh';
    const hooks: EditorHooks = {
      getOpenDirtyPath: () => null,
      reloadOpenPath: () => {},
      refreshSite: (id) => useAppStore.getState().refreshSiteFromStorage(id),
    };
    const { fake, engine, remoteSiteId } = await connectEngine(siteId, lineSite(siteId), { hooks });
    await useAppStore.getState().loadSite(siteId);
    await flush();

    await pushDevice(fake, remoteSiteId, 1, {
      'content/about.md': 'alpha\nbeta\ngamma\nA WROTE THIS PARAGRAPH',
    });
    await engine.syncNow(siteId);
    await flushUntil(
      async () =>
        (await localContent(siteId, 'content/about.md'))?.includes('A WROTE THIS PARAGRAPH') ??
        false,
      'pull applied',
    );

    // The editor opens About from the store after the pull; it must see the pulled paragraph.
    const opened = useAppStore
      .getState()
      .getSiteById(siteId)!
      .contentFiles!.find((file) => file.path === 'content/about.md')!;
    expect(opened.content).toContain('A WROTE THIS PARAGRAPH');

    // A typo fix autosaves the file the editor opened, from the store copy.
    await useAppStore
      .getState()
      .updateContentFileOnly(
        siteId,
        { ...opened, content: opened.content.replace('alpha', 'ALPHA') },
        true,
      );
    await engine.syncNow(siteId);
    await flushUntil(() => storedStatus(siteId) === 'synced', 'save pushed');

    const latest = fake.revisionCount(remoteSiteId);
    expect(await readRemoteFile(fake, remoteSiteId, latest, 'content/about.md')).toContain(
      'A WROTE THIS PARAGRAPH',
    );
    expect(await readRemoteFile(fake, remoteSiteId, latest, 'content/about.md')).toContain('ALPHA');
  });

  test('a change made while a push is in flight causes a second push', async () => {
    const { fake, engine, remoteSiteId } = await connectEngine(
      'in-flight',
      lineSite('in-flight'),
    );
    const stop = engine.start();
    await flush(100);

    try {
      let release!: () => void;
      const gate = new Promise<void>((resolve) => {
        release = resolve;
      });
      let gated = false;
      fake.failures.commit = async () => {
        if (gated) return;
        gated = true;
        await gate;
      };

      await editLocalContent('in-flight', 'content/home.md', 'FIRST\nbeta\ngamma');

      const cycle = engine.syncNow('in-flight');
      await flushUntil(() => fake.calls.commit === 2, 'first push in flight');

      await editLocalContent('in-flight', 'content/home.md', 'SECOND\nbeta\ngamma');
      release();
      await cycle;

      await flushUntil(
        () => fake.revisionCount(remoteSiteId) === 3,
        'second push after the in-flight change',
      );

      expect(fake.revisionCount(remoteSiteId)).toBe(3);
      expect(await readRemoteFile(fake, remoteSiteId, 3, 'content/home.md')).toContain('SECOND');
      expect(storedStatus('in-flight')).toBe('synced');

      await vi.advanceTimersByTimeAsync(5000);
      await flush();
    } finally {
      stop();
    }
  });

  test('a pull never overwrites a pending local edit', async () => {
    const { fake, engine, remoteSiteId } = await connectEngine(
      'pull-pending',
      lineSite('pull-pending'),
    );
    const stop = engine.start();
    await flush(100);
    await settleStart(fake, 'pull-pending');

    try {
      await editLocalContent('pull-pending', 'content/home.md', 'PENDING LOCAL\nbeta\ngamma');
      await flushUntil(
        async () => (await storedState('pull-pending'))?.pending === true,
        'pending flag',
      );
      expect((await storedState('pull-pending'))?.pending).toBe(true);

      await pushDevice(fake, remoteSiteId, 1, {
        'content/about.md': 'remote about\nbeta\ngamma',
      });

      await engine.syncNow('pull-pending');

      expect(await localContent('pull-pending', 'content/home.md')).toBe(
        'PENDING LOCAL\nbeta\ngamma',
      );
      expect(await localContent('pull-pending', 'content/about.md')).toBe(
        'remote about\nbeta\ngamma',
      );
      expect(await readRemoteFile(fake, remoteSiteId, 3, 'content/home.md')).toContain(
        'PENDING LOCAL',
      );
      expect(storedStatus('pull-pending')).toBe('synced');
    } finally {
      stop();
    }
  });

  test('an open page with unsaved edits that also changed remotely goes to updateAvailable and keeps local text; a clean open page is reloaded', async () => {
    const dirtyReload = vi.fn();
    const dirtyHooks: EditorHooks = {
      getOpenDirtyPath: () => 'content/home.md',
      reloadOpenPath: dirtyReload,
    };
    const dirty = await connectEngine('open-dirty', lineSite('open-dirty'), {
      hooks: dirtyHooks,
    });

    await editLocalContent('open-dirty', 'content/home.md', 'alpha\nBETA-LOCAL\ngamma');
    await pushDevice(dirty.fake, dirty.remoteSiteId, 1, {
      'content/home.md': 'alpha\nbeta\nGAMMA',
      'content/about.md': 'remote about\nbeta\ngamma',
    });

    await dirty.engine.syncNow('open-dirty');

    expect(await localContent('open-dirty', 'content/home.md')).toBe(
      'alpha\nBETA-LOCAL\ngamma',
    );
    expect(await localContent('open-dirty', 'content/about.md')).toBe(
      'remote about\nbeta\ngamma',
    );
    expect(useServicesSyncStore.getState().statuses['open-dirty'].updateAvailable).toEqual([
      'content/home.md',
    ]);
    expect(dirtyReload).toHaveBeenCalledWith('open-dirty', 'content/about.md');
    expect(dirtyReload).not.toHaveBeenCalledWith('open-dirty', 'content/home.md');

    const cleanReload = vi.fn();
    const cleanHooks: EditorHooks = {
      getOpenDirtyPath: () => null,
      reloadOpenPath: cleanReload,
    };
    const clean = await connectEngine('open-clean', lineSite('open-clean'), {
      hooks: cleanHooks,
    });

    await pushDevice(clean.fake, clean.remoteSiteId, 1, {
      'content/home.md': 'alpha\nbeta\nGAMMA',
      'content/about.md': 'remote about\nbeta\ngamma',
    });

    await clean.engine.syncNow('open-clean');

    expect(await localContent('open-clean', 'content/home.md')).toBe('alpha\nbeta\nGAMMA');
    expect(cleanReload).toHaveBeenCalledWith('open-clean', 'content/home.md');
    expect(cleanReload).toHaveBeenCalledWith('open-clean', 'content/about.md');
    expect(useServicesSyncStore.getState().statuses['open-clean'].updateAvailable).toEqual([]);
  });

  test('a page that becomes dirty just before its reload is not reloaded and stays updateAvailable', async () => {
    const siteId = 'dirty-late';
    let calls = 0;
    const reloads: string[] = [];
    let reloadResult: boolean | undefined;
    const hooks: EditorHooks = {
      // Clean when the engine first asks, dirty by the time the reload would happen.
      getOpenDirtyPath: () => {
        calls += 1;
        return calls === 1 ? null : 'content/about.md';
      },
      reloadOpenPath: (_id, path) => {
        reloads.push(path);
        return reloadResult;
      },
    };
    const { fake, engine, remoteSiteId } = await connectEngine(siteId, lineSite(siteId), {
      hooks,
    });

    await pushDevice(fake, remoteSiteId, 1, {
      'content/about.md': 'remote\nbeta\ngamma',
    });
    await engine.syncNow(siteId);
    await flushUntil(() => storedStatus(siteId) === 'synced', 'pull applied');

    expect(reloads).not.toContain('content/about.md');
    expect(useServicesSyncStore.getState().statuses[siteId].updateAvailable).toEqual([
      'content/about.md',
    ]);
    expect((await storedState(siteId))?.lastSyncedRevision).toBe(1);
  });

  test('an offline failure sets offline and retries with backoff', async () => {
    const { fake, engine } = await connectEngine('offline-site', lineSite('offline-site'));
    fake.failures.getSite = () => {
      throw new ServiceError('offline');
    };

    await engine.syncNow('offline-site');

    expect(storedStatus('offline-site')).toBe('offline');
    expect((await storedState('offline-site'))?.status).toBe('offline');

    const afterFirstFailure = fake.calls.getSite;
    await vi.advanceTimersByTimeAsync(29_999);
    expect(fake.calls.getSite).toBe(afterFirstFailure);

    await vi.advanceTimersByTimeAsync(1);
    await flushUntil(() => fake.calls.getSite === afterFirstFailure + 1, 'first backoff retry');
    await flush(20);

    const afterSecondFailure = fake.calls.getSite;
    await vi.advanceTimersByTimeAsync(59_999);
    expect(fake.calls.getSite).toBe(afterSecondFailure);

    await vi.advanceTimersByTimeAsync(1);
    await flushUntil(
      () => fake.calls.getSite === afterSecondFailure + 1,
      'doubled backoff retry',
    );
    await flush(20);

    delete fake.failures.getSite;
    await vi.advanceTimersByTimeAsync(120_000);
    await flushUntil(() => storedStatus('offline-site') === 'synced', 'recovery online');

    expect((await storedState('offline-site'))?.status).toBe('synced');
  });

  test('a terms refusal blocks the site quietly and retries once after acceptance', async () => {
    const { fake, engine, remoteSiteId } = await connectEngine(
      'terms-blocked',
      lineSite('terms-blocked'),
    );
    const stop = engine.start();
    await flush(100);

    try {
      fake.failures.prepare = () => {
        throw new ServiceError('terms_not_accepted', 403);
      };

      await editLocalContent('terms-blocked', 'content/home.md', 'unsent\nbeta\ngamma');
      // The change event persists `pending` asynchronously; the cycle must see it.
      await flushUntil(
        async () => (await storedState('terms-blocked'))?.pending === true,
        'pending flag',
      );
      await engine.syncNow('terms-blocked');
      await flushUntil(() => storedStatus('terms-blocked') === 'blocked', 'blocked status');

      // Quiet: the work is still unpublished, and the status says why without being an error.
      expect(await storedState('terms-blocked')).toMatchObject({
        status: 'blocked',
        pending: true,
      });
      expect(useServicesSyncStore.getState().statuses['terms-blocked']?.detail).toBe(
        'Accept the terms to use Sparktype Cloud.',
      );

      // No retry loop: a focus event and the whole backoff ladder ask nothing of the service.
      const beforeFocus = fake.calls.prepare;
      window.dispatchEvent(new Event('focus'));
      await vi.advanceTimersByTimeAsync(600_000);
      await flush(20);
      expect(fake.calls.prepare).toBe(beforeFocus);
      expect(fake.revisionCount(remoteSiteId)).toBe(1);

      // Accepting the terms retries the blocked site once, and the work lands.
      delete fake.failures.prepare;
      reportTermsAccepted();
      await flushUntil(() => storedStatus('terms-blocked') === 'synced', 'sync after acceptance');
      expect(fake.revisionCount(remoteSiteId)).toBe(2);
      expect((await storedState('terms-blocked'))?.pending).toBe(false);
    } finally {
      stop();
    }
  });

  test('a 401 sets signed-out and keeps pending', async () => {
    const { fake, engine } = await connectEngine('signed-out-site', lineSite('signed-out-site'));
    const stop = engine.start();
    await flush(100);

    try {
      await editLocalContent('signed-out-site', 'content/home.md', 'unsent\nbeta\ngamma');
      await flushUntil(
        async () => (await storedState('signed-out-site'))?.pending === true,
        'pending flag',
      );
      expect((await storedState('signed-out-site'))?.pending).toBe(true);

      fake.failures.getSite = () => {
        throw new ServiceError('unauthorized', 401);
      };

      await vi.advanceTimersByTimeAsync(5000);
      await flushUntil(() => storedStatus('signed-out-site') === 'signed-out', '401 status');

      const state = await storedState('signed-out-site');
      expect(state).toMatchObject({ status: 'signed-out', pending: true });
      expect(await localContent('signed-out-site', 'content/home.md')).toBe(
        'unsent\nbeta\ngamma',
      );

      const calls = fake.calls.getSite;
      await vi.advanceTimersByTimeAsync(600_000);
      expect(fake.calls.getSite).toBe(calls);
    } finally {
      stop();
    }
  });

  test('a signed-out site resumes on focus after the user signs in again', async () => {
    const siteId = 'signed-out-resume';
    const { fake, engine } = await connectEngine(siteId, lineSite(siteId));
    const stop = engine.start();
    await flush(100);
    await settleStart(fake, siteId);

    try {
      fake.failures.getSite = () => {
        throw new ServiceError('unauthorized', 401);
      };
      await engine.syncNow(siteId);
      expect(storedStatus(siteId)).toBe('signed-out');

      // The user signs in again in another tab.
      delete fake.failures.getSite;
      const before = fake.calls.getSite;

      window.dispatchEvent(new Event('focus'));
      await flushUntil(() => storedStatus(siteId) === 'synced', 'focus after sign-in');

      expect(fake.calls.getSite).toBeGreaterThan(before);
      expect(storedStatus(siteId)).toBe('synced');
    } finally {
      stop();
    }
  });

  test('a signed-out site that is still signed out stays signed-out after focus and keeps pending', async () => {
    const siteId = 'signed-out-still';
    const { fake, engine } = await connectEngine(siteId, lineSite(siteId));
    const stop = engine.start();
    await flush(100);
    await settleStart(fake, siteId);

    try {
      await editLocalContent(siteId, 'content/home.md', 'unsent\nbeta\ngamma');
      await flushUntil(
        async () => (await storedState(siteId))?.pending === true,
        'pending flag',
      );

      fake.failures.getSite = () => {
        throw new ServiceError('unauthorized', 401);
      };
      await engine.syncNow(siteId);
      expect(storedStatus(siteId)).toBe('signed-out');

      const before = fake.calls.getSite;
      window.dispatchEvent(new Event('focus'));
      await flushUntil(() => fake.calls.getSite > before, 'focus retry');
      await flush(50);

      expect(storedStatus(siteId)).toBe('signed-out');
      expect(await storedState(siteId)).toMatchObject({ status: 'signed-out', pending: true });
      expect(await localContent(siteId, 'content/home.md')).toBe('unsent\nbeta\ngamma');
    } finally {
      stop();
    }
  });

  test('a 404 sets disconnected and leaves local data for an owner record', async () => {
    const { fake, engine } = await connectEngine('gone-site', lineSite('gone-site'));
    fake.failures.getSite = () => {
      throw new ServiceError('not_found', 404);
    };

    await engine.syncNow('gone-site');

    expect(storedStatus('gone-site')).toBe('disconnected');
    expect((await storedState('gone-site'))?.status).toBe('disconnected');
    expect((await storedState('gone-site'))?.role).toBe('owner');
    expect((await getManifestById('gone-site'))?.siteId).toBe('gone-site');
    expect(await localContent('gone-site', 'content/home.md')).toBe('alpha\nbeta\ngamma');
    expect(fake.calls.prepare).toBe(1);
    expect(toastErrorMock).not.toHaveBeenCalled();
  });

  test('a 404 on an editor record purges the local copy, unsynced changes included, and names the site', async () => {
    const { fake, engine } = await connectEngine('removed-site', lineSite('removed-site'));
    const state = await storedState('removed-site');
    if (!state) throw new Error('connect did not store sync state');
    await servicesSyncState.save({ ...state, role: 'editor', pending: true });
    useServicesSyncStore.getState().setStatus('removed-site', { status: 'synced' });
    fake.failures.getSite = () => {
      throw new ServiceError('not_found', 404);
    };

    await engine.syncNow('removed-site');

    await expect(servicesSyncState.get('removed-site')).resolves.toBeNull();
    expect(await getManifestById('removed-site')).toBeNull();
    expect(await localContent('removed-site', 'content/home.md')).toBeUndefined();
    expect(useServicesSyncStore.getState().statuses['removed-site']).toBeUndefined();
    expect(toastErrorMock).toHaveBeenCalledWith(expect.stringContaining('Line Site'));
  });

  test('a 404 on a record with no role only disconnects, because a missing role means owner', async () => {
    const { fake, engine } = await connectEngine('legacy-gone', lineSite('legacy-gone'));
    const state = await storedState('legacy-gone');
    if (!state) throw new Error('connect did not store sync state');
    const legacy: ServicesSyncState = { ...state };
    delete legacy.role;
    await servicesSyncState.save(legacy);
    fake.failures.getSite = () => {
      throw new ServiceError('not_found', 404);
    };

    await engine.syncNow('legacy-gone');

    expect(storedStatus('legacy-gone')).toBe('disconnected');
    await expect(servicesSyncState.get('legacy-gone')).resolves.toMatchObject({
      status: 'disconnected',
    });
    await expect(getManifestById('legacy-gone')).resolves.not.toBeNull();
    expect(toastErrorMock).not.toHaveBeenCalled();
  });

  test('openRemote stores the editor role from a shared site', async () => {
    const fake = createFakeServiceClient();
    const origin = createSiteFixture('basicSite', { siteId: 'shared-open' });
    const remote = fake.addSite('Shared Open', { role: 'editor', ownerName: 'Sam Owner' });
    expect(remote.role).toBe('editor');
    expect(remote.ownerName).toBe('Sam Owner');
    const { snapshot } = await siteToSourceTree(origin, {});
    await pushSnapshot(fake, remote.id, { baseRevision: null, source: snapshot });

    const engine = createSyncEngine({ client: fake });
    const result = await engine.openRemote(remote.id);

    expect(result).toEqual({ siteId: 'shared-open' });
    const state = await storedState('shared-open');
    expect(state).toMatchObject({ remoteSiteId: remote.id, role: 'editor' });
  });

  test('a pull preserves a local image the sync skipped as too large and still reports it', async () => {
    const siteId = 'preserve-huge';
    await saveSite(lineSite(siteId));
    await saveAllImageAssetsForSite(siteId, {
      'assets/originals/huge.png': new Blob([new Uint8Array(MAX_FILE_BYTES + 1)]),
    });
    const fake = createFakeServiceClient();
    const engine = createSyncEngine({ client: fake });
    await engine.connect(siteId);
    const remoteSiteId = (await storedState(siteId))!.remoteSiteId;

    await pushDevice(fake, remoteSiteId, 1, {
      'content/about.md': 'edited elsewhere\nbeta\ngamma',
    });
    await engine.syncNow(siteId);
    await flushUntil(() => storedStatus(siteId) === 'synced', 'pull applied');

    expect((await listImageAssetPaths(siteId)).sort()).toEqual([
      'assets/originals/huge.png',
    ]);
    expect(useServicesSyncStore.getState().statuses[siteId].skipped).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          path: 'images/assets/originals/huge.png',
          reason: 'too_large',
          origin: { kind: 'image', key: 'assets/originals/huge.png' },
        }),
      ]),
    );
  });

  test('a pull preserves files skipped for an invalid path and still reports them', async () => {
    const siteId = 'preserve-invalid';
    const site = lineSite(siteId);
    site.contentFiles = [
      ...(site.contentFiles ?? []),
      {
        path: 'content/bad\u0000name.md',
        slug: 'bad',
        frontmatter: { title: 'Bad', layout: 'page' },
        content: 'typed locally',
      },
    ];
    site.dataFiles = {
      'data/good.json': '{"good":true}',
      'data/bad\u0000file.json': '{"bad":true}',
    };
    const { fake, engine, remoteSiteId } = await connectEngine(siteId, site);

    await pushDevice(fake, remoteSiteId, 1, {
      'content/about.md': 'edited elsewhere\nbeta\ngamma',
    });
    await engine.syncNow(siteId);
    await flushUntil(() => storedStatus(siteId) === 'synced', 'pull applied');

    expect(await localContent(siteId, 'content/bad\u0000name.md')).toBe('typed locally');
    expect((await getAllDataFiles(siteId))['data/bad\u0000file.json']).toBe('{"bad":true}');

    const skipped = useServicesSyncStore.getState().statuses[siteId].skipped ?? [];
    expect(skipped).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          path: 'content/bad\u0000name.md',
          reason: 'invalid_path',
          origin: { kind: 'content', key: 'content/bad\u0000name.md' },
        }),
        expect.objectContaining({
          path: 'data/bad\u0000file.json',
          reason: 'invalid_path',
          origin: { kind: 'data', key: 'data/bad\u0000file.json' },
        }),
      ]),
    );
  });

  test('oversized files are reported in skipped and do not block the push', async () => {
    const siteId = 'oversized-site';
    const site = lineSite(siteId);
    await saveSite(site);
    await saveAllImageAssetsForSite(siteId, {
      'assets/originals/huge.png': new Blob([new Uint8Array(MAX_FILE_BYTES + 1)]),
    });
    expect(Object.keys(await getAllImageAssetsForSite(siteId))).toEqual([
      'assets/originals/huge.png',
    ]);

    const fake = createFakeServiceClient();
    const engine = createSyncEngine({ client: fake });
    await engine.connect(siteId);

    const state = await storedState(siteId);
    expect(state).not.toBeNull();
    const remoteSiteId = state!.remoteSiteId;

    expect(useServicesSyncStore.getState().statuses[siteId].skipped).toEqual([
      {
        path: 'images/assets/originals/huge.png',
        reason: 'too_large',
        size: MAX_FILE_BYTES + 1,
        origin: { kind: 'image', key: 'assets/originals/huge.png' },
      },
    ]);
    expect(
      fake.getRevision(remoteSiteId, 1)?.source['images/assets/originals/huge.png'],
    ).toBeUndefined();
    expect(fake.getRevision(remoteSiteId, 1)?.source['content/home.md']).toBeDefined();

    await editLocalContent(siteId, 'content/home.md', 'after skip\nbeta\ngamma');
    await engine.syncNow(siteId);

    expect(fake.revisionCount(remoteSiteId)).toBe(2);
    expect(storedStatus(siteId)).toBe('synced');
  });

  test('work is serialized per site', async () => {
    const { fake, engine } = await connectEngine('serial-site', lineSite('serial-site'));

    let active = 0;
    let maxActive = 0;
    let visits = 0;
    fake.failures.getSite = async () => {
      active += 1;
      visits += 1;
      maxActive = Math.max(maxActive, active);
      await tick();
      active -= 1;
    };

    await Promise.all([engine.syncNow('serial-site'), engine.syncNow('serial-site')]);

    expect(visits).toBeGreaterThanOrEqual(2);
    expect(maxActive).toBe(1);
  });

  test('withSiteSyncLock serializes an arbitrary function against an engine cycle on the same site', async () => {
    const { fake, engine } = await connectEngine('lock-site', lineSite('lock-site'));

    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    let entered = false;
    fake.failures.getSite = async () => {
      entered = true;
      await gate;
    };

    const cycle = engine.syncNow('lock-site');
    await flushUntil(() => entered, 'cycle entered');

    let ran = false;
    const locked = withSiteSyncLock('lock-site', async () => {
      ran = true;
      return 'finished';
    });

    await flush(5);
    expect(ran).toBe(false);

    release();
    await cycle;
    await expect(locked).resolves.toBe('finished');
    expect(ran).toBe(true);
  });

  test('siteOpened pulls a newer remote revision for a connected site and does nothing for an unconnected one', async () => {
    const { fake, engine, remoteSiteId } = await connectEngine(
      'opened-site',
      lineSite('opened-site'),
    );

    await pushDevice(fake, remoteSiteId, 1, {
      'content/about.md': 'remote about\nbeta\ngamma',
    });

    engine.siteOpened('opened-site');
    await flushUntil(
      async () => (await storedState('opened-site'))?.lastSyncedRevision === 2,
      'siteOpened pull',
    );

    expect(await localContent('opened-site', 'content/about.md')).toBe(
      'remote about\nbeta\ngamma',
    );
    expect(fake.revisionCount(remoteSiteId)).toBe(2);

    await saveSite(lineSite('unconnected-site'));
    const callsBefore = fake.calls.getSite;
    engine.siteOpened('unconnected-site');
    await flush(10);

    expect(fake.calls.getSite).toBe(callsBefore);
    await expect(storedState('unconnected-site')).resolves.toBeNull();
  });

  test('a deletion on one device is deleted on the other', async () => {
    const remoteDeleted = await connectEngine('delete-remote', lineSite('delete-remote'));
    const deviceTree = await pullRevision(remoteDeleted.fake, remoteDeleted.remoteSiteId, 1);
    const { site: deviceSite } = sourceTreeToSite(deviceTree.files);
    deviceSite.contentFiles = (deviceSite.contentFiles ?? []).filter(
      (file) => file.path !== 'content/about.md',
    );
    const { snapshot: withoutAbout } = await siteToSourceTree(deviceSite, {});
    const { snapshot: builtWithoutAbout } = await buildPublicTree(deviceSite);
    await pushSnapshot(remoteDeleted.fake, remoteDeleted.remoteSiteId, {
      baseRevision: 1,
      source: withoutAbout,
      built: builtWithoutAbout,
    });

    await remoteDeleted.engine.syncNow('delete-remote');

    expect((await getSiteContentFiles('delete-remote')).map((file) => file.path)).toEqual([
      'content/home.md',
    ]);
    expect(remoteDeleted.fake.revisionCount(remoteDeleted.remoteSiteId)).toBe(2);

    const localDeleted = await connectEngine('delete-local', lineSite('delete-local'));
    await deleteContentFile('delete-local', 'content/about.md');
    await localDeleted.engine.syncNow('delete-local');

    expect(localDeleted.fake.revisionCount(localDeleted.remoteSiteId)).toBe(2);
    const latest = localDeleted.fake.getRevision(localDeleted.remoteSiteId, 2);
    expect(latest?.source['content/about.md']).toBeUndefined();
    expect(latest?.source['content/home.md']).toBeDefined();
  });

  test('disconnect clears state and leaves the remote site', async () => {
    const { fake, engine, remoteSiteId } = await connectEngine(
      'disconnect-site',
      lineSite('disconnect-site'),
    );

    await engine.disconnect('disconnect-site');

    await expect(storedState('disconnect-site')).resolves.toBeNull();
    expect(useServicesSyncStore.getState().statuses['disconnect-site']).toBeUndefined();
    expect((await fake.getSite(remoteSiteId)).currentRevision).toBe(1);
  });

  test('listSiteIds returns the stored ids', async () => {
    await servicesSyncState.save(stateFor('list-ids-a'));
    await servicesSyncState.save(stateFor('list-ids-b'));

    const ids = await servicesSyncState.listSiteIds();
    expect(ids).toEqual(expect.arrayContaining(['list-ids-a', 'list-ids-b']));
    expect(ids).not.toContain('list-ids-never-saved');
  });

  test('notifySiteOpened is a no-op without an engine and forwards to a registered one', () => {
    const opened: string[] = [];

    notifySiteOpened('no-engine-site');
    expect(opened).toEqual([]);

    registerSyncEngine({
      siteOpened: (siteId: string) => opened.push(siteId),
    } as unknown as SyncEngine);

    notifySiteOpened('registered-site');
    expect(opened).toEqual(['registered-site']);

    registerSyncEngine({
      siteOpened: () => {
        throw new Error('engine blew up');
      },
    } as unknown as SyncEngine);
    expect(() => notifySiteOpened('throwing-engine')).not.toThrow();

    registerSyncEngine(null);
    notifySiteOpened('unregistered-again');
    expect(opened).toEqual(['registered-site']);
  });

  test('gitSync entry points run through the lock', async () => {
    const { fake, engine } = await connectEngine('git-lock-site', lineSite('git-lock-site'));

    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    let entered = false;
    fake.failures.getSite = async () => {
      entered = true;
      await gate;
    };

    const cycle = engine.syncNow('git-lock-site');
    await flushUntil(() => entered, 'cycle entered');

    const order: string[] = [];
    const init = gitSyncService
      .initializeSyncState('git-lock-site', 'sha-from-init')
      .then(() => order.push('init'));
    const update = gitSyncService
      .updateSyncState('git-lock-site', { lastKnownCommitSHA: 'sha-from-update' })
      .then(() => order.push('update'));

    await flush(10);
    expect(order).toEqual([]);

    release();
    await cycle;
    await Promise.all([init, update]);

    expect(order).toEqual(['init', 'update']);
    expect((await gitSyncService.getSyncState('git-lock-site'))?.lastKnownCommitSHA).toBe(
      'sha-from-update',
    );
  });

  test('a kept open page is merged on the next cycle after the user saves, and the remote edit is not lost', async () => {
    const hooks: EditorHooks = {
      getOpenDirtyPath: vi.fn(() => 'content/home.md'),
      reloadOpenPath: vi.fn(),
    };
    const fiveLineSite = lineSite('kept-open');
    fiveLineSite.contentFiles![0].content = 'alpha\nbeta\ngamma\ndelta\nepsilon';
    const { fake, engine, remoteSiteId } = await connectEngine(
      'kept-open',
      fiveLineSite,
      { hooks },
    );

    await editLocalContent(
      'kept-open',
      'content/home.md',
      'alpha\nbeta\ngamma\ndelta\nEPSILON-LOCAL',
    );
    await pushDevice(fake, remoteSiteId, 1, {
      'content/home.md': 'ALPHA-REMOTE\nbeta\ngamma\ndelta\nepsilon',
    });

    await engine.syncNow('kept-open');

    expect(await localContent('kept-open', 'content/home.md')).toBe(
      'alpha\nbeta\ngamma\ndelta\nEPSILON-LOCAL',
    );
    expect(fake.revisionCount(remoteSiteId)).toBe(3);
    expect(await readRemoteFile(fake, remoteSiteId, 3, 'content/home.md')).toContain(
      'ALPHA-REMOTE',
    );
    // The kept path must stay unmerged so the next cycle re-pulls the remote revision.
    expect((await storedState('kept-open'))?.lastSyncedRevision).toBe(1);
    expect(useServicesSyncStore.getState().statuses['kept-open'].updateAvailable).toEqual([
      'content/home.md',
    ]);

    // The user saves, so the page is no longer dirty; the next cycle must merge, not overwrite.
    (hooks.getOpenDirtyPath as ReturnType<typeof vi.fn>).mockReturnValue(null);
    await engine.syncNow('kept-open');

    expect(await localContent('kept-open', 'content/home.md')).toBe(
      'ALPHA-REMOTE\nbeta\ngamma\ndelta\nEPSILON-LOCAL',
    );
    const latestRevision = fake.revisionCount(remoteSiteId);
    expect(latestRevision).toBe(3);
    const latest = await readRemoteFile(fake, remoteSiteId, latestRevision, 'content/home.md');
    expect(latest).toContain('ALPHA-REMOTE');
    expect(latest).toContain('EPSILON-LOCAL');
    expect((await storedState('kept-open'))?.pending).toBe(false);
    expect(storedStatus('kept-open')).toBe('synced');
  });

  test('an autosave that starts as the apply begins survives locally and is pushed', async () => {
    const siteId = 'autosave-race';
    let started: Promise<unknown> | null = null;
    let armed = false;
    const hooks: EditorHooks = {
      getOpenDirtyPath: () => {
        if (!started && armed) {
          // The editor's autosave of Home starts exactly as the engine is about to apply.
          started = saveContentFile(
            siteId,
            'content/home.md',
            '---\ntitle: Home\nlayout: page\nhomepage: true\n---\n\nalpha\nbeta\ngamma\nAUTOSAVED LINE',
          );
        }
        return null;
      },
      reloadOpenPath: () => {},
    };
    const { fake, engine, remoteSiteId } = await connectEngine(siteId, lineSite(siteId), {
      hooks,
    });
    const stop = engine.start();
    await flush(100);
    await settleStart(fake, siteId);

    try {
      await pushDevice(fake, remoteSiteId, 1, {
        'content/about.md': 'REMOTE EDIT\nbeta\ngamma',
      });

      armed = true;
      await engine.syncNow(siteId);
      await started;
      armed = false;

      await flushUntil(
        async () => (await storedState(siteId))?.pending === false && storedStatus(siteId) === 'synced',
        'race settled',
      );

      expect(await localContent(siteId, 'content/home.md')).toContain('AUTOSAVED LINE');
      expect(await localContent(siteId, 'content/about.md')).toBe('REMOTE EDIT\nbeta\ngamma');

      const latest = fake.revisionCount(remoteSiteId);
      expect(await readRemoteFile(fake, remoteSiteId, latest, 'content/home.md')).toContain(
        'AUTOSAVED LINE',
      );
      expect(await readRemoteFile(fake, remoteSiteId, latest, 'content/about.md')).toContain(
        'REMOTE EDIT',
      );
      expect(storedStatus(siteId)).toBe('synced');
    } finally {
      stop();
    }
  });

  test('an edit made during the pull is not overwritten', async () => {
    const { fake, engine, remoteSiteId } = await connectEngine(
      'mid-pull',
      lineSite('mid-pull'),
    );
    const stop = engine.start();
    await flush(100);

    try {
      await editLocalContent('mid-pull', 'content/home.md', 'local home\nbeta\ngamma');
      await pushDevice(fake, remoteSiteId, 1, {
        'content/about.md': 'remote about\nbeta\ngamma',
      });

      let injected = false;
      fake.failures.getSite = async () => {
        if (injected) return;
        injected = true;
        // A real storage write through the change bus while the cycle waits on the network.
        await editLocalContent('mid-pull', 'content/home.md', 'LATEST LOCAL\nbeta\ngamma');
        await flush(5);
      };

      await engine.syncNow('mid-pull');

      expect(injected).toBe(true);
      expect(await localContent('mid-pull', 'content/home.md')).toBe(
        'LATEST LOCAL\nbeta\ngamma',
      );
      expect(await localContent('mid-pull', 'content/about.md')).toBe(
        'remote about\nbeta\ngamma',
      );

      const latestRevision = fake.revisionCount(remoteSiteId);
      const latestHome = await readRemoteFile(
        fake,
        remoteSiteId,
        latestRevision,
        'content/home.md',
      );
      const latestAbout = await readRemoteFile(
        fake,
        remoteSiteId,
        latestRevision,
        'content/about.md',
      );
      expect(latestHome).toContain('LATEST LOCAL');
      expect(latestAbout).toContain('remote about');
      // The other device's revision still carries its own change in history.
      expect(await readRemoteFile(fake, remoteSiteId, 2, 'content/about.md')).toContain(
        'remote about',
      );
      expect(storedStatus('mid-pull')).toBe('synced');
    } finally {
      stop();
    }
  });

  test('an edit made while the conflict dialog is open survives resolveConflicts', async () => {
    const { fake, engine, remoteSiteId } = await connectEngine(
      'dialog-edit',
      lineSite('dialog-edit'),
    );

    await editLocalContent('dialog-edit', 'content/home.md', 'alpha\nBETA-LOCAL\ngamma');
    await pushDevice(fake, remoteSiteId, 1, {
      'content/home.md': 'alpha\nBETA-REMOTE\ngamma',
    });
    await engine.syncNow('dialog-edit');
    expect(storedStatus('dialog-edit')).toBe('conflict');

    // While the dialog is open the user keeps editing the same page.
    await editLocalContent(
      'dialog-edit',
      'content/home.md',
      'alpha\nBETA-LOCAL\ngamma\nNEW-LINE',
    );

    await engine.resolveConflicts('dialog-edit', { 'content/home.md': 'keep-local' });

    expect(await localContent('dialog-edit', 'content/home.md')).toBe(
      'alpha\nBETA-LOCAL\ngamma\nNEW-LINE',
    );
    expect(storedStatus('dialog-edit')).toBe('synced');
    const latestRevision = fake.revisionCount(remoteSiteId);
    expect(
      await readRemoteFile(fake, remoteSiteId, latestRevision, 'content/home.md'),
    ).toContain('BETA-LOCAL\ngamma\nNEW-LINE');
  });

  test('resolveConflicts does not leave the status stuck at syncing when a change arrived meanwhile', async () => {
    const { fake, engine, remoteSiteId } = await connectEngine(
      'dialog-repeat',
      lineSite('dialog-repeat'),
    );

    await editLocalContent('dialog-repeat', 'content/home.md', 'alpha\nBETA-LOCAL\ngamma');
    await pushDevice(fake, remoteSiteId, 1, {
      'content/home.md': 'alpha\nBETA-REMOTE\ngamma',
    });
    await engine.syncNow('dialog-repeat');
    expect(storedStatus('dialog-repeat')).toBe('conflict');

    // Another file changes while the dialog is open, bumping the change generation.
    await editLocalContent(
      'dialog-repeat',
      'content/about.md',
      'changed while open\nbeta\ngamma',
    );

    await engine.resolveConflicts('dialog-repeat', { 'content/home.md': 'keep-local' });

    expect(storedStatus('dialog-repeat')).toBe('synced');
    expect((await storedState('dialog-repeat'))?.pending).toBe(false);
    expect(await localContent('dialog-repeat', 'content/about.md')).toBe(
      'changed while open\nbeta\ngamma',
    );
    const latestRevision = fake.revisionCount(remoteSiteId);
    expect(
      await readRemoteFile(fake, remoteSiteId, latestRevision, 'content/about.md'),
    ).toContain('changed while open');
  });

  test('a conflict that persists for a path without a choice returns to the conflict status', async () => {
    const { fake, engine, remoteSiteId } = await connectEngine(
      'dialog-new-path',
      threePageSite('dialog-new-path'),
    );

    await editLocalContent('dialog-new-path', 'content/home.md', 'alpha\nBETA-LOCAL\ngamma');
    await editLocalContent(
      'dialog-new-path',
      'content/about.md',
      'alpha\nBETA-LOCAL\ngamma',
    );
    await pushDevice(fake, remoteSiteId, 1, {
      'content/home.md': 'alpha\nBETA-REMOTE\ngamma',
      'content/about.md': 'alpha\nBETA-REMOTE\ngamma',
      'content/extra.md': 'alpha\nBETA-REMOTE\ngamma',
    });

    await engine.syncNow('dialog-new-path');
    expect(storedStatus('dialog-new-path')).toBe('conflict');
    expect([...conflictPaths('dialog-new-path')].sort()).toEqual([
      'content/about.md',
      'content/home.md',
    ]);

    // While the dialog is open the user edits a page that had only changed remotely.
    await editLocalContent(
      'dialog-new-path',
      'content/extra.md',
      'alpha\nUSER-EXTRA\ngamma',
    );

    await engine.resolveConflicts('dialog-new-path', {
      'content/home.md': 'keep-local',
      'content/about.md': 'accept-remote',
    });

    expect(storedStatus('dialog-new-path')).toBe('conflict');
    expect([...conflictPaths('dialog-new-path')].sort()).toEqual([
      'content/about.md',
      'content/extra.md',
      'content/home.md',
    ]);
    expect(await localContent('dialog-new-path', 'content/extra.md')).toBe(
      'alpha\nUSER-EXTRA\ngamma',
    );

    // The earlier choices are kept, so choosing only the new path is enough.
    await engine.resolveConflicts('dialog-new-path', { 'content/extra.md': 'keep-local' });

    expect(storedStatus('dialog-new-path')).toBe('synced');
    const latestRevision = fake.revisionCount(remoteSiteId);
    expect(
      await readRemoteFile(fake, remoteSiteId, latestRevision, 'content/home.md'),
    ).toContain('BETA-LOCAL');
    expect(
      await readRemoteFile(fake, remoteSiteId, latestRevision, 'content/about.md'),
    ).toContain('BETA-REMOTE');
    expect(
      await readRemoteFile(fake, remoteSiteId, latestRevision, 'content/extra.md'),
    ).toContain('USER-EXTRA');
    expect(await localContent('dialog-new-path', 'content/about.md')).toBe(
      'alpha\nBETA-REMOTE\ngamma',
    );
  });

  test('focus pulls a newer remote revision for a synced site that has no pending edits', async () => {
    const { fake, engine, remoteSiteId } = await connectEngine(
      'focus-pull',
      lineSite('focus-pull'),
    );
    const stop = engine.start();
    await settleStart(fake, 'focus-pull');

    try {
      await pushDevice(fake, remoteSiteId, 1, {
        'content/about.md': 'remote about\nbeta\ngamma',
      });
      expect((await storedState('focus-pull'))?.pending).toBe(false);

      window.dispatchEvent(new Event('focus'));
      await flushUntil(
        async () => (await storedState('focus-pull'))?.lastSyncedRevision === 2,
        'focus pull',
      );
      await flushUntil(() => storedStatus('focus-pull') === 'synced', 'focus pull settled');

      expect(await localContent('focus-pull', 'content/about.md')).toBe(
        'remote about\nbeta\ngamma',
      );
      expect(fake.revisionCount(remoteSiteId)).toBe(2);
      expect(storedStatus('focus-pull')).toBe('synced');
    } finally {
      stop();
    }
  });

  test('a focus cycle for a synced site with no pending edits does not read local storage', async () => {
    const siteId = 'focus-cheap';
    const { fake, engine } = await connectEngine(siteId, lineSite(siteId));
    const stop = engine.start();
    await flush(100);
    await settleStart(fake, siteId);
    const imageReads = vi.spyOn(localFileSystem, 'getAllImageAssetsForSite');

    try {
      imageReads.mockClear();
      const callsBefore = fake.calls.getSite;

      window.dispatchEvent(new Event('focus'));
      await flushUntil(() => fake.calls.getSite > callsBefore, 'focus cycle');
      await flushUntil(() => storedStatus(siteId) === 'synced', 'focus cycle settled');
      await flush(20);

      expect(fake.calls.getSite - callsBefore).toBe(1);
      expect(imageReads).not.toHaveBeenCalled();
      expect(storedStatus(siteId)).toBe('synced');
    } finally {
      imageReads.mockRestore();
      stop();
    }
  });

  test('focus is throttled to once per 15 seconds per site', async () => {
    const { fake, engine, remoteSiteId } = await connectEngine(
      'focus-throttle',
      lineSite('focus-throttle'),
    );
    const stop = engine.start();
    await settleStart(fake, 'focus-throttle');

    try {
      let ourGetSiteCalls = 0;
      fake.failures.getSite = (id) => {
        if (id === remoteSiteId) ourGetSiteCalls += 1;
      };

      await pushDevice(fake, remoteSiteId, 1, {
        'content/about.md': 'first remote change\nbeta\ngamma',
      });

      window.dispatchEvent(new Event('focus'));
      await flushUntil(
        async () => (await storedState('focus-throttle'))?.lastSyncedRevision === 2,
        'first focus pull',
      );
      const callsAfterFirstFocus = ourGetSiteCalls;
      expect(callsAfterFirstFocus).toBeGreaterThan(0);

      await pushDevice(fake, remoteSiteId, 2, {
        'content/about.md': 'second remote change\nbeta\ngamma',
      });

      window.dispatchEvent(new Event('focus'));
      await flush(50);
      expect(ourGetSiteCalls).toBe(callsAfterFirstFocus);
      expect((await storedState('focus-throttle'))?.lastSyncedRevision).toBe(2);

      await vi.advanceTimersByTimeAsync(15_000);
      window.dispatchEvent(new Event('focus'));
      await flushUntil(
        async () => (await storedState('focus-throttle'))?.lastSyncedRevision === 3,
        'focus pull after the throttle window',
      );

      expect(await localContent('focus-throttle', 'content/about.md')).toBe(
        'second remote change\nbeta\ngamma',
      );
    } finally {
      stop();
    }
  });

  test('connect refuses a site that is already connected', async () => {
    const { fake, engine, remoteSiteId } = await connectEngine(
      'already-connected',
      lineSite('already-connected'),
    );

    await expect(engine.connect('already-connected')).rejects.toThrow(
      'Site is already connected',
    );

    expect(fake.calls.createSite).toBe(1);
    expect(fake.sites.size).toBe(1);
    expect((await storedState('already-connected'))?.remoteSiteId).toBe(remoteSiteId);
  });

  test('a failed first connect deletes the remote site it just created', async () => {
    const siteId = 'connect-cleanup';
    const fake = createFakeServiceClient();
    fake.failures.commit = () => {
      throw new ServiceError('server', 500);
    };
    const engine = createSyncEngine({ client: fake });
    await saveSite(lineSite(siteId));

    await expect(engine.connect(siteId)).rejects.toBeInstanceOf(ServiceError);

    expect(fake.calls.createSite).toBe(1);
    expect(fake.calls.deleteSite).toBe(1);
    expect(fake.sites.size).toBe(0);
    await expect(storedState(siteId)).resolves.toBeNull();
    expect(storedStatus(siteId)).toBeUndefined();
    expect((await getManifestById(siteId))?.siteId).toBe(siteId);
  });

  test('a failed cleanup does not replace the original connect error', async () => {
    const siteId = 'connect-cleanup-fails';
    const fake = createFakeServiceClient();
    fake.failures.commit = () => {
      throw new ServiceError('server', 500);
    };
    fake.failures.deleteSite = () => {
      throw new ServiceError('offline');
    };
    const engine = createSyncEngine({ client: fake, cleanupDelay: async () => {} });
    await saveSite(lineSite(siteId));

    const error = await engine.connect(siteId).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(ServiceError);
    expect((error as ServiceError).code).toBe('server');

    // The orphan is queued for a later pass; clear it so the file's shared database stays clean.
    await pendingRemoteDeletes.save([]);
  });

  test('a delete that only needs one more try leaves no orphan and no pending cleanup', async () => {
    const siteId = 'connect-cleanup-retry';
    const fake = createFakeServiceClient();
    fake.failures.commit = () => {
      throw new ServiceError('offline');
    };
    let attempts = 0;
    fake.failures.deleteSite = () => {
      attempts += 1;
      // The network is back for the second attempt, as it usually is within a second.
      if (attempts === 1) throw new ServiceError('offline');
    };
    const engine = createSyncEngine({ client: fake, cleanupDelay: async () => {} });
    await saveSite(lineSite(siteId));

    await expect(engine.connect(siteId)).rejects.toBeInstanceOf(ServiceError);

    expect(fake.calls.deleteSite).toBe(2);
    expect(fake.sites.size).toBe(0);
    await expect(pendingRemoteDeletes.list()).resolves.toEqual([]);
  });

  test('a failed upload and a failed delete leave a pending cleanup that the next retry clears', async () => {
    const siteId = 'connect-orphan';
    const fake = createFakeServiceClient();
    fake.failures.commit = () => {
      throw new ServiceError('offline');
    };
    fake.failures.deleteSite = () => {
      throw new ServiceError('offline');
    };
    const engine = createSyncEngine({ client: fake, cleanupDelay: async () => {} });
    await saveSite(lineSite(siteId));

    await expect(engine.connect(siteId)).rejects.toBeInstanceOf(ServiceError);

    // Three attempts, then the orphan is recorded in the real metadata store.
    expect(fake.calls.deleteSite).toBe(3);
    expect(fake.sites.size).toBe(1);
    const [remoteSiteId] = [...fake.sites.keys()];
    await expect(pendingRemoteDeletes.list()).resolves.toEqual([remoteSiteId]);
    await expect(storedState(siteId)).resolves.toBeNull();

    // The network comes back: the next pass deletes it and forgets it.
    delete fake.failures.deleteSite;
    await engine.retryPendingRemoteDeletes();

    expect(fake.sites.size).toBe(0);
    await expect(pendingRemoteDeletes.list()).resolves.toEqual([]);
  });

  test('a pending cleanup the service says is gone is dropped, one that still fails is kept', async () => {
    const fake = createFakeServiceClient();
    const gone = fake.addSite('Already deleted');
    const failing = fake.addSite('Still unreachable');
    await pendingRemoteDeletes.save([gone.id, failing.id]);

    // `gone` is not in the store at all, so the service answers not_found for it.
    fake.sites.delete(gone.id);
    fake.failures.deleteSite = (id: unknown) => {
      if (id === failing.id) throw new ServiceError('offline');
    };

    const engine = createSyncEngine({ client: fake, cleanupDelay: async () => {} });
    await engine.retryPendingRemoteDeletes();

    expect(fake.sites.has(failing.id)).toBe(true);
    await expect(pendingRemoteDeletes.list()).resolves.toEqual([failing.id]);
  });

  test('start retries a pending cleanup', async () => {
    const fake = createFakeServiceClient();
    const orphan = fake.addSite('Orphan');
    await pendingRemoteDeletes.save([orphan.id]);

    const engine = createSyncEngine({ client: fake, cleanupDelay: async () => {} });
    const stop = engine.start();

    try {
      // Wait for the whole pass: the delete lands before the entry is removed.
      await flushUntil(
        async () =>
          !fake.sites.has(orphan.id) && (await pendingRemoteDeletes.list()).length === 0,
        'the pending cleanup',
      );

      expect(fake.calls.deleteSite).toBe(1);
      await expect(pendingRemoteDeletes.list()).resolves.toEqual([]);
    } finally {
      stop();
    }
  });

  test('a pending cleanup pass is shared, so two callers do not delete twice', async () => {
    const fake = createFakeServiceClient();
    const orphan = fake.addSite('Orphan');
    await pendingRemoteDeletes.save([orphan.id]);

    const engine = createSyncEngine({ client: fake, cleanupDelay: async () => {} });
    await Promise.all([engine.retryPendingRemoteDeletes(), engine.retryPendingRemoteDeletes()]);

    expect(fake.calls.deleteSite).toBe(1);
    await expect(pendingRemoteDeletes.list()).resolves.toEqual([]);
  });

  // --- Task 7: the built tree follows the public snapshot ---------------------------------

  test('the first connect builds and pushes source and built in one revision', async () => {
    const fake = createFakeServiceClient();
    const engine = createSyncEngine({ client: fake });
    await saveSite(lineSite('connect-built'));

    await engine.connect('connect-built');

    const state = await storedState('connect-built');
    expect(state).not.toBeNull();
    expect(fake.revisionCount(state!.remoteSiteId)).toBe(1);
    expect(fake.calls.commit).toBe(1);

    const revision = fake.getRevision(state!.remoteSiteId, 1);
    expect(revision?.source['content/home.md']).toBeDefined();
    expect(revision?.built).toBeDefined();
    expect(revision!.built!['index.html']).toBeDefined();
    expect(revision!.built!['about/index.html']).toBeDefined();

    expect(state?.lastBuiltIndex).toEqual(revision!.built);
    expect(state?.lastBuiltHash).toBe(await treeIndexHash(revision!.built!));
    expect(state?.lastPublicHash).toEqual(expect.any(String));
  });

  test('editing a draft pushes source only and carries the previous built tree forward', async () => {
    const { fake, engine, remoteSiteId } = await connectEngine(
      'draft-carries',
      draftSite('draft-carries'),
    );
    const first = fake.getRevision(remoteSiteId, 1);
    expect(first?.built).toBeDefined();
    const builtHashes = new Set(Object.values(first!.built!).map((entry) => entry.hash));
    const uploadsBefore = fake.uploadedHashes.length;

    await editLocalContent('draft-carries', 'content/draft.md', 'draft body v2');
    await engine.syncNow('draft-carries');

    expect(fake.revisionCount(remoteSiteId)).toBe(2);
    const second = fake.getRevision(remoteSiteId, 2);
    expect(second?.source['content/draft.md']).toBeDefined();
    expect(second?.built).toEqual(first!.built);

    const newUploads = fake.uploadedHashes.slice(uploadsBefore);
    expect(newUploads.some((hash) => builtHashes.has(hash))).toBe(false);
    expect(storedStatus('draft-carries')).toBe('synced');
  });

  test('editing a draft page does not call the builder at all', async () => {
    const siteId = 'draft-no-build';
    const { fake, engine, remoteSiteId } = await connectEngine(siteId, draftSite(siteId));
    const buildsBefore = vi.mocked(buildSiteBundle).mock.calls.length;

    await editLocalContentKeepingCollections(siteId, 'content/draft.md', 'draft body v2');
    await engine.syncNow(siteId);
    await flushUntil(() => storedStatus(siteId) === 'synced', 'draft push');

    expect(fake.revisionCount(remoteSiteId)).toBe(2);
    expect(vi.mocked(buildSiteBundle).mock.calls.length).toBe(buildsBefore);
  });

  test('publishing a page builds and pushes built together with source in one revision', async () => {
    const { fake, engine, remoteSiteId } = await connectEngine(
      'publish-page',
      draftSite('publish-page'),
    );
    const first = fake.getRevision(remoteSiteId, 1);
    expect(first?.built?.['draft/index.html']).toBeUndefined();

    await setLocalFrontmatter('publish-page', 'content/draft.md', { published: true });
    await engine.syncNow('publish-page');

    // One commit for connect and exactly one more for the cycle: source and built travel together.
    expect(fake.revisionCount(remoteSiteId)).toBe(2);
    expect(fake.calls.commit).toBe(2);

    const second = fake.getRevision(remoteSiteId, 2);
    expect(second?.built?.['draft/index.html']).toBeDefined();
    expect(second?.built).not.toEqual(first!.built);
    expect((await builtBodies(fake, remoteSiteId, 2)).join('\n')).toContain('draft body');
  });

  test('editing a published page rebuilds', async () => {
    const { fake, engine, remoteSiteId } = await connectEngine(
      'edit-published',
      lineSite('edit-published'),
    );
    const first = fake.getRevision(remoteSiteId, 1);

    await editLocalContent('edit-published', 'content/about.md', 'ABOUT EDITED');
    await engine.syncNow('edit-published');

    expect(fake.revisionCount(remoteSiteId)).toBe(2);
    const second = fake.getRevision(remoteSiteId, 2);
    expect(second?.built).not.toEqual(first!.built);
    expect(second!.built!['about/index.html']).toBeDefined();
    expect(second!.built!['about/index.html']).not.toEqual(
      first!.built!['about/index.html'],
    );
    expect((await builtBodies(fake, remoteSiteId, 2)).join('\n')).toContain('ABOUT EDITED');
  });

  test('unpublishing a page rebuilds and the draft is absent from built', async () => {
    const site = lineSite('unpublish-page');
    site.contentFiles!.find((file) => file.path === 'content/about.md')!.content =
      'ABOUT-UNIQUE-MARKER';
    const { fake, engine, remoteSiteId } = await connectEngine('unpublish-page', site);

    const first = fake.getRevision(remoteSiteId, 1);
    expect(first?.built?.['about/index.html']).toBeDefined();
    expect((await builtBodies(fake, remoteSiteId, 1)).join('\n')).toContain(
      'ABOUT-UNIQUE-MARKER',
    );

    await setLocalFrontmatter('unpublish-page', 'content/about.md', { published: false });
    await engine.syncNow('unpublish-page');

    expect(fake.revisionCount(remoteSiteId)).toBe(2);
    const second = fake.getRevision(remoteSiteId, 2);
    expect(second?.source['content/about.md']).toBeDefined();
    expect(second?.built?.['about/index.html']).toBeUndefined();
    expect((await builtBodies(fake, remoteSiteId, 2)).join('\n')).not.toContain(
      'ABOUT-UNIQUE-MARKER',
    );
    expect(storedStatus('unpublish-page')).toBe('synced');
  });

  test('an identical rebuild is skipped but the built tree is still carried forward', async () => {
    const { fake, engine, remoteSiteId } = await connectEngine(
      'identical-rebuild',
      lineSite('identical-rebuild'),
    );
    const first = fake.getRevision(remoteSiteId, 1);
    const builtHashes = new Set(Object.values(first!.built!).map((entry) => entry.hash));
    const uploadsBefore = fake.uploadedHashes.length;

    // A data file changes the source and the public hash, but the test build ignores it, so the
    // rebuilt tree is identical and must not be pushed anew.
    await addLocalDataFile('identical-rebuild', 'data/extra.json', '{"extra":true}');
    await engine.syncNow('identical-rebuild');

    expect(fake.revisionCount(remoteSiteId)).toBe(2);
    const second = fake.getRevision(remoteSiteId, 2);
    expect(second?.source['data/extra.json']).toBeDefined();
    expect(second?.built).toEqual(first!.built);

    const newUploads = fake.uploadedHashes.slice(uploadsBefore);
    expect(newUploads.some((hash) => builtHashes.has(hash))).toBe(false);

    const state = await storedState('identical-rebuild');
    expect(state?.lastBuiltIndex).toEqual(first!.built);
    expect(storedStatus('identical-rebuild')).toBe('synced');
  });

  test('a build failure leaves the sync synced, sets a detail, pushes source and retries on the next change', async () => {
    const { fake, engine, remoteSiteId } = await connectEngine(
      'build-failure',
      lineSite('build-failure'),
    );
    const first = fake.getRevision(remoteSiteId, 1);
    const lastPublicHash = (await storedState('build-failure'))?.lastPublicHash;

    // A draft homepage makes the public snapshot impossible to derive, so the build throws.
    await setLocalFrontmatter('build-failure', 'content/home.md', { published: false });
    await engine.syncNow('build-failure');

    const entry = useServicesSyncStore.getState().statuses['build-failure'];
    expect(entry.status).toBe('synced');
    expect(entry.detail).toContain('Built site not updated:');

    expect(fake.revisionCount(remoteSiteId)).toBe(2);
    const second = fake.getRevision(remoteSiteId, 2);
    expect(second?.source['content/home.md']).toBeDefined();
    expect(second?.built).toEqual(first!.built);

    const afterFailure = await storedState('build-failure');
    expect(afterFailure?.status).toBe('synced');
    expect(afterFailure?.lastPublicHash).toBe(lastPublicHash);

    // The next change republishes the homepage and edits its body; the build retries and succeeds.
    await setLocalFrontmatter('build-failure', 'content/home.md', { published: true });
    await editLocalContent('build-failure', 'content/home.md', 'PUBLISHED AGAIN');
    await engine.syncNow('build-failure');

    expect(storedStatus('build-failure')).toBe('synced');
    expect(useServicesSyncStore.getState().statuses['build-failure'].detail).toBeUndefined();
    expect(fake.revisionCount(remoteSiteId)).toBe(3);

    const third = fake.getRevision(remoteSiteId, 3);
    expect(third?.built).not.toEqual(first!.built);
    expect((await builtBodies(fake, remoteSiteId, 3)).join('\n')).toContain('PUBLISHED AGAIN');
  });

  test('a built tree too large for the service is dropped with a detail and does not loop', async () => {
    const { fake, engine, remoteSiteId } = await connectEngine(
      'built-too-large',
      lineSite('built-too-large'),
    );
    const first = fake.getRevision(remoteSiteId, 1);

    await editLocalContent('built-too-large', 'content/about.md', 'ABOUT TOO LARGE');
    let commits = 0;
    let fail = true;
    fake.failures.commit = () => {
      commits += 1;
      if (!fail) return;
      fail = false;
      throw new ServiceError('too_large', 413);
    };

    await engine.syncNow('built-too-large');

    expect(commits).toBe(2);
    const entry = useServicesSyncStore.getState().statuses['built-too-large'];
    expect(entry.status).toBe('synced');
    expect(entry.detail).toBe('Built site too large to sync');

    expect(fake.revisionCount(remoteSiteId)).toBe(2);
    const second = fake.getRevision(remoteSiteId, 2);
    expect(second?.source['content/about.md']).toBeDefined();
    expect(second?.built).toEqual(first!.built);
  });

  test('an upload_limit failure keeps local changes, reports the message, and does not retry in a loop', async () => {
    const siteId = 'upload-limit';
    const { fake, engine, remoteSiteId } = await connectEngine(siteId, lineSite(siteId), {
      debounceMs: 10,
    });
    const stop = engine.start();
    await settleStart(fake, siteId);

    try {
      fake.failures.prepare = () => {
        throw new ServiceError('upload_limit', 413);
      };

      await editLocalContent(siteId, 'content/about.md', 'BIG UPLOAD');
      await flushUntil(
        async () => (await storedState(siteId))?.pending === true,
        'pending flag',
      );
      await vi.advanceTimersByTimeAsync(10);
      await flushUntil(() => storedStatus(siteId) === 'error', 'upload_limit error');

      const detail =
        'These changes are too large to upload at once. Editors can upload up to 500 MB of new files at a time.';
      expect(useServicesSyncStore.getState().statuses[siteId]).toMatchObject({
        status: 'error',
        detail,
      });
      expect(await storedState(siteId)).toMatchObject({
        status: 'error',
        pending: true,
        lastError: detail,
      });
      expect(await localContent(siteId, 'content/about.md')).toBe('BIG UPLOAD');
      expect(fake.revisionCount(remoteSiteId)).toBe(1);

      // No timer retry: the same oversized upload would be refused again.
      const prepares = fake.calls.prepare;
      await vi.advanceTimersByTimeAsync(600_000);
      await flush(20);
      expect(fake.calls.prepare).toBe(prepares);

      // Once the editor has room again, the preserved change lands on the next sync.
      delete fake.failures.prepare;
      await engine.syncNow(siteId);
      expect(storedStatus(siteId)).toBe('synced');
      expect(await storedState(siteId)).toMatchObject({ pending: false });
      expect(fake.revisionCount(remoteSiteId)).toBe(2);
      expect(await localContent(siteId, 'content/about.md')).toBe('BIG UPLOAD');
    } finally {
      stop();
    }
  });

  test('a missing carried-forward blob forces one rebuild', async () => {
    const { fake, engine, remoteSiteId } = await connectEngine(
      'missing-blob',
      draftSite('missing-blob'),
    );
    const first = fake.getRevision(remoteSiteId, 1);
    for (const entry of Object.values(first!.built!)) fake.removeBlob(entry.hash);

    await editLocalContent('missing-blob', 'content/draft.md', 'draft after gc');
    await engine.syncNow('missing-blob');

    expect(storedStatus('missing-blob')).toBe('synced');
    expect(fake.revisionCount(remoteSiteId)).toBe(2);

    const second = fake.getRevision(remoteSiteId, 2);
    expect(second?.built).toEqual(first!.built);
    for (const entry of Object.values(second!.built!)) {
      expect(fake.hasBlob(entry.hash)).toBe(true);
    }
    expect(second?.source['content/draft.md']).toBeDefined();
  });

  test('a rebuild that fails during missing-blob recovery still pushes source without a built tree', async () => {
    const siteId = 'missing-blob-build-fails';
    const { fake, engine, remoteSiteId } = await connectEngine(siteId, draftSite(siteId));
    const first = fake.getRevision(remoteSiteId, 1);
    for (const entry of Object.values(first!.built!)) fake.removeBlob(entry.hash);

    vi.mocked(buildSiteBundle).mockRejectedValueOnce(new Error('builder exploded'));

    await editLocalContentKeepingCollections(siteId, 'content/draft.md', 'draft after gc');
    await engine.syncNow(siteId);
    await flushUntil(() => storedStatus(siteId) === 'synced', 'source-only fallback');

    const entry = useServicesSyncStore.getState().statuses[siteId];
    expect(entry.status).toBe('synced');
    expect(entry.detail).toContain('Built site not updated:');

    expect(fake.revisionCount(remoteSiteId)).toBe(2);
    const second = fake.getRevision(remoteSiteId, 2);
    expect(second?.source['content/draft.md']).toBeDefined();
    expect(second?.built).toBeUndefined();
    expect((await storedState(siteId))?.lastBuiltIndex).toBeNull();
  });

  test('a pull that brings a built tree adopts it as the carried-forward tree', async () => {
    const { fake, engine, remoteSiteId } = await connectEngine(
      'adopt-built',
      lineSite('adopt-built'),
    );

    const deviceRevision = await pushDevice(fake, remoteSiteId, 1, {
      'content/about.md': 'remote about change',
    });
    const deviceBuilt = fake.getRevision(remoteSiteId, deviceRevision)?.built;
    expect(deviceBuilt).toBeDefined();

    await engine.syncNow('adopt-built');

    // The revision already carries the built tree for exactly this public content, so no extra
    // revision is pushed; the index is adopted for later source-only pushes.
    expect(fake.revisionCount(remoteSiteId)).toBe(deviceRevision);
    expect(await localContent('adopt-built', 'content/about.md')).toBe('remote about change');

    const state = await storedState('adopt-built');
    expect(state?.lastBuiltIndex).toEqual(deviceBuilt);
    expect(state?.lastBuiltHash).toBe(await treeIndexHash(deviceBuilt!));
    expect(storedStatus('adopt-built')).toBe('synced');
  });

  test('a custom theme added on another device is installed here after a sync', async () => {
    const { fake, engine, remoteSiteId } = await connectEngine(
      'theme-added',
      lineSite('theme-added'),
    );

    const revision = await pushThemeDevice(fake, remoteSiteId, 1, (themes) => {
      themes.editorial = {
        'theme.json': '{"name":"editorial","layouts":["page"]}',
        'layouts/page/index.hbs': '<main class="éditorial">{{{content}}}</main>',
      };
    });

    await engine.syncNow('theme-added');

    expect((await fake.getSite(remoteSiteId)).currentRevision).toBe(revision);
    expect(await getAllCustomThemes('theme-added')).toEqual(['editorial']);
    await expect(
      getCustomThemeFileContent('theme-added', 'editorial', 'theme.json'),
    ).resolves.toBe('{"name":"editorial","layouts":["page"]}');
    await expect(
      getCustomThemeFileContent('theme-added', 'editorial', 'layouts/page/index.hbs'),
    ).resolves.toBe('<main class="éditorial">{{{content}}}</main>');

    const state = await storedState('theme-added');
    expect(state?.baseIndex['custom-themes/editorial/theme.json']).toBeDefined();
    expect(storedStatus('theme-added')).toBe('synced');
  });

  test('a custom theme deleted on another device is removed here after a sync', async () => {
    const siteId = 'theme-deleted';
    const site = lineSite(siteId);
    await saveCustomThemeBundle(siteId, 'editorial', {
      'theme.json': '{"name":"editorial"}',
    });

    const { fake, engine, remoteSiteId } = await connectEngine(siteId, site);
    expect(
      fake.getRevision(remoteSiteId, 1)?.source['custom-themes/editorial/theme.json'],
    ).toBeDefined();

    const revision = await pushThemeDevice(fake, remoteSiteId, 1, (themes) => {
      delete themes.editorial;
    });

    await engine.syncNow(siteId);

    expect((await fake.getSite(remoteSiteId)).currentRevision).toBe(revision);
    expect(await getAllCustomThemes(siteId)).toEqual([]);
    await expect(
      getCustomThemeFileContent(siteId, 'editorial', 'theme.json'),
    ).resolves.toBeNull();
    expect(storedStatus(siteId)).toBe('synced');
  });

  test('a custom theme file edited on another device merges into this device', async () => {
    const siteId = 'theme-edited';
    const site = lineSite(siteId);
    await saveCustomThemeBundle(siteId, 'editorial', {
      'theme.json': '{"name":"editorial"}',
      'styles/theme.css': 'body { color: black; }',
    });

    const { fake, engine, remoteSiteId } = await connectEngine(siteId, site);

    const revision = await pushThemeDevice(fake, remoteSiteId, 1, (themes) => {
      themes.editorial['styles/theme.css'] = 'body { color: #0f766e; }';
      themes.editorial['styles/extra.css'] = '.extra { padding: 1rem; }';
    });

    await engine.syncNow(siteId);

    expect((await fake.getSite(remoteSiteId)).currentRevision).toBe(revision);
    await expect(
      getCustomThemeFileContent(siteId, 'editorial', 'styles/theme.css'),
    ).resolves.toBe('body { color: #0f766e; }');
    await expect(
      getCustomThemeFileContent(siteId, 'editorial', 'styles/extra.css'),
    ).resolves.toBe('.extra { padding: 1rem; }');
    expect(storedStatus(siteId)).toBe('synced');
  });

  test('an over-limit custom theme file survives a pull on the device that has it', async () => {
    const siteId = 'theme-keep';
    const site = lineSite(siteId);
    const hugeText = 'x'.repeat(MAX_FILE_BYTES + 1);
    await saveCustomThemeBundle(siteId, 'editorial', {
      'theme.json': '{"name":"editorial"}',
      'assets/huge.txt': hugeText,
    });

    const { fake, engine, remoteSiteId } = await connectEngine(siteId, site);

    await pushDevice(fake, remoteSiteId, 1, {
      'content/about.md': 'remote about change',
    });
    await engine.syncNow(siteId);

    expect(await localContent(siteId, 'content/about.md')).toBe('remote about change');
    const files = await getAllCustomThemeFiles(siteId, 'editorial');
    expect(Object.keys(files).sort()).toEqual(['assets/huge.txt', 'theme.json']);
    expect(files['assets/huge.txt']).toBe(hugeText);
    expect(storedStatus(siteId)).toBe('synced');
  });

  test('openRemote on an empty device installs the custom themes the revision carries', async () => {
    const fake = createFakeServiceClient();
    const origin = createSiteFixture('basicSite', { siteId: 'theme-remote-origin' });
    origin.customThemes = {
      editorial: {
        'theme.json': '{"name":"editorial"}',
        'layouts/page/index.hbs': '<main>{{{content}}}</main>',
      },
    };
    const remote = fake.addSite('Theme Remote Origin');
    const { snapshot } = await siteToSourceTree(origin, {});
    await pushSnapshot(fake, remote.id, { baseRevision: null, source: snapshot });

    const engine = createSyncEngine({ client: fake });
    await engine.openRemote(remote.id);

    expect(await getAllCustomThemes('theme-remote-origin')).toEqual(['editorial']);
    await expect(
      getCustomThemeFileContent('theme-remote-origin', 'editorial', 'layouts/page/index.hbs'),
    ).resolves.toBe('<main>{{{content}}}</main>');
  });

  test('editing the active uploaded theme rebuilds the public site', async () => {
    const siteId = 'active-theme-build';
    await saveCustomThemeBundle(siteId, 'editorial', {
      'theme.json': '{"name":"editorial","version":"1"}',
    });
    const { fake, engine, remoteSiteId } = await connectEngine(siteId, themeLineSite(siteId));

    const stateBefore = await storedState(siteId);
    const buildsBefore = vi.mocked(buildSiteBundle).mock.calls.length;

    await saveCustomThemeBundle(siteId, 'editorial', {
      'theme.json': '{"name":"editorial","version":"2"}',
    });
    await engine.syncNow(siteId);

    expect(fake.revisionCount(remoteSiteId)).toBe(2);
    expect(vi.mocked(buildSiteBundle).mock.calls.length).toBe(buildsBefore + 1);

    const state = await storedState(siteId);
    expect(state?.lastPublicHash).not.toBe(stateBefore?.lastPublicHash);
    expect(storedStatus(siteId)).toBe('synced');
  });

  test('editing an inactive uploaded theme pushes source only and does not build', async () => {
    const siteId = 'inactive-theme-source';
    await saveCustomThemeBundle(siteId, 'editorial', {
      'theme.json': '{"name":"editorial","version":"1"}',
    });
    const { fake, engine, remoteSiteId } = await connectEngine(
      siteId,
      themeLineSite(siteId, 'starter'),
    );

    const first = fake.getRevision(remoteSiteId, 1);
    const stateBefore = await storedState(siteId);
    const buildsBefore = vi.mocked(buildSiteBundle).mock.calls.length;

    await saveCustomThemeBundle(siteId, 'editorial', {
      'theme.json': '{"name":"editorial","version":"2"}',
    });
    await engine.syncNow(siteId);

    expect(fake.revisionCount(remoteSiteId)).toBe(2);
    expect(vi.mocked(buildSiteBundle).mock.calls.length).toBe(buildsBefore);
    expect(fake.getRevision(remoteSiteId, 2)?.built).toEqual(first!.built);
    expect((await storedState(siteId))?.lastPublicHash).toBe(stateBefore?.lastPublicHash);
    expect(
      await readRemoteFile(fake, remoteSiteId, 2, 'custom-themes/editorial/theme.json'),
    ).toContain('"version":"2"');
    expect(storedStatus(siteId)).toBe('synced');
  });

  test('a theme import (its storage write) syncs after the debounce', async () => {
    const siteId = 'theme-import-debounce';
    const { fake, engine, remoteSiteId } = await connectEngine(siteId, lineSite(siteId), {
      debounceMs: 1000,
    });
    const stop = engine.start();
    await settleStart(fake, siteId);

    try {
      await saveCustomThemeBundle(siteId, 'editorial', {
        'theme.json': '{"name":"editorial"}',
      });
      // The change listener marks the site pending asynchronously before it schedules the
      // debounce; let those storage reads settle before advancing the clock.
      await flush(20);

      await vi.advanceTimersByTimeAsync(999);
      expect(fake.revisionCount(remoteSiteId)).toBe(1);

      await vi.advanceTimersByTimeAsync(1);
      await flushUntil(
        () => fake.revisionCount(remoteSiteId) === 2 && storedStatus(siteId) === 'synced',
        'theme push after debounce',
      );

      expect(
        await readRemoteFile(fake, remoteSiteId, 2, 'custom-themes/editorial/theme.json'),
      ).toContain('editorial');
    } finally {
      stop();
    }
  });

  test('a burst of 25 draft-only pushes never loses the built tree from the latest revision', async () => {
    const { fake, engine, remoteSiteId } = await connectEngine(
      'burst-retention',
      draftSite('burst-retention'),
    );
    const first = fake.getRevision(remoteSiteId, 1);
    expect(first?.built).toBeDefined();

    // The service only keeps the latest 20 revisions.
    const originalCommit = fake.commit.bind(fake);
    fake.commit = async (siteId, input) => {
      const result = await originalCommit(siteId, input);
      const stored = fake.sites.get(siteId);
      if (stored && stored.revisions.length > 20) {
        stored.revisions.splice(0, stored.revisions.length - 20);
      }
      return result;
    };

    for (let index = 0; index < 25; index += 1) {
      await editLocalContent('burst-retention', 'content/draft.md', `draft burst ${index}`);
      await engine.syncNow('burst-retention');
    }

    const latest = (await fake.getSite(remoteSiteId)).currentRevision;
    expect(latest).toBe(26);
    expect(fake.revisionCount(remoteSiteId)).toBe(20);

    const revision = fake.getRevision(remoteSiteId, latest!);
    expect(revision?.built).toEqual(first!.built);
    expect(storedStatus('burst-retention')).toBe('synced');
  });
});
