# App shell and editor (stages 1 and 2) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the site header and icon rail with the new app header (back to Sites, site status, search, quick add, preview, view site, account), and simplify the editor header, title, placeholder and word count. No data-model change.

**Architecture:** Modify the existing shell in place. `SiteLayout` keeps its routes and `HeaderContext`; its default header content becomes a new `AppHeaderContent` built from small components in a new `src/features/shell/` folder. The editor keeps `ThreeColumnLayout`, `EditorHeaderContent` and `FrontmatterSidebar`; stage 2 restyles and relabels them. Pure logic (status, search index, preview path, word count) is extracted into functions with unit tests first.

**Tech Stack:** React 19, TypeScript, react-router-dom, Zustand, Tailwind, shadcn-style UI in `src/core/components/ui`, `cmdk` via `src/components/ui/command.tsx`, Vitest + Testing Library.

**Spec:** Axo file "Sparktype" (id `29fd5fe6-4690-458a-ae04-6c0b9992286c`), row 1 (editor), row 7 (app header, quick add, account menu, items list) and the "Pages - first run" board for the header status. The design decisions that apply are restated under "Design decisions".

## Global Constraints

- No change to `manifest.json`, frontmatter, routes under `/sites/:siteId`, publishing, or sync behaviour.
- Web only: the Tauri desktop build has been removed (branch `remove-tauri-desktop`), so there are no drag regions, traffic-light insets or platform checks to preserve.
- Interface text: British English, sentence case, no full stop on labels, no "click"/"tap", buttons start with a verb or name the object ("Preview", "View site", "Publish", "Sign in"). Text states the user's thing, not how the interface works.
- Targets at least 24 by 24 CSS px; every icon-only control has an `aria-label`; status is never colour alone.
- Existing test style: Vitest globals, `MemoryRouter`, selector-aware store mock (see `src/features/editor/components/__tests__/LeftSidebar.test.tsx`), fixtures from `src/test/support/siteFixtures.ts` (`createSiteFixture`).
- Verify with `npx vitest run <file>`, then `npx tsc -b` and `npm run lint` before each commit that changes types or imports.
- End every commit message with the trailer `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`.

## Design decisions

- Header content, left to right: **Sites** (link to `/`), site name, status text ("Live" or "Not published"); centre **Search** ("Search", `Ctrl K`/`Cmd K`); right **New** (outlined menu), **Preview**, **View site**, account button.
- **Preview** opens the in-app preview route (`/sites/:id/view/...`) for the open page, or the homepage. **View site** opens `manifest.baseUrl` in a new tab and is disabled until the site has a successful publish and a `baseUrl`.
- **New** menu: Page; a group "Collection item" listing each collection by name; a separator; Collection.
- **Account**: signed in shows the email, "Sparktype Cloud" (link to the site's Sync settings); signed out shows "Sign in" (opens `SignInDialog`). Session state is read lazily from `getServiceClient().me()` when the menu opens.
- Editor header: status text left ("Draft" or "Published", then save state), **Preview**, **Publish** (filled), a "Page settings" toggle. Title is the large input with no label. Placeholder "Start writing". Word count bottom right.

## Review Focus

- Narrow window (about 1024 px): header items must not overflow; text labels collapse to icons below `md`.
- Site with no pages, no collections and no tag groups: search shows an empty message, quick add shows only Page and Collection, nothing throws.
- Site never published or without `baseUrl`: View site is disabled (`aria-disabled`, no `href`), status reads "Not published".
- Signed out, offline or `me()` rejecting when the account menu opens: shows "Sign in", no toast, no unhandled rejection; no request is made before the menu opens.
- Editor edge inputs: empty document, document of only images/links/code, very long unbroken title; word count is `0 words`, never `NaN`; `1 word` is singular.

---

## Stage 1: shell

### Task 1: Site status and preview path (pure logic)

**Files:**
- Create: `src/features/shell/useSiteStatus.ts`, `src/features/shell/previewPath.ts`
- Test: `src/features/shell/__tests__/useSiteStatus.test.tsx`, `src/features/shell/__tests__/previewPath.test.ts`

**Interfaces:**
- Produces: `useSiteStatus(siteId: string): { kind: 'loading' | 'not-published' | 'published'; label: string; liveUrl: string | null }` (label `''`, `'Not published'`, `'Live'`).
- Produces: `getPreviewPath(siteId: string, pathname: string, homepageSlug: string | null): string`.

- [ ] **Step 1: Write failing tests.** `previewPath.test.ts`: `/sites/a/edit/content/about` with homepage `home` returns `/sites/a/view/about`; same path with homepage slug `about` returns `/sites/a/view`; `/sites/a/settings` returns `/sites/a/view`. `useSiteStatus.test.tsx` (mock `readPublishHistory` and the store, as `ScheduleReadyIndicator` tests do): history with no success gives `not-published` and `liveUrl: null`; a successful publish and `baseUrl: 'https://x.test'` gives `published`, `'Live'`, `liveUrl: 'https://x.test'`; successful publish without `baseUrl` gives `liveUrl: null`; before the history promise resolves, `kind: 'loading'`.
- [ ] **Step 2: Run them, expect FAIL** (`npx vitest run src/features/shell`).
- [ ] **Step 3: Implement** both. `getPreviewPath` is the `useMemo` body from `src/core/components/header-content/EditorHeaderContent.tsx` extracted unchanged. `useSiteStatus` uses `readPublishHistory` and `lastSuccessfulPublishAt` (imports as in `ScheduleReadyIndicator.tsx`) and cancels on unmount.
- [ ] **Step 4: Replace the inline `viewLink` memo in `EditorHeaderContent.tsx`** with `getPreviewPath(siteId, location.pathname, homepageSlug)`, where `homepageSlug` is derived from the homepage content file as before.
- [ ] **Step 5: Run `npx vitest run src/features/shell src/features/editor` and `npx tsc -b`, expect PASS. Commit** `refactor(shell): extract preview path and site status`.

### Task 2: Search index (pure logic)

**Files:**
- Create: `src/features/shell/search/searchIndex.ts`
- Test: `src/features/shell/search/__tests__/searchIndex.test.ts`

**Interfaces:**
- Produces: `type SearchEntry = { id: string; kind: 'page' | 'item' | 'collection' | 'tag-group'; title: string; subtitle: string; to: string }`.
- Produces: `buildSearchIndex(site: LocalSiteData): SearchEntry[]` and `filterSearchEntries(entries: SearchEntry[], query: string, limit?: number): SearchEntry[]` (default limit 20).

- [ ] **Step 1: Write failing tests** using `createSiteFixture`: pages map to `to: /sites/<id>/edit/content/<slug>` (slug = path minus `content/` and `.md`); files under a collection's `contentPath` have `kind: 'item'`; collections map to `/sites/<id>/collections/<collection.id>`; tag groups to `/sites/<id>/taggroups/<tagGroup.id>`; `subtitle` is the address (`/<slug>`). `filterSearchEntries`: case-insensitive substring on `title`; empty query returns `[]`; prefix matches sort before inner matches; result length never exceeds `limit`. Empty site returns `[]` without throwing.
- [ ] **Step 2: Run, expect FAIL. Step 3: Implement** both functions.
- [ ] **Step 4: Run, expect PASS. Commit** `feat(shell): site search index`.

### Task 3: Search dialog

**Files:**
- Create: `src/features/shell/search/SiteSearch.tsx`
- Test: `src/features/shell/search/__tests__/SiteSearch.test.tsx`

**Interfaces:**
- Consumes: `buildSearchIndex`, `filterSearchEntries` (Task 2).
- Produces: `SiteSearch({ siteId }: { siteId: string }): JSX.Element` — a button reading "Search" with a `Ctrl K` hint (`Cmd K` on macOS) that opens a `CommandDialog` from `src/components/ui/command.tsx`; `Ctrl/Cmd+K` toggles it from anywhere.

- [ ] **Step 1: Write failing tests** (`MemoryRouter` plus a location probe): the button is labelled "Search"; `Ctrl+K` opens the dialog; typing "abo" lists matching pages grouped by kind with the group headings "Pages", "Items", "Collections", "Tags"; choosing a result navigates to its `to` and closes; a query with no match shows `No results for "zzz"`; with an empty index the input still opens and shows nothing.
- [ ] **Step 2: Run, expect FAIL. Step 3: Implement** (`useAppStore` selector for the site; memoise `buildSearchIndex`; set `shouldFilter={false}` on `Command` since filtering is done by `filterSearchEntries`).
- [ ] **Step 4: Run, expect PASS. Commit** `feat(shell): search dialog`.

### Task 4: Quick add menu

**Files:**
- Create: `src/features/shell/QuickAddMenu.tsx`
- Modify: `src/features/editor/components/NewPageDialog.tsx` (add optional `open?: boolean`, `onOpenChange?: (open: boolean) => void`; when supplied the dialog is controlled and `children` may be omitted)
- Test: `src/features/shell/__tests__/QuickAddMenu.test.tsx`

**Interfaces:**
- Produces: `QuickAddMenu({ siteId }: { siteId: string })` — an outlined "New" menu button.
- Consumes: `CreateCollectionDialog` (already controlled with `open`/`onOpenChange`), `NEW_FILE_SLUG_MARKER` from `@/config/editorConfig`.

- [ ] **Step 1: Write failing tests:** the trigger is named "New"; the menu lists "Page" and "Collection"; with two collections the group "Collection item" lists both names, each linking to `/sites/<id>/edit/content/<contentPath minus content/ and trailing slash>/_new` (the route `CollectionsManager` already builds); with no collections the group is absent; choosing "Page" opens the new-page dialog (find by its dialog title).
- [ ] **Step 2: Run, expect FAIL. Step 3: Implement** with `DropdownMenu` from `src/core/components/ui/dropdown-menu.tsx`.
- [ ] **Step 4: Run `npx vitest run src/features/shell src/features/editor/components`, expect PASS. Commit** `feat(shell): quick add menu`.

### Task 5: Account menu

**Files:**
- Create: `src/features/shell/AccountMenu.tsx`
- Test: `src/features/shell/__tests__/AccountMenu.test.tsx`

**Interfaces:**
- Consumes: `getServiceClient` from `@/features/sync/engineInstance`, `SignInDialog` from `@/features/sync/SignInDialog`.
- Produces: `AccountMenu({ siteId }: { siteId: string })` — avatar-style button with `aria-label="Account"`; opens a popover.

- [ ] **Step 1: Write failing tests** (mock `getServiceClient`, as `ServicesSyncIndicator.test.tsx` does): `me` is not called before the menu opens; when `me()` resolves `{ email: 'a@b.test' }` the menu shows the email and a "Sparktype Cloud" link to `/sites/<id>/settings/sync`; when `me()` rejects the menu shows "Sign in" and no error text; "Sign in" opens `SignInDialog` (mock it to a marker). Review Focus: rejection must not throw an unhandled promise.
- [ ] **Step 2: Run, expect FAIL. Step 3: Implement** with `Popover`; catch the `me()` rejection and treat it as signed out.
- [ ] **Step 4: Run, expect PASS. Commit** `feat(shell): account menu`.

### Task 6: App header content and shell wiring

**Files:**
- Create: `src/features/shell/AppHeaderContent.tsx`
- Modify: `src/pages/sites/SiteLayout.tsx` (use `AppHeaderContent` instead of `DefaultHeaderContent`; rail: remove the dashboard logo link and the "View site" item, rename "Edit content" to "Pages"), `src/core/components/UnifiedHeader.tsx` (drop `border-b`)
- Delete: `src/core/components/header-content/DefaultHeaderContent.tsx` (its only importer is `SiteLayout`)
- Test: `src/features/shell/__tests__/AppHeaderContent.test.tsx`, `src/pages/sites/__tests__/SiteLayout.test.tsx`

**Interfaces:**
- Consumes: `useSiteStatus`, `getPreviewPath` (Task 1), `SiteSearch`, `QuickAddMenu`, `AccountMenu`.
- Produces: `AppHeaderContent(): JSX.Element` (reads `siteId` from `useParams`).

- [ ] **Step 1: Write failing tests.** `AppHeaderContent`: a link "Sites" to `/`; the site title; status text "Not published" when never published; "Preview" links to `getPreviewPath` output; "View site" has `aria-disabled="true"` and no `href` when `liveUrl` is null, and `href` equal to `liveUrl` with `target="_blank"` and `rel="noreferrer"` when set; renders without a site (shows nothing, no throw). Mock the three child components to markers. `SiteLayout`: the rail has "Pages" and "Settings" and no "View site"; the header is `AppHeaderContent` when no page has set header content.
- [ ] **Step 2: Run, expect FAIL. Step 3: Implement.** Below `md`, hide the text of Preview, View site and New (icon plus `aria-label` remain) and shrink Search to its icon button. 
- [ ] **Step 4: Run `npx vitest run src/features/shell src/pages`, `npx tsc -b`, `npm run lint`, expect PASS.**
- [ ] **Step 5: Run the app (`npm run dev`)** and check the dashboard header (no bottom border), a site page, and the editor route; the editor still shows its own header (Task 7 changes it).
- [ ] **Step 6: Commit** `feat(shell): new app header`.

---

## Stage 2: editor

### Task 7: Editor header

**Files:**
- Create: `src/features/editor/components/EditorStatus.tsx`
- Modify: `src/core/components/header-content/EditorHeaderContent.tsx`, `src/core/components/layout/ThreeColumnLayout.tsx` (new optional prop `headerStatus?: ReactNode`, passed to `EditorHeaderContent` as `status`), `src/pages/sites/edit/EditContentPage.tsx` (pass `headerStatus`, stop passing `SaveButton` into `headerActions`)
- Test: `src/features/editor/components/__tests__/EditorStatus.test.tsx`; extend `src/pages/sites/edit/__tests__/EditContentPage.test.tsx`

**Interfaces:**
- Produces: `EditorStatus({ isDraft }: { isDraft: boolean })` — reads `useEditor()`; renders `Draft` or `Published` in strong text, then the save state in muted text: `Saved`, `Saving`, `Save` (a button calling `triggerSave`) for unsaved changes, `Retry` (a button) on error.
- `EditorHeaderContent` gains `status?: ReactNode`, rendered where the site title was; "Preview" and "Publish" show text labels at `md` and above; the right toggle has `aria-label` and tooltip `Page settings`; the left toggle's `aria-label` and tooltip become `Pages`.

- [ ] **Step 1: Write failing tests.** `EditorStatus` (wrap in the editor context provider used by the existing tests): `isDraft` true shows "Draft"; false shows "Published"; save state `saved` shows "Saved" with no button; unsaved changes shows a button "Save" that calls `triggerSave`; `error` shows a button "Retry". `EditContentPage` test: the header status shows "Draft" for a page with `published: false`.
- [ ] **Step 2: Run, expect FAIL. Step 3: Implement.** `isDraft` is `frontmatter.published === false` (same rule as `FileTreeNode.tsx`).
- [ ] **Step 4: Run `npx vitest run src/features/editor src/pages/sites/edit src/core`, expect PASS. Commit** `feat(editor): header status and labels`.

### Task 8: Title, placeholder, word count

**Files:**
- Create: `src/features/editor/utils/wordCount.ts`, `src/features/editor/components/WordCount.tsx`
- Modify: `src/features/editor/components/PrimaryContentFields.tsx`, `src/pages/sites/edit/EditContentPage.tsx`
- Test: `src/features/editor/utils/__tests__/wordCount.test.ts`, `src/features/editor/components/__tests__/PrimaryContentFields.test.tsx`, extend `EditContentPage.test.tsx`

**Interfaces:**
- Produces: `countWords(markdown: string): number`; `WordCount({ count }: { count: number })` renders `0 words`, `1 word`, `31 words`.

- [ ] **Step 1: Write failing tests.** `countWords`: `''` is 0; `'# Title\n\nHello world'` is 3; markdown with only `![alt](x.png)` and a code fence is 0; `'  '` is 0; a link `[two words](https://x.test)` counts 2 (link text only). `PrimaryContentFields`: no visible "Title" label text, the input is still found by `getByLabelText('Title')` (use `aria-label`), no bottom border class. `EditContentPage`: the editor placeholder is `Start writing`; the count shows `0 words` for a new page.
- [ ] **Step 2: Run, expect FAIL. Step 3: Implement.** In `EditContentPage`, hold `wordCount` in state, set it from `editorRef.current?.getMarkdown()` in the existing `onContentChange` handler and after editor initialisation; render `WordCount` at the bottom right of the content area (`sticky bottom-2 ml-auto` text-xs muted). Change `placeholder` to `"Start writing"`.
- [ ] **Step 4: Run `npx vitest run src/features/editor src/pages/sites/edit`, expect PASS. Commit** `feat(editor): clean title, placeholder and word count`.

### Task 9: Clean up and verify

**Files:**
- Delete: `src/features/editor/components/EditorHeader.tsx` (unused; confirm with `grep -rn "EditorHeader\b" src`), and `SaveButton.tsx` only if nothing imports it afterwards (`grep -rn SaveButton src`).

- [ ] **Step 1: Delete the unused files** found by the greps and fix imports.
- [ ] **Step 2: Run `npx tsc -b`, `npm run lint`, `npx vitest run`, expect all PASS.**
- [ ] **Step 3: Manual check in `npm run dev`:** `Ctrl/Cmd+K` opens search from the editor; New menu creates a page and a collection item; a new site shows "Not published" and a disabled "View site"; editing a title shows "Draft"/"Saved" updating; word count updates while typing.
- [ ] **Step 4: Commit** `chore(editor): remove unused editor header`.

---

## Not in these stages (design is ahead of the code)

- **Feature image row on the canvas.** Correction: pages and posts already have `featured_image` and `banner_image` in `BASE_SCHEMA` (`src/config/editorConfig.ts`, edited through `ImageUploadWidget` in the schema-driven right sidebar), and the themes render them. What is not built is a row on the writing canvas that edits one of them. Decision: the row edits `banner_image` (the wide image at the top of the page); `featured_image` stays in the right sidebar. Not built yet.
- **Singular item names in the New menu.** Collections have only `name` ("News"), so the menu lists names under "Collection item", not "News item". The design boards should change to match.
- **Floating 56 px header, wide labelled sidebar, Menus/Collections/Tags sections.** Stage 1 keeps the 45 px in-flow header and the icon rail. The rail now has Pages, Menus, Collections, Settings (stages 3 and 4); the wide labelled sidebar and a Tags screen are still deferred.
- **"Changes not downloaded" status** for download-only publishing needs a changed-since-publish check; stage 1 shows only "Live" and "Not published".
- **Pages screen, drawer fields (Address, menu positions), Sites list restyle, redirects.** Stages 3 to 5.
