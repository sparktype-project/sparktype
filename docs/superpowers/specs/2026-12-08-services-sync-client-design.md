# Sparktype Services sync client: design

Date: 2026-12-08. Status: draft for approval (revised after builder check and the user's answers).

## Intent

Sparktype keeps sites in the browser (IndexedDB), which can be cleared and exists on one device only. Sparktype Services (`sparktype-services`, live on Render, R2-backed) now offers a private, versioned store for a user's sites. This client connects the editor to it so one person can edit the same site from several devices, never lose work, and publish a built site from it.

Why: storage in the browser is no longer assumed ephemeral enough to justify Tauri, and the service already provides sites, revisions, compare-and-set pushes and presigned uploads. The editor needs the other half.

## Goals

- Sign in to the service from the editor and connect a local site to a remote site (once).
- Push source automatically after content changes settle, including drafts. Drafts live in the private store and are never built or made public.
- Pull newer revisions when a site opens and when the window regains focus.
- Merge two devices' changes by file (three-way, against the last synced revision). Ask the user only for same-file conflicts.
- Keep the built tree equal to the public snapshot: after any change that alters what the public site would contain (publishing a page, editing a published page, unpublishing or deleting one), rebuild with the existing builder (which already drops drafts) and push the built tree after a short delay. Draft-only edits never trigger a build.
- Show sync status (synced, syncing, offline, conflict, signed out) without blocking editing.
- Keep working offline; syncing catches up later.
- Stay compatible with multi-user editing later: per-file merge against a base revision is the same model.

## Non-goals

- Several people editing one site (needs sharing in the service first).
- Real-time collaboration, CRDTs, presence.
- Scheduled pages (no server-side build yet; the build keeps its current rule).
- Public hosting from the store (deploying to Netlify or GitHub stays as it is).
- Removing Tauri and local WebAuthn. These are separate cleanup tasks; the client adds no Tauri branches and no dependence on `authSlice` or `webauthn.service`.
- Newsletter and ActivityPub.

## Anti-goals (failure even if it works)

- Silent data loss: an overwrite of unpushed local edits, or a lost remote revision.
- Anything unpublished (draft) reaching the built tree or any public place.
- Secrets leaving the browser. `SiteSecrets` (API keys and tokens) must never be in the source tree.
- Editing blocked or slowed by network state.

## Constraints

- Service API (all under `/v1`, bearer or cookie session): `POST/GET /sites`, `GET/DELETE /sites/:id`, `POST /sites/:id/push/prepare` and `/push/commit` (base revision, `trees: { source, built? }`, each tree maps a path to `{ hash: sha256 hex, size }`), `GET /sites/:id/revisions[/n]`, download URLs, `POST .../restore`. A stale base gives 409; missing blobs give 422 `missing_blobs`; limits 25 MB per file, 5000 files per push, 500 MB per user, 5 MB request body. Uploads go straight to R2 with presigned `PUT` and the `x-amz-checksum-sha256` header. Details: `sparktype-services/docs/superpowers/specs/2026-12-08-store-design.md`.
- Sign-in: magic link and passkeys through Better Auth. `api.sparktype.org` is being attached (certificate deploying); the service then needs `BASE_URL=https://api.sparktype.org`, `COOKIE_DOMAIN=sparktype.org`, `WEB_ORIGINS` including the editor's origin and `PASSKEY_RP_ID=sparktype.org`. The editor is assumed to be served from `app.sparktype.org`. Development uses a local service with the console mail sender and a bearer token.
- Editor storage: `LocalSiteData` = manifest, `contentFiles` (markdown with frontmatter), `layoutFiles`, `themeFiles`, `dataFiles`, `secrets`, plus image blobs in the `images` blob namespace. Metadata store (`readMetadata`/`writeMetadata` in `siteStorage.service.ts`) holds per-site state, as `gitSyncState` does.
- The build derives a public snapshot (`builder/publication.ts`): `frontmatter.published === false` marks a draft. The client must not filter drafts itself.
- Path rules from the service apply to tree keys (NFC, no control characters, well-formed UTF-16).

## Approaches considered

- A. One provider that does everything (a `sparktype-services` entry in the `PublishingProvider` registry with source sync inside it). Tidy, but the interface is one-way and user-triggered; automatic two-way sync with merging and status would outgrow it.
- B. A separate sync module plus a thin provider. Sync (automatic, stateful, two-way) and publishing (explicit, one-way) have different lifecycles; the pure merge logic is easy to test and is what multi-user will build on. More code up front.
- C. A cloud backup target (zip). Rejected: loses file-level hashing and merging.

Chosen: B (the user's choice, recommended), with one change agreed afterwards: the thin publishing provider is dropped. Because the built push is automatic and owned by the sync module, a provider would add nothing. "Sync with Sparktype Services" is a per-site setting beside the publishing target, so a site can publish to Netlify or GitHub and still sync to the store.

## Design

### Modules (new, under `src/core/services/sync/`)

- Service client: base URL, bearer token storage, typed calls for the API above, error mapping (`stale`, `missing_blobs`, `too_large`, `unauthorized`, `offline`). No other code calls `fetch` for the service.
- Tree mapper: `LocalSiteData` plus image blobs to a source tree (`path -> bytes`) and back. In `manifest.json` it strips `auth` and `settings.imageProviders` going out and keeps the local device's values when merging back in; `publishingConfig` syncs (targets only, tokens stay in `secrets`). Proposed layout: `manifest.json`, `content/<path>.md` (raw markdown with frontmatter), `layouts/...`, `themes/...`, `data/...`, `images/...`. Excludes `secrets` and any derived data (derivatives, caches, snapshots, imports, exports).
- Hashing: SHA-256 of each file; reuse the previous hash when a file is unchanged (cache by path and modified marker) so a push of a large site stays cheap.
- Merge (pure): inputs base tree, local tree, remote tree (path to hash); output merged tree plus a list of conflicts. Rules: changed on one side only wins; same change on both sides is no conflict; deleted on one side and unchanged on the other deletes; changed versus deleted is a conflict; changed on both sides is a conflict for the file, with markdown first attempted as a line-level three-way merge and falling back to a conflict; `manifest.json` merged by key (and by structure node where practical) with a conflict only when the same key differs.
- Sync engine: push, pull and merge loop per connected site, with a queue so one operation runs per site at a time; debounce after local changes; pull on site open and on window focus; retry with backoff when offline or on 5xx; handles 409 by pulling, merging and pushing again.
- State (metadata store `servicesSyncState`, key = local site id): remote site id, last synced revision, last synced source tree (path to hash, for the next merge base), pending flag, status, last error. Auth token in its own metadata store entry, not in `LocalSiteData`.
- Status slice and UI: a status indicator in the site header, a sign-in and connect dialog, a conflict resolution screen reusing the GitHub keep-local or accept-remote flow from `gitConflict.service.ts` per file.
- Built-tree pusher (inside the sync module): builds the public snapshot with the existing builder, maps it to a built tree, and pushes it together with the source tree, so a revision always carries both. It keeps the hash of the last pushed built tree and skips the push when a rebuild produces an identical tree. No change to `publishing.service.ts` or `SupportedProvider`.
- Settings: a "Sync with Sparktype Services" section in site settings (connect, disconnect, status, account), independent of `publishingConfig.provider`.

### Flows

1. Sign in: the user enters an email; the service sends a magic link; the link opens on `api.sparktype.org`, which sets a session cookie for `sparktype.org`; the client calls the API with `credentials: "include"`. A development-only token field supports a local service and tests. Passkeys are available in the service; their UI is out of scope for version one.
2. Connect: choose "Sync with Sparktype Services" in site settings; if the site has no remote id, `POST /sites` and push the first revision. On a new device, "Open from Sparktype Services" lists remote sites (`GET /sites`); picking one pulls the latest revision and creates a local site whose `siteId` is the `siteId` inside the pulled `manifest.json`. All devices therefore share one site id and nothing is rewritten. The remote site id is stored in the sync state.
3. Edit: local autosave stays as today. A change marks the site pending; after the debounce, push source. A push that returns 409 pulls, merges, and retries. A conflict stops pushing until resolved and shows status "conflict".
4. Open or focus: fetch the current revision; if newer than the last synced one, pull and merge; never overwrite pending local edits.
5. Public snapshot changes: after any change that alters the public snapshot (publish, edit of a published page, unpublish, delete, or a settings change that affects the build) and a short delay, rebuild and push source and built trees together. Compare the new built tree with the last pushed one and skip identical results. Edits to drafts only push source.
6. Pull while a page is open: a pull merges everything except a page that is open with unsaved edits and also changed remotely; that page keeps the user's text and shows an "update available" banner until saved or discarded. If the open page has no unsaved edits it reloads. The engine gets a hook into the editor to learn which page is open and dirty.
7. GitHub sync and Services sync can both be on. They are independent, each with its own base, and share a per-site lock so only one sync runs at a time on a site.

### Testing

- Merge logic: table-driven unit tests written first, including delete versus edit, identical edits, manifest key merges, frontmatter edits, binary files.
- Sync engine against an in-memory fake of the service client, with scripted interleavings (two devices, offline, 409, `missing_blobs`).
- One integration test against a locally running `sparktype-services` (Docker, MinIO) in CI-optional mode.
- No tests that call the production service.

## Left to the builder

- Exact path layout inside the source tree, as long as secrets and derived data are excluded and round-trips are lossless.
- Debounce and backoff timings.
- Where the status indicator and dialogs sit in the existing UI.
- Line-level merge implementation (a small library or a short in-house diff3).
- Whether first-time pull streams or batches downloads.

## Open items

- Real magic links need a Resend sender (until then the service logs links with `ALLOW_CONSOLE_MAIL`); real cookie sessions need the service reconfigured for `api.sparktype.org` once the certificate is live.
- Service-side: `WEB_ORIGINS` must include the editor's origin, and the R2 bucket CORS already allows `https://app.sparktype.org` and `http://localhost:5173`.
- Whether image uploads larger than 25 MB need a user message or resizing before sync.
