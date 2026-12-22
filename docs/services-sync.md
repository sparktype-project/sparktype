# Sparktype Services sync

How the editor syncs a site to Sparktype Services. Design:
`docs/superpowers/specs/2026-12-08-services-sync-client-design.md`.

## What syncs

Each push sends a source tree plus, when the public site changed, a built tree.

- Markdown content, **drafts included**, with frontmatter.
- The manifest (`manifest.json`), without the device-local fields below. Target tokens stay in
  `secrets`.
- Layout files, theme files, and site data files as stored in `LocalSiteData`.
- Uploaded (custom) theme bundles from the per-site `customThemeFiles` store, per site, under
  `custom-themes/<themeName>/<filePath>` so they never collide with the `themes/` tree files. Text
  files come back as strings and binary files (fonts, images) as blobs, byte for byte; a file is a
  string only when its bytes are valid UTF-8 and its extension is a text type (json, hbs, css, js,
  html, md, txt, svg, xml, yml, yaml). Files over 25 MB or with invalid paths are skipped and
  reported, like any other file. Removing a theme on one device removes it on the others.
- Original images, byte for byte.

## What never syncs

- `secrets` (API keys, tokens) — never read by the tree mapper.
- `manifest.auth`, `manifest.publishingConfig` and `manifest.settings.imageProviders` — stripped
  on the way out; each device keeps its own values when a pulled tree is applied. Publishing
  settings never leave the device, so a pulled `publishingConfig` is ignored and never causes a
  conflict. A first open gets the default a new local site gets (no publishing target set).
- Image derivatives, caches, snapshots, imports and exports — they are rebuilt locally.
- **Custom block bundles are not synced yet.** Nothing uploads a custom block yet (no import flow
  calls `saveCustomBlockBundle`), so the `customBlockFiles` store has nothing to map. This is a
  known gap for when block upload ships. Uploaded themes are synced (above).

## Pulled data is not trusted

- **Site id.** A pull always writes to the linked local site's id and ignores the `siteId` in the
  pulled `manifest.json`, even when it is missing or names another site.
- **First open.** Opening a cloud site for the first time uses the tree's siteId as the new local
  id. If that id already belongs to a different local site (local-only, or linked to another
  remote site), opening is refused with a clear message and nothing is changed. A remote site
  already linked here is reported as already on this device, whatever its tree's manifest says.

## The built tree

The built tree is the public site the builder produces from the public snapshot, so drafts are
already excluded and are never made public by sync.

- The engine rebuilds only when the public snapshot changes: published content, manifest
  structure/settings, referenced images, or a file of the active uploaded theme
  (`manifest.theme.name`). Editing an uploaded theme the site does not use pushes source only. A
  draft-only edit does not rebuild.
- Uploading a theme, or deleting one, marks the site changed and pushes after the debounce, like
  any other local write.
- Every push still carries a built tree. When no rebuild is needed, the previous built tree is
  carried forward unchanged, so a revision always has both trees.
- An identical rebuild is skipped rather than pushed again.
- A built tree the service rejects as too large is dropped once; the previous tree is carried and
  the status reports that the built site was not updated.

Before the tree is mapped, sync strips device-local fields the builder copies into the bundle:
`manifest.auth`, `manifest.publishingConfig` and `manifest.settings.imageProviders` are deleted
from the built `_site/manifest.json`, and the `providers` block is deleted from the built
`_site/data/media.json` (its provider id, `imageService` and per-image entries stay). The
existing Netlify and GitHub publish flows still upload the unsanitised `manifest.json` the
builder produces; that is pre-existing behaviour outside this branch and is unchanged here.

## Status

The site header and the Sync settings page show one of:

- **Synced** — local and remote match at the last revision.
- **Syncing** — a push, pull or merge is running.
- **Offline** — the service could not be reached. Work stays local and retries with backoff
  (30 s, doubling to 10 min), and on the next focus or online event.
- **Conflict** — both devices changed the same lines; nothing more is pushed until resolved.
- **Signed out** — the session or token expired. Cloud sites the service already holds are removed
  from the device straight away. Sites with changes that have not synced (or in conflict) are kept,
  marked pending, and sync after the same account signs in again; a different account signing in
  purges them. The queue of remote sites waiting to be deleted is never cleared by a purge.
- **Disconnected** — the remote site was deleted. The local site is untouched.
- **Sync failed** — a failure with a fixed message (for example an invalid path); it needs a
  person.

Files skipped by the size or path rules are listed in the site's sync status; the rest of the
site still syncs.

## Conflicts

Merging is three-way, per file, against the last synced revision:

- Changed on one side only wins; an identical change is not a conflict.
- Deleted on one side and unchanged on the other deletes the file.
- Changed versus deleted is a conflict.
- Markdown changed on both sides is merged line by line.
- `manifest.json` is merged by key. Arrays of objects with a stable key (`structure` and its
  `children` by `path`, `collectionItems` by `path`, `collections`, `tags`, `tagGroups`, `layouts`
  and `themes` by `id`) merge element by element; other arrays and scalars are whole values.

A content conflict opens the conflict dialog with keep-local or accept-remote per file. Nothing is
pushed until every file has a choice. A page open with unsaved edits that also changed remotely
keeps the user's text and shows an update-available banner; a clean open page reloads.

## Accounts on a shared browser

A cloud site is stored on the device as an ordinary local site plus a sync record. The record
carries the `ownerId` of the account that linked it. A site with no sync record is local-only and
is never touched by anything below.

- **Sign-out** purges every cloud site from the device (site data, secrets, assets, sync record
  and status) after the service confirms the sign-out. If the service call fails, nothing is
  purged and the person stays signed in.
- **Unsynced changes block sign-out.** A cloud site with `pending: true` or a conflict stops the
  sign-out, and the account store returns the site ids and names. The sign-out dialog offers
  "Sync now" (sync those sites, then sign out), "Discard changes and sign out" (with a second
  confirmation) and "Cancel". Offline, only discard and cancel are offered.
- **A different account signing in** purges the previous account's cloud sites even when no
  sign-out ran here (for example an expired session). After `me()` and `listSites()` succeed, each
  record is kept if its `ownerId` is the signed-in user, stamped and kept if it has no owner and
  its remote site is in the user's list, and otherwise purged. Pending changes of another account
  are discarded without a prompt. If `listSites()` fails, nothing is purged.
- **Guard.** The sites page leaves out rows whose record has a different `ownerId`, and
  `/sites/:id/*` redirects to the sites list. While signed out nothing is hidden, so an owner can
  sign back in.

Records written before owners were stored have no `ownerId`; the first signed-in refresh backfills
them as above.

## Limits

- 25 MB per file. Larger originals and uploaded theme files are skipped and reported; larger
  built files are left out.
- 5000 files per push, counting source plus built (a path in both trees counts twice, and every
  uploaded theme file counts). The client refuses a larger push before any network call.
- 500 MB per user, counted by the service.
- 5 MB per request body; file bodies go straight to object storage with presigned uploads.
- The service keeps the last 20 revisions per site.

## Sign-in prerequisites

- The editor is served from `app.sparktype.org`; the service from `api.sparktype.org`. Browser
  sign-in needs both under the same registrable domain so the `SameSite=Lax` session cookie is
  sent.
- Service environment: `BASE_URL=https://api.sparktype.org`,
  `COOKIE_DOMAIN=sparktype.org`, `PASSKEY_RP_ID=sparktype.org`, and `WEB_ORIGINS` containing the
  editor origin (the bucket's CORS policy must allow it too).
- On a different API host (for example `*.onrender.com`), browser cookies do not work; only a
  bearer token does. Development builds show a token field in site settings for that.

## Running the integration test

The test is skipped unless both variables are set, so the normal suite stays hermetic.

1. Start the service's dependencies: `docker compose up -d --wait` in `sparktype-services`
   (Postgres on `localhost:5433`, MinIO on `localhost:9000`, the `sparktype-test` bucket).
2. Run migrations and start the service (Node 26, its `.nvmrc`/`engines`) with the `.env.example`
   values, `DATABASE_URL` pointing at `sparktype_test`, `RUN_MIGRATIONS_ON_BOOT=true` and
   `PORT=3000`.
3. Sign in with any address:
   `POST /api/auth/sign-in/magic-link` with `{ "email", "callbackURL": "http://localhost:5173" }`
   and `Origin: http://localhost:5173`. In development the link is printed to the service log.
   Open it with `curl -D -` and read the `set-auth-token` response header; that is the bearer
   token.
4. Run (Node 22 for the editor):

   ```sh
   SPARKTYPE_SERVICE_URL=http://localhost:3000 SPARKTYPE_SERVICE_TOKEN=<token> \
     npx vitest run src/core/services/sync/__tests__/localService.integration.test.ts
   ```

The test creates one remote site per case, named with a random suffix, and deletes it at the end.
It needs no cookies: the bearer token path is used. Never commit the token, the link or the email.

## Known limitations

- Custom block bundles do not sync yet (above).
- Every cycle that has work hashes the site's images to see whether the public site changed. The
  engine skips a cycle with nothing to do, but a large image library still costs a hash pass
  each time something needs syncing.
- Conflicts are per file. A `manifest.json` conflict is offered only when the same key changed
  differently on both devices (or was deleted on one side and changed on the other); edits to
  different keys merge without asking.
- Secrets stay on the device that entered them; a second device must enter its own keys.
- One account, many devices. Sharing a site between people needs sharing in the service first.
- No real-time collaboration: sync after a debounce, on site open, and on window focus.
- The service stores revisions; it does not host or deploy the site. Publishing to Netlify or
  GitHub is unchanged.
- Only the last 20 revisions are retained, and a single file over 25 MB is skipped rather than
  resized.
