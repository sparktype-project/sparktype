# Services Sync Client Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let one person sync a Sparktype site to Sparktype Services from several devices: automatic source push (drafts included), automatic pull and three-way merge, and a built-tree push that follows the public snapshot.

**Architecture:** A new `src/core/services/sync/` module of small pure pieces (tree mapper, merge, service client) feeding a per-site sync engine. The engine subscribes to a change bus emitted by `localFileSystem.service.ts`, keeps per-site state in the existing metadata store, and reports status through a small zustand store that the UI reads. UI is a settings page, a header indicator, and two dialogs.

**Tech Stack:** TypeScript, React 19, zustand 5, localforage (existing metadata store), vitest 4 with jsdom and `fake-indexeddb`, Web Crypto (`crypto.subtle`) for SHA-256.

**Spec:** `docs/superpowers/specs/2026-12-08-services-sync-client-design.md` (service API: `sparktype-services/docs/superpowers/specs/2026-12-08-store-design.md`).

## Global Constraints

- Service base URL `https://api.sparktype.org`; every request uses `credentials: "include"`; a development token, when set, is sent as `Authorization: Bearer <token>`.
- API (all under `/v1`): `GET /me`; `POST /sites` body `{ name }` returns `201 { site }`; `GET /sites` returns `{ sites }`; `GET /sites/:id` returns `{ site }` with `site = { id, name, currentRevision: number | null, createdAt, updatedAt }`; `POST /sites/:id/push/prepare` body `{ baseRevision: number | null, trees: { source, built? } }` returns `{ missing: [{ hash, size, uploadUrl, headers }] }`; `POST /sites/:id/push/commit` same body plus optional `message` (max 500 chars, no control characters) returns `{ revision, idempotent }` (201 or 200); `GET /sites/:id/revisions` returns `{ revisions: [{ number, parent, message, fileCount, totalBytes, hasBuilt, createdAt }] }`; `GET /sites/:id/revisions/:n` returns the manifest `{ trees: { source, built? } }`; `POST /sites/:id/revisions/:n/download` body `{ hashes }` (at most 500) returns `{ urls }` (hash to download URL).
- A tree maps path to `{ hash: <sha256 hex>, size }`. Paths: NFC, no control characters, well-formed UTF-16, no `__proto__` key. Limits: 25 MB per file, 5000 files per push, 5 MB request body. Stale base: `409`; missing or wrong-size uploaded blobs: `422 { error: "missing_blobs" }`; unauthenticated: `401`; unknown site: `404`.
- Uploads: presigned `PUT` with exactly the returned headers (it includes `x-amz-checksum-sha256`) and the raw bytes as body.
- Secrets (`LocalSiteData.secrets`) never enter any tree. `manifest.auth` and `manifest.settings.imageProviders` are stripped going out and the local device's values are kept coming in. `manifest.publishingConfig` syncs.
- All devices share `siteId` (the value inside `manifest.json`). The remote site id lives in the sync state.
- Never log tokens, presigned URLs, hashes of secret material or file contents; log site ids, revision numbers and counts.
- Tests: `vitest` (`npm test`), files in `__tests__` next to the code, imports through `@/`. No test calls the production service.
- Do not add Tauri branches and do not depend on `authSlice` or `webauthn.service`.

## Review Focus

Inputs the spec implies but no obvious task would exercise; each has a test in the owning task.

1. A file larger than 25 MB, or a site of more than 5000 files: the push must skip the oversized file and report it (Task 5) and refuse a too-large push with a clear status, never half-push or loop.
2. Token expiry or `401` mid-sync: status becomes "signed out", no state is lost, pending work resumes after sign-in (Task 6).
3. A remote site deleted elsewhere (`404` on pull or push): status "disconnected", local site untouched (Task 6).
4. A local edit made while a push or pull is in flight: the site stays pending and is pushed again; a pull never overwrites it (Task 6).
5. Secrets: a site with populated `secrets` and `settings.imageProviders` produces a source tree with none of those values (Task 2).

---

## File Structure

New, under `src/core/services/sync/`:
- `types.ts`: tree and state types shared by every file.
- `hash.ts`: `sha256Hex`.
- `treeMapper.ts`: site to tree and tree to site.
- `merge/mergeTrees.ts`, `merge/mergeText.ts`, `merge/mergeManifest.ts`: pure merging.
- `serviceClient.ts`: typed HTTP client and `ServiceError`.
- `syncState.ts`: per-site state and token in the metadata store.
- `changeBus.ts`: emit and subscribe for local site changes.
- `applyTree.ts`: write a merged tree into local storage.
- `syncEngine.ts`: queue, push, pull, merge, retry.
- `builtTree.ts`: public-snapshot build to a built tree.
- `servicesSyncStore.ts`: zustand store of statuses (not part of `useAppStore`).

New UI: `src/features/sync/ServicesSyncIndicator.tsx`, `SignInDialog.tsx`, `OpenFromServicesDialog.tsx`, `ConflictDialog.tsx`, `src/pages/sites/settings/SyncPage.tsx`.

Modified: `src/core/services/localFileSystem.service.ts` (emit changes), `src/pages/sites/settings/SettingsLayout.tsx` and `SettingsNav.tsx` (route and nav item), the header that already hosts `SyncStatusIndicator.tsx` (add the indicator).

---

### Task 1: Tree types, hashing and merge

**Files:**
- Create: `src/core/services/sync/types.ts`, `hash.ts`, `merge/mergeTrees.ts`, `merge/mergeText.ts`, `merge/mergeManifest.ts`
- Test: `src/core/services/sync/__tests__/hash.test.ts`, `mergeTrees.test.ts`, `mergeText.test.ts`, `mergeManifest.test.ts`

**Interfaces:**
- Produces (`types.ts`):
  ```ts
  export interface TreeEntry { hash: string; size: number }
  export type TreeIndex = Record<string, TreeEntry>;
  export type TreeFiles = Map<string, Uint8Array>;
  export interface SourceSnapshot { index: TreeIndex; files: TreeFiles }
  export type ConflictKind = 'both-changed' | 'changed-vs-deleted';
  export interface MergeConflict { path: string; kind: ConflictKind }
  ```
- Produces (`hash.ts`): `sha256Hex(bytes: Uint8Array): Promise<string>`.
- Produces (`mergeTrees.ts`): `mergeTreeIndexes(base: TreeIndex, local: TreeIndex, remote: TreeIndex): { merged: TreeIndex; conflicts: MergeConflict[]; bothChanged: string[] }` where `bothChanged` lists paths changed differently on both sides (to be tried by text or manifest merge before becoming conflicts). `merged` holds the winning entry for every non-conflicting path; conflicting paths are absent from `merged`.
- Produces (`mergeText.ts`): `mergeText(base: string, local: string, remote: string): { text: string; conflict: boolean }` line-level three-way merge; `conflict: true` when overlapping edits differ.
- Produces (`mergeManifest.ts`): `mergeManifest(base: unknown, local: unknown, remote: unknown): { manifest: unknown; conflicts: string[] }` merging JSON by key path (objects recursively; arrays and scalars as whole values); `conflicts` lists dotted key paths changed differently on both sides, for which the local value is kept.

- [ ] **Step 1: Write failing tests**
  - `hash.test.ts`: `sha256Hex(new TextEncoder().encode('abc'))` equals `ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad`.
  - `mergeTrees.test.ts` (table-driven): changed only locally wins; changed only remotely wins; same change both sides is not a conflict; added on both sides with different hashes is `bothChanged`; deleted remotely and unchanged locally is deleted in `merged`; deleted locally and unchanged remotely is deleted; deleted locally and changed remotely is `{ kind: 'changed-vs-deleted' }`; unchanged everywhere is kept.
  - `mergeText.test.ts`: non-overlapping edits merge cleanly; identical edits merge; overlapping different edits give `conflict: true`; trailing newline preserved.
  - `mergeManifest.test.ts`: a key changed only on one side wins; different keys changed on both sides merge; the same key changed differently reports its dotted path and keeps local; a key added remotely appears; arrays are compared as whole values.
- [ ] **Step 2: Run to verify they fail**
  Run: `npx vitest run src/core/services/sync/__tests__`
  Expected: FAIL (modules not found)
- [ ] **Step 3: Implement the four modules** with the signatures above. `sha256Hex` uses `crypto.subtle.digest('SHA-256', bytes)` and lowercase hex. `mergeText` may use a small diff3 library (check bundle size) or a short in-house implementation; decide and note it in the commit message.
- [ ] **Step 4: Run to verify they pass**
  Run: `npx vitest run src/core/services/sync/__tests__`
  Expected: PASS
- [ ] **Step 5: Commit** `feat(sync): tree types, hashing and three-way merge`

### Task 2: Tree mapper

**Files:**
- Create: `src/core/services/sync/treeMapper.ts`
- Test: `src/core/services/sync/__tests__/treeMapper.test.ts` (use `createSiteFixture` from `@/test/support/siteFixtures`)

**Interfaces:**
- Consumes: Task 1 types and `sha256Hex`; `LocalSiteData`, `ParsedMarkdownFile`, `RawFile`, `Manifest` from `@/core/types`; `stringifyToMarkdown` and `parseMarkdownString` from `@/core/libraries/markdownParser`.
- Produces:
  ```ts
  export const MAX_FILE_BYTES = 25 * 1024 * 1024;
  export interface SkippedFile { path: string; reason: 'too_large' | 'invalid_path'; size?: number }
  export async function siteToSourceTree(
    site: LocalSiteData,
    images: Record<string, Blob>,
  ): Promise<{ snapshot: SourceSnapshot; skipped: SkippedFile[] }>;
  export function sourceTreeToSite(
    files: TreeFiles,
    previous?: LocalSiteData,
  ): { site: Omit<LocalSiteData, 'secrets'>; images: Record<string, Uint8Array> };
  export function normalizeTreePath(path: string): string | null; // null when invalid
  ```
  Layout: `manifest.json` (pretty JSON, stable key order), content files keep their existing `content/...md` path with raw markdown from `stringifyToMarkdown`, `layouts/<RawFile.path>`, `themes/<RawFile.path>`, `data/<dataFiles key>`, `images/<image path>`. `sourceTreeToSite` reverses this exactly, takes `siteId` from the pulled `manifest.json`, and when `previous` is given keeps its `auth` and `settings.imageProviders`.

- [ ] **Step 1: Write failing tests**
  - Round trip: a fixture site with content, layouts, themes, data and two images maps to a tree and back to an equal `LocalSiteData` (excluding `secrets`) and equal image bytes.
  - Secrets: a site with `secrets` set, `manifest.auth`, and `settings.imageProviders` containing a distinctive string yields a tree where no file body contains that string and `manifest.json` has neither key (Review Focus 5).
  - `sourceTreeToSite(files, previous)` keeps `previous.manifest.auth` and `previous.manifest.settings.imageProviders`.
  - A file over `MAX_FILE_BYTES` is returned in `skipped` with `reason: 'too_large'` and is not in the tree (Review Focus 1); the rest of the tree is intact.
  - `normalizeTreePath('Café.md')` returns the NFC form; `normalizeTreePath('a\u0000b')`, `'\ud800'` and `'__proto__'` return `null`; invalid paths land in `skipped` with `invalid_path`.
  - Same input twice yields identical hashes (stable output).
- [ ] **Step 2: Run to verify they fail** `npx vitest run src/core/services/sync/__tests__/treeMapper.test.ts` Expected: FAIL
- [ ] **Step 3: Implement** `siteToSourceTree`, `sourceTreeToSite`, `normalizeTreePath` per the layout above.
- [ ] **Step 4: Run to verify they pass** Expected: PASS
- [ ] **Step 5: Commit** `feat(sync): map a site to and from a source tree`

### Task 3: Service client

**Files:**
- Create: `src/core/services/sync/serviceClient.ts`
- Test: `src/core/services/sync/__tests__/serviceClient.test.ts` (stub `fetch` with `vi.stubGlobal`)

**Interfaces:**
- Consumes: Task 1 types.
- Produces:
  ```ts
  export type ServiceErrorCode =
    'stale' | 'missing_blobs' | 'too_large' | 'unauthorized' | 'not_found' | 'invalid' | 'server' | 'offline';
  export class ServiceError extends Error { code: ServiceErrorCode; status?: number }
  export interface RemoteSite { id: string; name: string; currentRevision: number | null; createdAt: string; updatedAt: string }
  export interface PrepareMissing { hash: string; size: number; uploadUrl: string; headers: Record<string, string> }
  export interface Trees { source: TreeIndex; built?: TreeIndex }
  export interface ServiceClient {
    me(): Promise<{ id: string; email: string }>;
    listSites(): Promise<RemoteSite[]>;
    createSite(name: string): Promise<RemoteSite>;
    getSite(id: string): Promise<RemoteSite>;
    prepare(siteId: string, input: { baseRevision: number | null; trees: Trees }): Promise<PrepareMissing[]>;
    uploadBlob(missing: PrepareMissing, bytes: Uint8Array): Promise<void>;
    commit(siteId: string, input: { baseRevision: number | null; trees: Trees; message?: string }): Promise<{ revision: number; idempotent: boolean }>;
    getManifest(siteId: string, revision: number): Promise<Trees>;
    downloadBlobs(siteId: string, revision: number, hashes: string[]): Promise<Map<string, Uint8Array>>;
  }
  export function createServiceClient(options: { baseUrl: string; getToken?: () => string | null; fetchImpl?: typeof fetch }): ServiceClient;
  export const DEFAULT_SERVICE_URL = 'https://api.sparktype.org';
  ```
  `downloadBlobs` batches hashes in groups of 500 and fetches each URL with plain `fetch`; `uploadBlob` does `PUT` with exactly the given headers and treats non-2xx as `ServiceError('missing_blobs')` for 403 or 400 and `server` otherwise. A network failure maps to `offline`.

- [ ] **Step 1: Write failing tests**
  - Every call sends `credentials: 'include'`; with `getToken` returning `abc`, it sends `Authorization: Bearer abc`; without a token it sends none.
  - Status mapping: 409 gives `stale`; 422 with `{ error: 'missing_blobs' }` gives `missing_blobs`; 413 gives `too_large`; 401 gives `unauthorized`; 404 gives `not_found`; 422 other gives `invalid`; 500 gives `server`; a rejected fetch gives `offline`.
  - `prepare` returns the `missing` array from the response body; `commit` returns `{ revision, idempotent }`.
  - `uploadBlob` PUTs the exact headers and body bytes, and sends no cookies (`credentials: 'omit'`).
  - `downloadBlobs` with 1001 hashes makes three download calls then fetches each URL.
  - No error message contains a presigned URL (assert with a URL containing `X-Amz-Signature`).
- [ ] **Step 2: Run to verify they fail** `npx vitest run src/core/services/sync/__tests__/serviceClient.test.ts` Expected: FAIL
- [ ] **Step 3: Implement** `createServiceClient`, `ServiceError` and `DEFAULT_SERVICE_URL`.
- [ ] **Step 4: Run to verify they pass** Expected: PASS
- [ ] **Step 5: Commit** `feat(sync): typed Sparktype Services client`

### Task 4: Sync state, token store and change bus

**Files:**
- Create: `src/core/services/sync/syncState.ts`, `changeBus.ts`, `servicesSyncStore.ts`
- Modify: `src/core/services/localFileSystem.service.ts` (emit on writes)
- Test: `__tests__/syncState.test.ts`, `__tests__/changeBus.test.ts`, `src/core/services/__tests__/localFileSystem.changes.test.ts`

**Interfaces:**
- Consumes: `readMetadata`, `writeMetadata`, `removeMetadata` from `@/core/services/storage/siteStorage.service`; Task 1 types.
- Produces (`syncState.ts`):
  ```ts
  export interface ServicesSyncState {
    siteId: string; remoteSiteId: string; lastSyncedRevision: number | null;
    baseIndex: TreeIndex;            // source tree at lastSyncedRevision, the merge base
    lastBuiltHash: string | null;    // hash over the sorted built index at the last built push
    pending: boolean; status: SyncStatus; lastError: string | null; lastSyncedAt: number | null;
  }
  export type SyncStatus = 'synced' | 'syncing' | 'offline' | 'conflict' | 'signed-out' | 'disconnected' | 'error';
  export const servicesSyncState: {
    get(siteId: string): Promise<ServicesSyncState | null>;
    save(state: ServicesSyncState): Promise<void>;
    clear(siteId: string): Promise<void>;
  };
  export const syncToken: { get(): Promise<string | null>; set(token: string): Promise<void>; clear(): Promise<void> };
  ```
  Metadata store names `servicesSyncState` (key = site id) and `servicesSyncAuth` (key `token`, development use).
- Produces (`changeBus.ts`): `emitSiteChange(siteId: string, reason: 'content' | 'manifest' | 'image' | 'data' | 'site'): void` and `onSiteChange(listener: (siteId: string, reason: SiteChangeReason) => void): () => void`.
- Produces (`servicesSyncStore.ts`): zustand store `useServicesSyncStore` with `statuses: Record<string, { status: SyncStatus; detail?: string; conflicts?: string[]; updateAvailable?: string[] }>` and `setStatus(siteId, patch)`.
- `localFileSystem.service.ts` calls `emitSiteChange` after each successful `saveSite`, `saveManifest`, `saveContentFile`, `deleteContentFile`, `moveContentFiles`, `saveImageAsset`, `deleteImageAsset`, `saveDataFile`. `deleteSite` also calls `servicesSyncState.clear`.

- [ ] **Step 1: Write failing tests**
  - `syncState`: save then get returns the same object; `clear` removes it; `get` of an unknown site returns `null`.
  - `changeBus`: a listener receives `(siteId, reason)`; the unsubscribe function stops delivery; one throwing listener does not stop others.
  - `localFileSystem.changes.test.ts`: after `saveContentFile('s', 'content/a.md', '# a')` a subscribed listener received `('s', 'content')`; likewise for `saveManifest` (`manifest`), `saveImageAsset` (`image`), `saveDataFile` (`data`); a write that throws emits nothing.
- [ ] **Step 2: Run to verify they fail** `npx vitest run src/core/services/sync/__tests__/syncState.test.ts src/core/services/sync/__tests__/changeBus.test.ts src/core/services/__tests__/localFileSystem.changes.test.ts` Expected: FAIL
- [ ] **Step 3: Implement** the three new files and add the `emitSiteChange` calls (after the write resolves, never inside `withSiteOperation`'s critical section).
- [ ] **Step 4: Run to verify they pass, and run `npx vitest run src/core/services/__tests__/localFileSystem.integration.test.ts`** Expected: PASS
- [ ] **Step 5: Commit** `feat(sync): sync state, token store and local change bus`

### Task 5: Apply a tree, and the push and pull primitives

**Files:**
- Create: `src/core/services/sync/applyTree.ts`, `syncOps.ts`
- Test: `__tests__/applyTree.test.ts`, `__tests__/syncOps.test.ts`

**Interfaces:**
- Consumes: Tasks 1 to 4; `localSiteFs` functions (`saveSite`, `getAllImageAssetsForSite`, `saveAllImageAssetsForSite`, `getSiteContentFiles`, `getSiteLayoutFiles`, `getSiteThemeFiles`, `getManifestById`, `getAllDataFiles`) from `@/core/services/localFileSystem.service`.
- Produces (`applyTree.ts`): `loadLocalSnapshot(siteId: string): Promise<{ site: LocalSiteData; snapshot: SourceSnapshot; skipped: SkippedFile[] }>` (reads everything from local storage and maps it with `siteToSourceTree`) and `applySnapshotToLocal(files: TreeFiles, previous?: LocalSiteData): Promise<LocalSiteData>` (maps with `sourceTreeToSite`, writes with `saveSite` and `saveAllImageAssetsForSite`, emits no change event, returns the saved site). Writing must not call `emitSiteChange` (use a flag so an applied pull is not pushed back).
- Produces (`syncOps.ts`):
  ```ts
  export async function pushSnapshot(client: ServiceClient, remoteSiteId: string, args: {
    baseRevision: number | null; source: SourceSnapshot; built?: SourceSnapshot; message?: string;
  }): Promise<{ revision: number }>;           // prepare, upload only missing blobs, commit
  export async function pullRevision(client: ServiceClient, remoteSiteId: string, revision: number,
    have?: SourceSnapshot): Promise<SourceSnapshot>;  // download only blobs not already in `have`
  ```
  `pushSnapshot` throws `ServiceError` unchanged (`stale`, `missing_blobs`, ...). On `missing_blobs` it re-prepares and retries the upload once before throwing.

- [ ] **Step 1: Write failing tests**
  - `applyTree`: `loadLocalSnapshot` of a stored fixture site equals `siteToSourceTree` of it; `applySnapshotToLocal` writes a pulled tree so reloading from storage gives the same site and images, and emits no change event.
  - `syncOps` against a fake `ServiceClient` (in-memory, records calls): `pushSnapshot` uploads only the hashes `prepare` reports missing; commit receives the exact index; a second push of an unchanged tree uploads nothing; `missing_blobs` on commit triggers one re-upload then success; a second `missing_blobs` throws. `pullRevision` downloads only hashes absent from `have` and returns files whose hashes match the manifest.
  - A site with 5001 files makes `pushSnapshot` throw `ServiceError('too_large')` before any network call (Review Focus 1).
- [ ] **Step 2: Run to verify they fail** `npx vitest run src/core/services/sync/__tests__/applyTree.test.ts src/core/services/sync/__tests__/syncOps.test.ts` Expected: FAIL
- [ ] **Step 3: Implement** both files; the fake client lives in `src/core/services/sync/__tests__/fakeServiceClient.ts` (also used by Task 6).
- [ ] **Step 4: Run to verify they pass** Expected: PASS
- [ ] **Step 5: Commit** `feat(sync): apply a tree locally, push and pull primitives`

### Task 6: Sync engine

**Files:**
- Create: `src/core/services/sync/syncEngine.ts`
- Test: `__tests__/syncEngine.test.ts` (fake client from Task 5, `vi.useFakeTimers`)

**Interfaces:**
- Consumes: Tasks 1 to 5; `onSiteChange`; `useServicesSyncStore`; `servicesSyncState`.
- Produces:
  ```ts
  export interface EditorHooks {
    getOpenDirtyPath(siteId: string): string | null;   // content path open with unsaved edits, if any
    reloadOpenPath(siteId: string, path: string): void;
  }
  export interface SyncEngine {
    connect(siteId: string): Promise<void>;                                        // create the remote site and push the first revision
    openRemote(remoteSiteId: string): Promise<{ siteId: string }>;                 // new device: pull the latest revision, create the local site (id from the pulled manifest), store state
    disconnect(siteId: string): Promise<void>;                                     // clears state only, remote untouched
    syncNow(siteId: string): Promise<void>;
    start(): () => void;                                                            // subscribes to change bus, focus and online events; returns stop
    siteOpened(siteId: string): void;                                               // the editor calls this when a site loads: runs a pull-and-merge cycle if connected
    resolveConflicts(siteId: string, choices: Record<string, 'keep-local' | 'accept-remote'>): Promise<void>;
  }
  /** Shared per-site lock: the engine's operations and GitHub sync's entry points (`gitSyncService`, publish-time pulls) run through it so they never overlap on one site. */
  export function withSiteSyncLock<T>(siteId: string, fn: () => Promise<T>): Promise<T>;
  export function createSyncEngine(deps: {
    client: ServiceClient; hooks: EditorHooks; debounceMs?: number; now?: () => number;
  }): SyncEngine;
  ```
  Behaviour: one operation at a time per site (a promise queue shared with other sync work for that site). A change event sets `pending` and schedules a push after `debounceMs` (default 5000, restarted by each new change). A sync cycle: fetch `getSite`; if `currentRevision` is ahead of `lastSyncedRevision`, pull and three-way merge (base = `state.baseIndex`, local = current local snapshot, remote = pulled manifest) using Task 1, applying the merged tree locally, then push with `baseRevision = remote current`; a `stale` push repeats the cycle (at most 5 times). Conflicts stop pushing and set status `conflict` with the paths; `resolveConflicts` applies the user's choices, then continues. Network failure sets `offline` and retries with backoff (30 s, doubling to 10 min) and on the `online` event. `401` sets `signed-out`; `404` sets `disconnected`. A local change during a cycle leaves `pending` true so another cycle runs. If `hooks.getOpenDirtyPath` names a path that also changed remotely, that file keeps the local text and its path goes in `updateAvailable`; a clean open path calls `hooks.reloadOpenPath`. `lastSyncedRevision`, `baseIndex` and `pending` are saved after every successful step.

- [ ] **Step 1: Write failing tests** (all with the fake client and fake IndexedDB; names are the test names)
  - `connect creates a remote site, pushes revision 1 and stores the state`
  - `a content change pushes once after the debounce, not per change`
  - `openRemote on a second device pulls revision 1, creates the local site with the manifest's siteId and stores the state`
  - `two devices editing different files merge without conflict`
  - `two devices editing different lines of the same page merge`
  - `two devices editing the same line report a conflict and stop pushing; resolveConflicts accepts a mix of local and remote`
  - `a stale commit pulls, merges and retries`
  - `an applied pull does not trigger a push of itself` (no change event, pending stays false)
  - `a change made while a push is in flight causes a second push` (Review Focus 4)
  - `a pull never overwrites a pending local edit` (Review Focus 4)
  - `an open page with unsaved edits that also changed remotely goes to updateAvailable and keeps local text; a clean open page is reloaded`
  - `an offline failure sets offline and retries with backoff`, `a 401 sets signed-out and keeps pending`, `a 404 sets disconnected and leaves local data` (Review Focus 2 and 3)
  - `work is serialized per site` (two syncNow calls never overlap), and `withSiteSyncLock` serializes an arbitrary function against an engine cycle on the same site
  - `siteOpened pulls a newer remote revision for a connected site and does nothing for an unconnected one`
- [ ] **Step 2: Run to verify they fail** `npx vitest run src/core/services/sync/__tests__/syncEngine.test.ts` Expected: FAIL
- [ ] **Step 3: Implement** `createSyncEngine` and `withSiteSyncLock` per the behaviour above; wrap the GitHub sync entry points in `gitSync.service.ts` with `withSiteSyncLock` (no other change to GitHub sync) and call `engine.siteOpened` from the place that finishes `loadSite` in `siteSlice.ts`. Merge orchestration: for each `bothChanged` path, try `mergeManifest` for `manifest.json`, `mergeText` for `content/*.md`, otherwise record a conflict.
- [ ] **Step 4: Run to verify they pass** and run `npx vitest run src/core/services/sync` Expected: PASS
- [ ] **Step 5: Commit** `feat(sync): sync engine with merge, retry and status`

### Task 7: Built tree follows the public snapshot

**Files:**
- Create: `src/core/services/sync/builtTree.ts`
- Modify: `src/core/services/sync/syncEngine.ts` (call it during a cycle)
- Test: `__tests__/builtTree.test.ts`, extend `syncEngine.test.ts`

**Interfaces:**
- Consumes: `createPublicSiteSnapshot` from `@/core/services/builder/publication`; `buildSiteBundle` from `@/core/services/siteBuilder.service`; `sha256Hex`.
- Produces: `buildPublicTree(site: LocalSiteData): Promise<{ snapshot: SourceSnapshot; treeHash: string; skipped: SkippedFile[] }>` where `treeHash` is the SHA-256 of the sorted `path:hash:size` lines of the built index, and the build uses the public snapshot (the existing builder already filters drafts; do not filter again).
- Engine rule: during a cycle, after the source push, rebuild only when the public snapshot's content changed (compare a cheap hash of the public snapshot's content files, manifest structure and media references against the state's last value; draft-only edits do not change it). If `treeHash` equals `state.lastBuiltHash`, skip the built tree; otherwise include `built` in the commit and store the new hash. A site with no changed public content never builds.

- [ ] **Step 1: Write failing tests**
  - `buildPublicTree` for a site with one published and one draft page: the built index contains the published page's output path and none of the draft's content (assert on the file bodies).
  - Engine: `editing a draft pushes source only and never builds`; `publishing a page builds and pushes built together with source`; `editing a published page rebuilds`; `unpublishing a page rebuilds and the draft is absent from built`; `an identical rebuild is skipped`.
- [ ] **Step 2: Run to verify they fail** Expected: FAIL
- [ ] **Step 3: Implement** `buildPublicTree` and the engine rule.
- [ ] **Step 4: Run to verify they pass** Expected: PASS
- [ ] **Step 5: Commit** `feat(sync): push the built tree when the public snapshot changes`

### Task 8: Settings page, indicator and dialogs

**Files:**
- Create: `src/pages/sites/settings/SyncPage.tsx`, `src/features/sync/ServicesSyncIndicator.tsx`, `SignInDialog.tsx`, `OpenFromServicesDialog.tsx`, `ConflictDialog.tsx`, `src/features/sync/engineInstance.ts` (the single `createSyncEngine` with real hooks and client, started once at app start)
- Modify: `SettingsNav.tsx` (item "Sync" with the `CloudUpload` sibling icon `RefreshCw`), `SettingsLayout.tsx` or the router file that registers settings routes, the header component that renders `SyncStatusIndicator.tsx` (add `ServicesSyncIndicator`), the app entry that initialises the store (call `engine.start()`)
- Test: `src/features/sync/__tests__/*.test.tsx`

**Interfaces:**
- Consumes: Task 6 `SyncEngine`, `useServicesSyncStore`, `ServiceClient`.
- Behaviour:
  - `SyncPage`: shows account state (`me()` email or "Not signed in"), a "Sync with Sparktype Services" toggle (connect or disconnect), last synced time, status text, a "Sync now" button, and, in development builds only, a token field writing to `syncToken`.
  - `SignInDialog`: asks for an email, calls `POST /api/auth/sign-in/magic-link` with `{ email, callbackURL: <current origin> }` and says to check the inbox.
  - `OpenFromServicesDialog`: opened from the site list; lists `client.listSites()`; choosing one calls `engine.openRemote(remoteSite.id)`, which pulls the latest revision and creates the local site, then navigates to the returned `siteId`.
  - `ServicesSyncIndicator`: small icon plus label from the status (synced, syncing, offline, conflict, signed out, disconnected); clicking `conflict` opens `ConflictDialog`, clicking `signed-out` opens `SignInDialog`.
  - `ConflictDialog`: lists conflicting paths with keep-local or accept-remote per file (reuse the visual pattern of the existing GitHub conflict dialog), then calls `engine.resolveConflicts`.
  - Copy follows the repo's UI copy rules (sentence case, verb plus outcome on buttons).

- [ ] **Step 1: Write failing tests** (React Testing Library, mocked engine and client)
  - `SyncPage shows 'Not signed in' and a sign-in button when me() is unauthorized`; `toggling on calls engine.connect`; `toggling off calls engine.disconnect`; `Sync now calls engine.syncNow`; the token field is absent when not in dev mode.
  - `ServicesSyncIndicator renders the label for each status` and opens the right dialog for `conflict` and `signed-out`.
  - `ConflictDialog sends the chosen resolution per path`.
  - `OpenFromServicesDialog lists remote sites and opens the chosen one with engine.openRemote`.
  - `SignInDialog posts the email and callbackURL and shows the check-your-inbox message`.
- [ ] **Step 2: Run to verify they fail** `npx vitest run src/features/sync` Expected: FAIL
- [ ] **Step 3: Implement** the components, wire the route and nav item, add the indicator to the header, and start the engine once from the app entry.
- [ ] **Step 4: Run to verify they pass; then `npm run lint` and `npm run build`** Expected: PASS, no lint errors, build succeeds
- [ ] **Step 5: Commit** `feat(sync): sync settings, status indicator and dialogs`

### Task 9: Integration check and docs

**Files:**
- Create: `src/core/services/sync/__tests__/localService.integration.test.ts` (skipped unless `SPARKTYPE_SERVICE_URL` and `SPARKTYPE_SERVICE_TOKEN` are set), `docs/services-sync.md`
- Modify: `docs/services-design.md` (mark item 6 of the plan as built)

**Interfaces:** Consumes everything above with the real `createServiceClient` and a local `sparktype-services` (Docker Postgres and MinIO).

- [ ] **Step 1: Write the integration test** (skipped by default): two engines with separate fake local storages and one real service site: device A connects and edits; device B opens from services and sees the files; both edit different files and converge; a draft edit never produces a built tree; publishing does.
- [ ] **Step 2: Run it against a local service** (instructions in `docs/services-sync.md`: start the service with `ALLOW_CONSOLE_MAIL=true`, sign in through the magic link in its console, copy the bearer token) and record the output in the PR description.
- [ ] **Step 3: Write `docs/services-sync.md`**: how sync works (what syncs, what never does), the status meanings, running the integration test, the sign-in prerequisites (`api.sparktype.org`, `WEB_ORIGINS`), and the limits.
- [ ] **Step 4: Run the full suite** `npm test && npm run lint && npm run build` Expected: all pass
- [ ] **Step 5: Commit** `docs(sync): services sync guide and integration check`
