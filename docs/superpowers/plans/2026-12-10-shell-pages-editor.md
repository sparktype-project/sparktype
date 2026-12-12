# Shell, Pages screen and editor (stage 5a) Implementation Plan

**Status: built on `feature/shell-pages-editor`.** The final review found and fixed: the picker stranded the editor on the old address and could let an autosave recreate the old file (it now saves first, moves, then follows the page, unless the person has already left); address clashes on a move are refused in the picker and in Menus drags; Menus and Pages now follow the build when a draft or scheduled page sits between a page and its menu; the drawer opens over the page on small screens; new collection items keep their slug field; the homepage preview's Edit link opens the homepage. Polish done before merge: the homepage row has an eye; the drawer's menu switch says "Hidden with <parent>"; the picker lists a current parent that is not otherwise an option (disabled); the drawer takes and returns focus and closes on Escape; Pages and Menus refresh time-based status every minute; the pre-publish links open Pages. Still deferred: moving a collection page does not update its items' addresses (needs a product decision; 5b); leaving the editor within milliseconds of confirming a move can race the move (5b). Older e2e specs (publish, schedule-backup, seo, site-smoke) were already stale and are not fixed here.

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Wide labelled sidebar, a flat Pages screen, a single-column page editor with a closed Page settings drawer (with a parent page picker), and a Menus screen that lists every page with an eye toggle.

**Architecture:** Pure logic first (`menuTree` model, `planMove`), then the Menus rework, then the drawer pieces, then new layouts and screens. The page editor gets a new `EditorLayout`; `ThreeColumnLayout` and `LeftSidebar` stay for the Collections and Tag group screens. No data-model change: the eye is `setNavVisibility`, moves are `repositionNode`.

**Tech Stack:** React 19, TypeScript, react-router-dom (hash), Zustand, Tailwind, dnd-kit, shadcn-style UI in `src/core/components/ui`, Vitest + Testing Library, Playwright (e2e).

**Spec:** `docs/superpowers/specs/2026-12-10-shell-pages-editor-design.md` and the Axo file "Sparktype" (id `29fd5fe6-4690-458a-ae04-6c0b9992286c`).

## Global Constraints

- No change to `manifest.json` shape, frontmatter keys, publishing, sync or builder/theme output. Routes under `/sites/:siteId` only gain `pages`.
- Copy: British English, sentence case, no full stop on labels, buttons start with a verb or name the object, text states the user's thing and not how the interface works. Targets at least 24 by 24 px; every icon-only control has an `aria-label`; status is never colour alone.
- Run tests under Node 22: `PATH=/Users/mattkevan/.nvm/versions/node/v22.17.0/bin:$PATH`. Verify with `npx vitest run <file>`, then `npx tsc -b` and `npx eslint <changed dirs>` before each commit. macOS: `sed -i ''`.
- Selectors passed to `useAppStore` must return a stable value (never `?? []` inline): this caused the `QuickAddMenu` crash. Use module-level constants.
- Test style: Vitest globals, `MemoryRouter`, selector-aware store mock (`vi.hoisted` + `vi.mock('@/core/state/useAppStore')`), fixtures from `src/test/support/siteFixtures.ts`. Radix in jsdom already has polyfills in `src/setupTests.ts`.
- Real-browser check at the end: Playwright cannot download its pinned browser here. Use a temporary config (not committed) that sets `launchOptions.executablePath` to the installed `chromium_headless_shell-1255` binary, `trace/video/screenshot: 'off'`, and for visual checks `baseURL: http://localhost:5174` (the e2e Vite config stubs CSS).
- End every commit message with the trailer `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`.

## Review Focus

- A hidden parent with visible children: the Menus rows and the built `navLinks` must agree (parity test). Unhiding the parent restores the children's own state.
- Picker refusals: the page itself, its descendants, collection pages, the homepage (no picker), and a move that would exceed depth 2.
- A site whose pages have no `navOrder` at all (older site): Menus shows every row hidden, nothing crashes, the Pages table says "None".
- Moving a page that has children: the confirm dialog's addresses are those of the moved page; children follow the file move.
- Editor deep links and refresh on `/sites/:id/edit/content/<slug>`, and `/edit` with no page, still land somewhere sensible (Pages screen).
- Empty site: first-run state on the Pages screen, no crash in the sidebar or header.

---

### Task 1: Menu model covers every page

**Files:**
- Modify: `src/features/menus/menuTree.ts`
- Modify: `src/features/menus/__tests__/menuTree.test.ts`

**Interfaces:**
- Produces: `MenuRow` gains `visible: boolean` (the page's own flag) and `hiddenByParent: boolean` (some ancestor row has `visible === false` or is itself hidden by its parent). `getMenuRows(site)` returns one row per page in tree order: every `type: 'page'` node at any depth, collection pages included, children of collection pages not walked. `getAddablePages` is deleted. New `getParentOptions(site, activePath): ParentOption[]` with `ParentOption = { path: string | null; label: string; address: string; depth: number }`.
- Consumes: `generateNavLinks`/`buildNavLinks` in `src/core/services/navigationStructure.service.ts` for the parity test.

- [ ] **Step 1: Write failing tests** in `menuTree.test.ts` (replace the header-only expectations): `getMenuRows` lists unflagged pages with `visible: false`; a flagged child under an unflagged parent has `visible: true, hiddenByParent: true`; children of a collection page are not listed; a site with no `navOrder` anywhere returns all rows hidden. Parity: for a fixture with mixed flags, rows where `visible && !hiddenByParent` equal the labels and nesting of `generateNavLinks` output for the same site. `getParentOptions`: first option is `{ path: null, label: 'Top level', address: '/', depth: -1 }`; excludes the active page, its descendants, collection pages and the homepage's own entry is not offered when `activePath` is the homepage (return `[]`); excludes a page whose `depth + 1 + subtreeHeight(active) > 2`; labels are `menuTitle || title`, addresses are `/slug`.
- [ ] **Step 2: Run** `npx vitest run src/features/menus/__tests__/menuTree.test.ts`. Expected: FAIL (missing fields, `getParentOptions` undefined).
- [ ] **Step 3: Implement** the model changes in `menuTree.ts`. `walk(nodes, parentPath, depth, parentHidden)`; `hiddenByParent = parentHidden`; the next `parentHidden` is `parentHidden || !visible`. Export `MAX_MENU_DEPTH = 2` from here and make `menuDrop.ts` import it instead of its private `MAX_DEPTH`.
- [ ] **Step 4: Run** the file. Expected: PASS. Then `npx vitest run src/features/menus` — the Menus page tests will fail until Task 3; note which and continue.
- [ ] **Step 5: Commit** `feat(menus): menu rows cover every page, with hidden state and parent options`.

---

### Task 2: `planMove`

**Files:**
- Create: `src/features/menus/planMove.ts`, `src/features/menus/__tests__/planMove.test.ts`

**Interfaces:**
- Produces: `planMove(args: { structure: StructureNode[]; activePath: string; parentPath: string | null }): { parentPath: string | null; index: number; from: string; to: string; parentChanged: boolean } | null`. `index` is the page's position among the new siblings after it is removed, i.e. last. `from`/`to` are `/slug` addresses (use `getAddress` and `updatePathsRecursively`, as `resolveMenuDrop` does). Returns `null` for the homepage, an unknown page, or an invalid parent (the page itself or one of its descendants).
- Consumes: `findNodeByPath`, `updatePathsRecursively` from `src/core/services/fileTree.service`.

- [ ] **Step 1: Write failing tests:** moving `content/team.md` under `content/about.md` gives `to: '/about/team'`, `from: '/team'`, `parentChanged: true`, `index` equal to the number of `about` children; moving to `null` from a nested page gives the top-level address and `index` = top-level count minus the moved page's own slot when it was top-level; same parent returns `parentChanged: false`; the homepage, an unknown path, the page itself and a descendant as parent return `null`.
- [ ] **Step 2: Run** `npx vitest run src/features/menus/__tests__/planMove.test.ts`. Expected: FAIL (module missing).
- [ ] **Step 3: Implement** `planMove`. Do not touch `resolveMenuDrop`.
- [ ] **Step 4: Run** the file. Expected: PASS.
- [ ] **Step 5: Commit** `feat(menus): planMove computes a page's new parent, position and address`.

---

### Task 3: Menus screen lists every page with an eye toggle

**Files:**
- Modify: `src/pages/sites/menus/MenusPage.tsx`, `src/features/menus/MenuRowItem.tsx`, `src/features/menus/menuDrop.ts` (only the `MAX_MENU_DEPTH` import if not done), tests under `src/pages/sites/menus/__tests__/` and `src/features/menus/__tests__/`
- Delete: `src/features/menus/AddToMenuDialog.tsx` and its test

**Interfaces:**
- Consumes: Task 1 `MenuRow` (`visible`, `hiddenByParent`), `setNavVisibility(siteId, path, visible)`.
- Produces: `MenuRowItem` props `{ row: MenuRow; onRename(path, label): void; onToggleVisible(row: MenuRow): void }` (no `onRemove`).

- [ ] **Step 1: Write failing tests** in `MenusPage.test.tsx`: every page is listed, hidden ones included; each non-homepage row has a button named `Hide <label> from the menu` (when visible) or `Show <label> in the menu` (when hidden), with `aria-pressed`; clicking calls `setNavVisibility(siteId, path, !visible)`; a row with `hiddenByParent` has its toggle disabled and the text `Hidden with <parent label>`; the homepage row has no toggle; there is no "Add to menu" button and no "Remove from header" item; an empty header (all hidden) still lists the rows; a site with no pages shows `No pages yet`. Draft rows stay read-only (no drag handle, no Rename), but the toggle works. Keep the drag, confirm and rename tests (rows now include hidden ones, so fixtures need unflagged pages).
- [ ] **Step 2: Run** `npx vitest run src/pages/sites/menus src/features/menus`. Expected: FAIL.
- [ ] **Step 3: Implement.** `MenuRowItem`: eye icon button (`Eye`/`EyeOff` from lucide), dimmed text (`opacity-60`) when `!visible || hiddenByParent`. `MenusPage`: remove the add dialog, the remove `AlertDialog` and the `Add to menu` buttons; heading stays "Menus", subheading "Header"; toggle handler uses the existing `updateMenu` error path ("Couldn't update the menu"). `SortableContext` items stay all non-homepage, non-draft rows. Delete `AddToMenuDialog.tsx` and its test.
- [ ] **Step 4: Run** `npx vitest run src/pages/sites/menus src/features/menus` and `npx tsc -b`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(menus): list every page with an eye toggle instead of add and remove`.

---

### Task 4: Parent page picker

**Files:**
- Create: `src/features/editor/components/forms/ParentPagePicker.tsx`, `src/features/editor/components/forms/__tests__/ParentPagePicker.test.tsx`

**Interfaces:**
- Consumes: `getParentOptions`, `getMenuRows` (Task 1), `planMove` (Task 2), `ConfirmMoveDialog` (`src/features/menus/ConfirmMoveDialog.tsx`, props `open, title, description, from, to, confirmLabel, onConfirm, onCancel`), store `repositionNode`.
- Produces: `ParentPagePicker({ siteId, filePath }: { siteId: string; filePath: string })`. Renders nothing for the homepage or a page not in the structure (collection items).

- [ ] **Step 1: Write failing tests** (store mocked, `createSiteFixture`-style site with `About`, `Team` under About, `Careers`, a collection page): label `Parent page`, a `combobox`; current value shows the parent's label or `Top level`; options exclude the page itself, its descendants and collection pages; choosing a different parent opens the dialog titled `Move Careers under About?` with the Now and After addresses and does not call `repositionNode`; Cancel leaves the value and calls nothing; confirming calls `repositionNode(siteId, path, parentPath, index)` once with the `planMove` index; choosing `Top level` for a nested page titles it `Move Team to the top level?`; choosing the current parent does nothing; no picker for the homepage.
- [ ] **Step 2: Run** the file. Expected: FAIL (module missing).
- [ ] **Step 3: Implement** with the Radix `Select` already used in the editor. Select the site with a stable selector (`useCallback`) and derive options with `useMemo`.
- [ ] **Step 4: Run** the file, `npx tsc -b`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(editor): parent page picker`.

---

### Task 5: Page settings drawer

**Files:**
- Modify: `src/features/editor/components/FrontmatterSidebar.tsx`, `src/features/editor/components/forms/PageMetaDataForm.tsx` (hide `menuTitle`), tests: `src/features/editor/components/__tests__/FrontmatterSidebar.test.tsx` (create if absent)
- Create: `src/features/editor/components/forms/MenuSettings.tsx`

**Interfaces:**
- Consumes: `ParentPagePicker` (Task 4), `setNavVisibility`, `setAsHomepage`, existing `LayoutSelector`, `SeoSettingsForm`, `MultiTagSelector`.
- Produces: `MenuSettings({ siteId, filePath, label, onLabelChange })`: a `Header menu` switch (checked when the page's node has `navOrder !== undefined`; calls `setNavVisibility`) and a `Menu label` input (writes `menuTitle` through `onFrontmatterChange`, empty clears it). Not rendered for collection items. `PageMetadataForm` gains optional prop `hiddenFields?: string[]`.

- [ ] **Step 1: Write failing tests:** title `Page settings` with no accordion headings `Metadata`/`Advanced`; fields in order: Layout, Address (read-only text `/slug`, not an input), Parent page, Header menu, Menu label, Publish date; `Search and sharing` (collapsible, holds the SEO form); `Use as homepage` switch (disabled when already the homepage); `Delete page` at the bottom with the existing confirm; for a collection item: no Parent page, no Header menu, no Menu label, Tags still shown; the schema form no longer shows a second `Menu title` field.
- [ ] **Step 2: Run** the test file. Expected: FAIL.
- [ ] **Step 3: Implement.** Restructure `FrontmatterSidebar` in place; keep its props. Keep `Display collection` inside the Layout group (unchanged behaviour). Remove the `AdvancedSettingsForm` use (the slug input is gone; the slug is shown as text, and `isNewFileMode` still lets a new page keep its slug input — keep `AdvancedSettingsForm` only when `isNewFileMode`).
- [ ] **Step 4: Run** the file, `src/features/editor`, `npx tsc -b`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(editor): page settings drawer with address, parent page and menu settings`.

---

### Task 6: Editor layout without the page tree

**Files:**
- Create: `src/core/components/layout/EditorLayout.tsx`, test `src/core/components/layout/__tests__/EditorLayout.test.tsx`
- Modify: `src/pages/sites/edit/EditContentPage.tsx`, `src/core/components/header-content/EditorHeaderContent.tsx`, `src/pages/sites/edit/__tests__/EditContentPage.test.tsx`, header tests

**Interfaces:**
- Produces: `EditorLayout({ drawer, headerStatus, children }: { drawer: ReactNode; headerStatus?: ReactNode; children: ReactNode })`. Owns the drawer open state (default closed) and sets the header via `useHeaderContext().setHeaderContent(<EditorHeaderContent …/>)`. The header content gets `onToggleDrawer`, `drawerOpen` props instead of reading `useUIStore().sidebar`.
- Consumes: Task 5's drawer as `drawer`.

- [ ] **Step 1: Write failing tests:** `EditorLayout` renders children, no page-tree region, the drawer closed (`aria-hidden`/not in the accessibility tree) until the `Page settings` button is pressed (`aria-expanded`); header shows a `Pages` link to `/sites/<id>/pages` with an arrow, the page state, `Preview` and `Publish`. `EditContentPage` no longer registers `LeftSidebar`; it still saves, autosaves and keeps the upload-freeze behaviour for the drawer.
- [ ] **Step 2: Run** the new and updated tests. Expected: FAIL.
- [ ] **Step 3: Implement.** In `EditContentPage` replace `ThreeColumnLayout` with `EditorLayout`, drop the `setLeftSidebarContent`/right-sidebar effects (the drawer element is passed directly; keep the frozen-ref logic around it). Centre the writing column (`max-w-[720px]`, generous top padding) per the board. Leave `ThreeColumnLayout` for the Collections and Tag group screens.
- [ ] **Step 4: Run** `npx vitest run src/core/components src/pages/sites/edit src/features/editor`, `npx tsc -b`, eslint. Expected: PASS.
- [ ] **Step 5: Commit** `feat(editor): single-column editor with a closed settings drawer`.

---

### Task 7: Pages screen

**Files:**
- Create: `src/pages/sites/pages/PagesListPage.tsx`, `src/features/pages/pageList.ts`, tests `src/features/pages/__tests__/pageList.test.ts`, `src/pages/sites/pages/__tests__/PagesListPage.test.tsx`
- Modify: `src/App.tsx` (lazy route `pages` inside the site route, in `AuthGuard`)

**Interfaces:**
- Produces: `getPageListRows(site, now: number): PageListRow[]` with `PageListRow = { path; slug; title; address; isHomepage; status: ItemStatus; scheduledLabel: string | null; inMenu: boolean }`. Rows: every non-collection-item page in tree order (same walk as `getMenuRows`, all depths). `inMenu = visible && !hiddenByParent`. `filterPageRows(rows, filter: ItemStatusFilter, query: string): PageListRow[]` — query is a case-insensitive substring of title or address.
- Consumes: `getItemStatus` (`src/features/collections/collectionData.ts`), `getScheduledLabel` (`src/core/services/scheduleFormat`), `getMenuRows`, `NewPageDialog`.

- [ ] **Step 1: Write failing tests:** `pageList`: statuses (draft, scheduled with label, published), `inMenu` true/false including hidden-by-parent, homepage flag, filter by status and by query. Page: heading `Pages`, a `New page` button, chips `All/Drafts/Scheduled/Published`, columns Title, Address, Menus (`Header` or `None`), Status; a row links to `/sites/<id>/edit/content/<slug>` (homepage links to `/sites/<id>/edit/content/<slug>` as well); search narrows rows; an empty filter shows `No pages match` with `Show all pages`; a site with no pages shows the first-run state (title `Create your first page`, `Create a page`, opens `NewPageDialog`).
- [ ] **Step 2: Run** both files. Expected: FAIL.
- [ ] **Step 3: Implement** and add the route. Table is a real `<table>` with `<th scope="col">`. Chips are buttons with `aria-pressed`, the same pattern as `CollectionItemList`.
- [ ] **Step 4: Run** the files, `npx tsc -b`, eslint. Expected: PASS.
- [ ] **Step 5: Commit** `feat(pages): flat Pages screen with filters and search`.

---

### Task 8: Wide sidebar and routing

**Files:**
- Create: `src/features/shell/SiteSidebar.tsx`, `src/features/shell/__tests__/SiteSidebar.test.tsx`
- Modify: `src/pages/sites/SiteLayout.tsx` and its test, `src/pages/sites/edit/EditContentPage.tsx` (empty-route redirect), `src/pages/sites/__tests__/SiteLayout.test.tsx`

**Interfaces:**
- Produces: `SiteSidebar({ siteId, pathname }: { siteId: string; pathname: string })`. Desktop: wide (about 220 px) labelled `nav` named `Site`, entries `Pages` (`/sites/<id>/pages`, also active on `/edit`), `Menus`, `Collections`, and `Settings` pinned to the bottom; `aria-current="page"` on the active entry. Mobile keeps the bottom bar with the same entries. Returns the bar only; `SiteLayout` hides the sidebar when `pathname` starts with `/sites/<id>/edit/content`.

- [ ] **Step 1: Write failing tests:** entries and hrefs; active entry per pathname (`/pages`, `/edit/content/about` → Pages active, `/menus`, `/collections/x`, `/settings/theme`); Settings is last; `SiteLayout` omits the sidebar on `/edit/content/...` and shows it on `/menus`. `/sites/:id/edit` (no content) navigates to `/sites/:id/pages`.
- [ ] **Step 2: Run** the tests. Expected: FAIL.
- [ ] **Step 3: Implement.** Replace the rail `<aside>` in `SiteLayout` with `<SiteSidebar>`; `main` margin follows the sidebar width (none on editor routes). For `/edit` with no page and a site that has pages, `Navigate replace` to `pages` (`EditContentPage` or the route element; do not break the first-run path: a site with no pages also goes to Pages, which shows first-run).
- [ ] **Step 4: Run** `npx vitest run src/features/shell src/pages`, `npx tsc -b`, eslint. Expected: PASS.
- [ ] **Step 5: Commit** `feat(shell): wide labelled sidebar and Pages routing`.

---

### Task 9: End to end, docs and final review

**Files:**
- Modify: `tests/e2e/support.ts` (first-page helper expects the new flow), `tests/e2e/*.spec.ts` that rely on the old editor tree or `Create your first page` at `/edit`, `tests/e2e/menus.spec.ts`; add `tests/e2e/pages-editor.spec.ts`
- Modify: `docs/superpowers/plans/2026-12-09-app-shell-and-editor.md` (Deferred notes), this plan's header status

- [ ] **Step 1:** Update the e2e helpers and specs to the new flow; add `pages-editor.spec.ts`: create a site, create a page from the Pages screen, open it (single column, drawer closed), open Page settings, see Address, move it under another page through the picker (confirm), hide it with the eye on Menus, reload on a deep link; no console errors on Pages, Menus, Collections, Settings and the editor.
- [ ] **Step 2:** Run the full unit suite, `npx tsc -b`, `npx eslint src tests`, `npm run build`. Run the e2e specs with the temporary Chromium config. Take screenshots at 1440 x 900 of Pages, Menus, the editor (closed and open) against the dev server, and compare with the Axo boards listed in the spec.
- [ ] **Step 3:** Update the plans' Deferred notes (sidebar and Pages screen now built; Tags, Footer, redirects, editable Address, "Edited" column and the floating header remain).
- [ ] **Step 4:** Run the final whole-branch review with a fresh reviewer on the most capable model, using the Review Focus above. Fix Critical and Important findings test-first; record minors in this plan's header.
- [ ] **Step 5: Commit** `docs(shell): record stage 5a status and deferred work`.
