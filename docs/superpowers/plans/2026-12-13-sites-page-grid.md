# Sites page grid and site thumbnails Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the sites table with the editor-style two-column shell, sidebar filters and a thumbnail grid, and capture real site thumbnails on publish and on leaving the editor.

**Architecture:** A new `SitesLayout` (sidebar of filter links, header, content column) wraps the sites page at `/`. `HomePageDashboard` renders `SiteCard`s from the existing `buildSiteRows` model, so row logic, dialogs and cloud behaviour are unchanged. Thumbnails are a separate service: render the home page to HTML (as the in-app preview does), rasterise it in a hidden same-origin iframe with `html2canvas-pro`, downscale to WebP, store it in a local metadata store, and show it through a hook. Captures are queued one at a time and skipped when the site has not changed.

**Tech Stack:** React 19, TypeScript, react-router (hash), Zustand, Tailwind, shadcn, localforage (via `siteStorage.service`), `html2canvas-pro`, Vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-13-sites-page-grid-design.md`. Designs: Axo file "Sparktype" (`29fd5fe6-4690-458a-ae04-6c0b9992286c`), page "Sites page (grid)". Brief for status words and flows: `docs/cloud-sites-page-brief.md`.

## Global Constraints

- Sentence case everywhere. Buttons: "Import", "Create site", "Create cloud site", "Sign in", "Back up sites", "Back up site", "Fix billing", "Try again", "Clear search". One word per concept: "Back up" (never "Export" on this page), "Delete site".
- Status words (pill on the thumbnail, cloud cards only): Online, Offline, Going online, Suspended. Sync conflict line: "Needs your attention".
- Origin badge: cloud icon, accessible name "Sparktype Cloud"; laptop icon, accessible name "On this device". Shown in the All sites view; optional in filtered views.
- Thumbnail: 4:3. Capture 1200 x 900, stored as WebP about 640 x 480, quality 0.8, at most 100 KB. Placeholder: neutral tile (`bg-muted`) with an image icon. Never an error state.
- No manual refresh control. Captures happen on publish and on leaving the editor only.
- Shell: sidebar 220px, header 56px, content column `max-w-[1000px]`, page title `text-3xl font-bold`. Card width fills a 3-column grid (`grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5`).
- Touch targets at least 24px (44px for the row menu on touch). Thumbnails are decorative (`alt=""`).
- Run tests with `NODE_OPTIONS=--no-experimental-webstorage`. If a full run times out under load, rerun the failing file alone.
- Out of scope, own plan: Create site dialog selecting Sparktype Cloud by default and the sign-in gate on opening (gap B5); uploading captures to the cloud service; the Account menu item (gap A4).

## Review Focus

- A site that has no home page, or whose render throws: capture must fail quietly and leave the placeholder.
- A capture that takes long or the person navigates away mid-capture: the hidden iframe must be removed and nothing may leak.
- Two captures queued for one site, or many sites queued after a bulk import: one at a time, deduplicated, no UI jank.
- A site deleted while queued or after capture: its stored thumbnail is removed and a queued capture is dropped.
- Thumbnail blob URLs: revoked on unmount and on change.
- Signed out, no sites, filter with no matches, search with no matches, cloud list loading and failed: every state has a screen (boards: All sites · Signed out, Cloud · No cloud sites, Search no results, Site card · States).
- A card name that is very long, or an address that is long: clamps, full text in `title`.

## File Structure

- Create `src/core/services/thumbnails/siteThumbnail.store.ts`: read, write and delete a stored thumbnail.
- Create `src/core/services/thumbnails/captureHomePage.ts`: render, rasterise, downscale.
- Create `src/core/services/thumbnails/thumbnailQueue.ts`: serialised, deduplicated, skip-if-unchanged.
- Create `src/features/sites/useSiteThumbnail.ts`: object URL for a site's thumbnail.
- Create `src/features/sites/SitesLayout.tsx`, `SitesSidebar.tsx`, `SitesHeader.tsx`: the shell.
- Create `src/features/sites/SiteCard.tsx`, `SiteGrid.tsx`: replace `SiteRowItem.tsx`, `SitesTable.tsx`, `SitesToolbar.tsx` (deleted).
- Modify `src/features/sites/siteRows.ts`: `SiteFilter`, copy, sublines.
- Modify `src/pages/HomePageDashboard.tsx`: use the shell and grid; keep all handlers and dialogs.
- Modify `src/App.tsx`: wrap `/` in `SitesLayout`.
- Modify `src/pages/sites/SiteLayout.tsx`, `src/features/editor/components/publish/PublishDialog.tsx`, `src/features/publishing/PublishSiteFlow.tsx`, `src/features/publishing/PublishPageFlow.tsx`, `src/core/state/slices/siteSlice.ts` (delete): capture triggers and cleanup.

## Task 1: Spike, can the capture look right?

Goal: decide whether `html2canvas-pro` reproduces the bundled themes well enough. No production code.

**Files:**
- Create (scratch only): a Playwright script under `$PANE_SCRATCH_DIR` or the scratchpad directory, not committed.
- Modify: `docs/superpowers/specs/2026-12-13-sites-page-grid-design.md` (append a "Spike result" section).

- [ ] **Step 1:** In the dev app, create one site per bundled theme (Sparktype theme, Sparkdocs) with a home page that has a heading, paragraphs, an image, a button and a collection list. Run `npm run dev`.
- [ ] **Step 2:** From the browser console or a script, render the home page with `render(site, resolution, { siteRootPath: '/', isExport: false, forIframe: true })` (see `SiteViewer.tsx`), load the HTML into a hidden 1200 x 900 iframe with `srcdoc` and `sandbox="allow-same-origin"`, wait for `load`, `document.fonts.ready` and all images, call `html2canvas(iframe.contentDocument.documentElement, { width: 1200, height: 900, windowWidth: 1200, useCORS: true })`, and save the canvas as PNG.
- [ ] **Step 3:** Compare each PNG with the in-app preview screenshot. Record: fonts correct, images present, layout matches, anything missing.
- [ ] **Step 4:** Write the verdict in the spec. If it is good enough, continue. If not, stop and ask: either accept lower fidelity (placeholder plus a palette tile) or choose another rasteriser.

Expected: a written verdict with two screenshots per theme.

## Task 2: Thumbnail store

**Files:**
- Create: `src/core/services/thumbnails/siteThumbnail.store.ts`
- Test: `src/core/services/thumbnails/__tests__/siteThumbnail.store.test.ts`

**Interfaces:**
- Produces: `interface StoredThumbnail { blob: Blob; capturedAt: number; contentHash: string }`; `getThumbnail(siteId: string): Promise<StoredThumbnail | null>`; `putThumbnail(siteId: string, value: StoredThumbnail): Promise<void>`; `deleteThumbnail(siteId: string): Promise<void>`. Backed by `readMetadata`, `writeMetadata`, `removeMetadata` with store name `siteThumbnails`.

- [ ] **Step 1: Write the failing tests:** `putThumbnail` then `getThumbnail` returns the same blob, time and hash; `getThumbnail` on an unknown site returns `null`; `deleteThumbnail` removes it; a second `putThumbnail` replaces the first.
- [ ] **Step 2: Run:** `NODE_OPTIONS=--no-experimental-webstorage npx vitest run src/core/services/thumbnails` Expected: FAIL (module missing).
- [ ] **Step 3: Implement** the three functions over the metadata helpers in `siteStorage.service.ts`.
- [ ] **Step 4: Run** the same command. Expected: PASS.
- [ ] **Step 5: Commit** `feat(thumbnails): store for site thumbnails`.

## Task 3: Capture a home page

**Files:**
- Create: `src/core/services/thumbnails/captureHomePage.ts`
- Test: `src/core/services/thumbnails/__tests__/captureHomePage.test.ts`

**Interfaces:**
- Consumes: `resolvePageContent(site, [])`, `render(...)`, `sha256Hex` (`sync/hash.ts`).
- Produces: `captureHomePage(site: LocalSiteData): Promise<{ blob: Blob; contentHash: string } | null>` (null on any failure); `computeContentHash(site: LocalSiteData): Promise<string>` (SHA-256 over `JSON.stringify` of the manifest plus each content file's path and body, sorted by path).
- Constants exported: `CAPTURE_WIDTH = 1200`, `CAPTURE_HEIGHT = 900`, `THUMB_WIDTH = 640`, `THUMB_HEIGHT = 480`.

- [ ] **Step 1: Write failing tests** (jsdom cannot rasterise, so inject the rasteriser): `computeContentHash` is stable for equal sites and changes when a content file body changes; `captureHomePage` returns `null` when the page resolves to `PageType.NotFound`; returns `null` when `render` throws; calls the injected rasteriser with a 1200 x 900 iframe document and returns its blob; removes the iframe from the DOM in both the success and failure paths.
- [ ] **Step 2: Run** the file. Expected: FAIL.
- [ ] **Step 3: Implement** with a module-level `setRasteriser(fn)` for tests and `html2canvas-pro` as the default. The default creates the hidden iframe (off-screen, `aria-hidden`, `sandbox="allow-same-origin"`), waits for load, fonts and images with a 10 second ceiling, rasterises, draws onto a 640 x 480 canvas (cover-fit, top-aligned), and encodes WebP at quality 0.8 (PNG if WebP is unsupported). Always remove the iframe in `finally`.
- [ ] **Step 4: Run** the file. Expected: PASS.
- [ ] **Step 5: Commit** `feat(thumbnails): capture a site's home page`.

## Task 4: Capture queue

**Files:**
- Create: `src/core/services/thumbnails/thumbnailQueue.ts`
- Test: `src/core/services/thumbnails/__tests__/thumbnailQueue.test.ts`

**Interfaces:**
- Consumes: Task 2 and Task 3 functions; `useAppStore.getState().getSiteById`.
- Produces: `requestThumbnail(siteId: string, options?: { force?: boolean }): void` (fire and forget); `cancelThumbnail(siteId: string): void`; `onThumbnailChange(listener: (siteId: string) => void): () => void`.

- [ ] **Step 1: Write failing tests** (fake capture): one capture runs at a time; two requests for one site in a row run once; without `force`, a site whose stored hash equals its current hash is skipped; with `force`, it is captured anyway; `cancelThumbnail` drops a queued capture; a site missing from the store when its turn comes is dropped; a `null` capture stores nothing and does not throw; listeners are told after a successful store.
- [ ] **Step 2: Run** the file. Expected: FAIL.
- [ ] **Step 3: Implement** a FIFO queue with a `Set` of queued ids; start the next job on the next idle moment (`requestIdleCallback` with a `setTimeout` fallback of 500 ms) so editing and navigation are not blocked.
- [ ] **Step 4: Run** the file. Expected: PASS.
- [ ] **Step 5: Commit** `feat(thumbnails): serialised capture queue`.

## Task 5: Triggers and cleanup

**Files:**
- Modify: `src/pages/sites/SiteLayout.tsx`, `src/features/editor/components/publish/PublishDialog.tsx`, `src/features/publishing/PublishSiteFlow.tsx`, `src/features/publishing/PublishPageFlow.tsx`, `src/core/state/slices/siteSlice.ts`.
- Test: add cases to the existing tests next to each, plus `src/pages/sites/__tests__/SiteLayout.thumbnail.test.tsx`.

**Interfaces:** Consumes `requestThumbnail`, `cancelThumbnail`, `deleteThumbnail`.

- [ ] **Step 1: Write failing tests:** unmounting `SiteLayout` for a site calls `requestThumbnail(siteId)` without `force`; a successful `publishSite` result in `PublishDialog` calls `requestThumbnail(siteId, { force: true })`, and a failed result does not; `PublishSiteFlow` and `PublishPageFlow` call it with `force: true` after `setSiteOnline` succeeds, not when it throws; `deleteSiteAndState(siteId)` calls `cancelThumbnail` and `deleteThumbnail`.
- [ ] **Step 2: Run** those files. Expected: FAIL.
- [ ] **Step 3: Implement.** In `SiteLayout`, call `requestThumbnail` in the cleanup of the effect that sets the active site, only when `site?.contentFiles` was loaded.
- [ ] **Step 4: Run** the files. Expected: PASS.
- [ ] **Step 5: Commit** `feat(thumbnails): capture on publish and on leaving the editor`.

## Task 6: Thumbnail hook

**Files:**
- Create: `src/features/sites/useSiteThumbnail.ts`
- Test: `src/features/sites/__tests__/useSiteThumbnail.test.tsx`

**Interfaces:**
- Consumes: `getThumbnail`, `onThumbnailChange`.
- Produces: `useSiteThumbnail(siteId: string | undefined): string | null` (an object URL, or `null` for the placeholder).

- [ ] **Step 1: Write failing tests:** returns `null` first, then a URL once a stored thumbnail loads; returns `null` for an `undefined` id; updates when `onThumbnailChange` fires for that id and ignores other ids; revokes the previous URL on change and on unmount.
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement** with an effect keyed on `siteId`.
- [ ] **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit** `feat(sites): hook for a site's thumbnail`.

## Task 7: Row model changes

**Files:**
- Modify: `src/features/sites/siteRows.ts`
- Test: `src/features/sites/__tests__/siteRows.test.ts`

**Interfaces:** `SiteFilter` stays `'all' | 'cloud' | 'local'`. Add `SiteRow.needsAttention?: boolean` (true when the sync state is a conflict) and `SiteRow.pageCount?: number` replacing the local subline text. `LocalSiteSummary` gains `pageCount?: number`. A local row's `subline` is `"{n} page"` or `"{n} pages"` (1 and 0 correct: "0 pages", "1 page").

- [ ] **Step 1: Write failing tests:** the plural cases for local sublines (0, 1, 12); a conflict sync state sets `needsAttention` and the sync line is "Needs your attention"; `filterRows` still filters by kind and query.
- [ ] **Step 2: Run** the file. Expected: FAIL.
- [ ] **Step 3: Implement** and feed `pageCount` from `useSiteRows.ts` (count of content files that are pages).
- [ ] **Step 4: Run** the file and `useSiteRows.test.tsx`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(sites): page counts and attention state in the row model`.

## Task 8: Site card and grid

**Files:**
- Create: `src/features/sites/SiteCard.tsx`, `src/features/sites/SiteGrid.tsx`
- Delete: `src/features/sites/SiteRowItem.tsx`, `SitesTable.tsx`, `SitesToolbar.tsx` and their tests (`SiteRowItem.test.tsx`, `SitesToolbar.test.tsx`).
- Test: `src/features/sites/__tests__/SiteCard.test.tsx`, `SiteGrid.test.tsx`

**Interfaces:**
- Produces: `SiteCard(props: SiteRowItemProps-compatible & { showOrigin: boolean })`, where the actions are the same callbacks `SiteRowItem` took (`onOpen`, `onOpenRemote`, `onVisit`, `onSettings`, `onDownloadLocalCopy`, `onMoveToCloud`, `onExport`, `onDelete`, `onTakeOnline`, `onTakeOffline`, `onFixBilling`). `SiteGrid({ rows, loading, showOrigin, ...actions })` renders `rows` then, while `loading`, two skeleton cards.
- Behaviour: the card name is a link (a button for remote-only rows) that opens the site; the thumbnail is `alt=""`; the status pill is on the thumbnail's top left for cloud rows; the origin badge is on the top right with an accessible name; the row menu is `aria-label="Actions for {name}"`, 44px target on touch; menu items: Edit site, Visit site, Site settings, Take site online / Take site offline, Download a local copy, Move to Sparktype Cloud, Back up site, Delete site (as `row.actions` allows); a suspended card has `opacity-60` thumbnail and a "Fix billing" button; a title longer than two lines clamps with the full name in `title`.

- [ ] **Step 1: Write failing tests** for: name link calls `onOpen`; remote-only name calls `onOpenRemote`; status pill text per status; origin badge names; placeholder when `useSiteThumbnail` returns `null` and an `<img alt="">` when it returns a URL; menu items present per `row.actions`; "Back up site" calls `onExport`; "Fix billing" shown only when suspended; `needsAttention` shows "Needs your attention"; skeleton cards render while `loading`; the menu button name is "Actions for {name}".
- [ ] **Step 2: Run** the new tests. Expected: FAIL.
- [ ] **Step 3: Implement** both components using existing `Button`, `DropdownMenu` and the shared status-tone dot classes (move `TONE_DOT` here).
- [ ] **Step 4: Run** the new tests. Expected: PASS.
- [ ] **Step 5: Commit** `feat(sites): site card and grid replace the table`.

## Task 9: Shell: layout, sidebar, header

**Files:**
- Create: `src/features/sites/SitesLayout.tsx`, `SitesSidebar.tsx`, `SitesHeader.tsx`
- Modify: `src/App.tsx`
- Test: `src/features/sites/__tests__/SitesSidebar.test.tsx`, `SitesHeader.test.tsx`

**Interfaces:**
- `SitesLayout`: `<div className="relative flex h-screen overflow-hidden">` with `SitesSidebar`, then a column holding `SitesHeader` and `<main className="flex-1 overflow-y-auto"><Outlet/></main>`; on small screens the sidebar becomes a bottom bar exactly as `SiteSidebar` does (reuse its `asideClass` values).
- `SitesSidebar({ counts: { all, cloud, local }, cloudUsage: { used: number; max: number } | null, signedIn: boolean })`: three `NavLink`s to `/`, `/?show=cloud`, `/?show=local`, `aria-current="page"` on the active one (read `useSearchParams`), icons `LayoutGrid`, `Cloud`, `Laptop`, count beside each (the cloud count is omitted when signed out), a brand row `Sparktype` linking to `/`, and a meter "Cloud sites {used} of {max}" at the foot when `cloudUsage` is not null.
- `SitesHeader({ query, onQueryChange, showSearch, onImport, onCreate, signedIn, accountEmail, onSignIn, ... })`: search field (shown only when `showSearch`), Import (a dropdown: Upload ZIP file, Import from GitHub repo, Import from URL, same handlers as today), Create site (primary), then either the account menu (Account, Billing, Sign out, as today) or a Sign in button. Phone: icon-only Create site with `aria-label="Create site"`.
- Route: in `App.tsx`, `<Route element={<SitesLayout />}><Route path="/" element={<HomePageDashboard />} /></Route>`; `/account` stays outside.

- [ ] **Step 1: Write failing tests:** each filter link has the right `href` and the current one has `aria-current="page"`; counts render and the cloud count is hidden when signed out; the meter shows "3 of 5"; the header shows Sign in when signed out and the account menu when signed in; the search field appears only when `showSearch`; the phone Create site button has an accessible name.
- [ ] **Step 2: Run** them. Expected: FAIL.
- [ ] **Step 3: Implement.** Header props that depend on page state (import handlers, dialogs) come from `HomePageDashboard` through an outlet context so the page keeps owning its dialogs.
- [ ] **Step 4: Run** them. Expected: PASS.
- [ ] **Step 5: Commit** `feat(sites): editor-style shell for the sites page`.

## Task 10: The page and its states

**Files:**
- Modify: `src/pages/HomePageDashboard.tsx`
- Test: `src/pages/__tests__/HomePageDashboard.test.tsx` (update), plus the overwrite and restore integration tests (keep passing).

**Interfaces:** the filter is `useSearchParams().get('show')` mapped to `'all' | 'cloud' | 'local'` (anything else is `'all'`); `setFilter` is removed, `onManageCloudSites` sets the param. The page no longer renders `UnifiedHeader`, `SitesTable` or `SitesToolbar`.

States (screen text exactly):
- All sites, signed in: h1 "All sites", one grid, `showOrigin`.
- All sites, signed out: h1 "All sites", a row "Sign in to see your cloud sites." with a Sign in button above the grid.
- Cloud filter: h1 "Sparktype Cloud". Empty: heading "No cloud sites yet", text "Move a site here from its menu, or create a new one.", button "Create cloud site". Signed out: heading "Sign in to see your cloud sites" with a Sign in button.
- On this device: h1 "On this device", text "Your browser can delete these sites. Back up the ones you want to keep.", then a "Back up sites" button (a picker listing local sites when more than one; with one site it exports it directly), then the grid.
- No sites at all: heading "No sites yet", text "Make a site on this device or on Sparktype Cloud. You can move it later.", buttons "Create site" and "Import".
- Search with no matches: heading `No sites match “{query}”`, text "Check the spelling.", button "Clear search".
- Cloud list failed: strip "Couldn’t load your cloud sites. Check your connection and try again." with "Try again".
- Billing: the existing `BillingBanner`, with the plural text `{n, plural, one {{name} is} other {# sites are}} offline because your payment failed.` and button "Fix billing".
- `StorageNoticeBanner` is removed from this page (it stays in `SiteLayout`). `BackupReminderBanner` stays (it only shows when a backup is overdue).

- [ ] **Step 1: Update and add tests for every state above,** including the query-parameter filter, the plural banner (one and two suspended sites) and the Back up sites picker.
- [ ] **Step 2: Run** `src/pages/__tests__`. Expected: FAIL.
- [ ] **Step 3: Implement.** Keep every handler (`handleOpen`, `handleOpenRemote`, `handleVisit`, `handleSettings`, `handleDownloadLocalCopy`, `handleMoveToCloud`, `handleExport`, `handleTakeOnline`, `handleTakeOffline`, import and delete flows) and every dialog unchanged.
- [ ] **Step 4: Run** `src/pages` and `src/features/sites`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(sites): grid page with all states`.

## Task 11: Verify

- [ ] **Step 1:** `npx tsc -p tsconfig.app.json --noEmit` (or the project's tsc script), `npm run lint`, `npm run build`. Expected: clean.
- [ ] **Step 2:** Full suite with `NODE_OPTIONS=--no-experimental-webstorage npx vitest run`. Expected: all pass; rerun any file that times out alone.
- [ ] **Step 3:** Update stale e2e specs under `tests/e2e` that assert the old table, then run the sites page specs.
- [ ] **Step 4:** Playwright check at 1440 and 390 wide against the Axo boards: All sites, Cloud, On this device, signed out, empty, search no results, a card menu, a long name. Capture screenshots into the scratchpad directory and compare.
- [ ] **Step 5:** Open a site, edit it, go back to Sites, and confirm the thumbnail appears; publish a site and confirm it updates. Report anything that does not match the boards.
- [ ] **Step 6:** Update `docs/axo-meta-log.md` only if Axo issues came up; commit.
