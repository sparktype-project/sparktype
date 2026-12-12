# Menus Screen Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A Menus screen where people see and edit the site's header menu (order, dropdown nesting, labels, add, remove) with a confirm before any change that moves a page's address.

**Architecture:** Pure logic in `src/features/menus/` (tree rows, drop resolution, addresses) so the rules are unit tested without a DOM; a thin `MenusPage` with dnd-kit on top. The header menu is read from `manifest.structure` with the builder's own rule. Writes reuse `repositionNode` and `updateContentFileOnly`, plus one new action, `setNavVisibility`. No manifest, builder or theme change.

**Tech Stack:** React 19, TypeScript, Zustand, dnd-kit (`@dnd-kit/core`, `@dnd-kit/sortable`, already installed), shadcn-style UI in `src/core/components/ui`, Vitest + Testing Library.

**Status: built on `feature/menus-screen` (merged into `main`).** Built: Header menu screen, drag to reorder and nest with a confirm, add, rename, remove, route and rail entry. Not built: Footer tab, non-page rows, redirects, browser check (Playwright not runnable here). Rulings: `resolveMenuDrop` has no `flagsPage` (dragged rows are always flagged); a drag drops the page's own children out of the projection; "Add to menu" places the page last among its siblings (the reviewer found the plan had dropped this spec line). Reviewer minors, all since fixed: a no-op drop no longer saves or toasts; a loading state shows before the site loads; a failed menu update shows an error toast; the too-deep message now reads "Pages can nest two levels under a top-level item"; Draft rows are read-only (no drag, no rename, can still be removed — my reading of "read-only").

**Spec:** `docs/superpowers/specs/2026-12-09-menus-screen-design.md`. Axo file "Sparktype" (id `29fd5fe6-4690-458a-ae04-6c0b9992286c`), boards named in the spec.

## Global Constraints

- Run tests under Node 22: `PATH=/Users/mattkevan/.nvm/versions/node/v22.17.0/bin:$PATH npx vitest run ...` (Node 26 breaks localStorage in tests).
- No data-model, builder or theme change. The rows shown must equal what `generateNavLinks` renders for the same site.
- A page is in the header when `StructureNode.navOrder !== undefined`; its value is never used for order. Order is position in `manifest.structure` / `children`.
- `structure[0]` is the homepage: locked, never moved. Do not recurse into the children of a collection page (a node whose file has `frontmatter.collection`).
- Maximum nesting depth stays 2 (the Pages tree's limit).
- Copy: sentence case, buttons are verb plus outcome, no instructions about how the interface works. Dialog warning for address changes: "The old address will stop working until redirects are added."
- Commit message ends with `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`.

## Review Focus

- Header page nested under an unflagged parent: not shown, matching the builder (Task 1 test).
- Dropping a page on its own child, or on a collection page: refused, tree unchanged (Task 2 tests).
- Drag in a filtered view lands in the right slot when unflagged pages sit between flagged siblings (Task 2 test).
- Cancel on the confirm dialog changes nothing (Task 4 test).
- Removing a parent from the header while it has header children (Task 3 and 5 tests).
- Draft pages: shown with a Draft tag, not hidden (Task 1 test).
- Menu with no pages: empty state with "Add to menu" (Task 5 test).

---

### Task 1: Menu rows from the structure

**Files:**
- Create: `src/features/menus/menuTree.ts`
- Test: `src/features/menus/__tests__/menuTree.test.ts`

**Interfaces:**
- Produces:
  - `type MenuRow = { path: string; parentPath: string | null; depth: number; label: string; address: string; isDraft: boolean; isHomepage: boolean; isCollection: boolean }`
  - `getMenuRows(site: Pick<LocalSiteData, 'manifest' | 'contentFiles'>): MenuRow[]` (flat, tree order)
  - `getAddress(slug: string, isHomepage: boolean): string` (`''` slug or homepage gives `/`, otherwise `/${slug}`)
  - `getAddablePages(site): Array<{ path: string; title: string; address: string }>` (pages not in the header whose parent is the root or a header page, excluding collection items and the homepage)

- [ ] **Step 1: Write failing tests.** Fixture with structure `home, about(navOrder, children: team(navOrder), careers(no navOrder)), hidden(no navOrder, children: orphan(navOrder)), news(navOrder, collection page with a child)`; contentFiles carry frontmatter (`news` has `collection`, `team` has `published: false`). Assert: `getMenuRows` paths are `home, about, team, news` in that order (orphan and careers absent, news child absent), depths `0,0,1,0`; `team.isDraft` is true; label uses `menuTitle` over `title`; addresses `/`, `/about`, `/about/team`; `isCollection` true for news. Parity: for the same fixture, `generateNavLinks(site, 'content/index.md', { isExport: true, siteRootPath: '' })` has the same labels in the same nesting as the rows. `getAddablePages` returns `careers` only (not `orphan`, whose parent is unflagged; not `hidden`'s children).
- [ ] **Step 2: Run, expect FAIL** (`npx vitest run src/features/menus`).
- [ ] **Step 3: Implement** the three functions in `menuTree.ts`, walking `manifest.structure` with the builder's rule from `navigationStructure.service.ts`; look up frontmatter in `contentFiles` by `path`.
- [ ] **Step 4: Run, expect PASS. Commit** `feat(menus): header rows read from the structure`.

### Task 2: Resolve a drop

**Files:**
- Create: `src/features/menus/menuDrop.ts`
- Test: `src/features/menus/__tests__/menuDrop.test.ts`

**Interfaces:**
- Consumes: `MenuRow`, `getAddress` (Task 1), `StructureNode`, `findNodeByPath`, `updatePathsRecursively` from `@/core/services/fileTree.service`.
- Produces:
  - `type MenuDrop = { ok: true; parentPath: string | null; index: number; parentChanged: boolean; from: string; to: string; flagsPage: boolean } | { ok: false; reason: 'homepage' | 'collection' | 'own-descendant' | 'too-deep' }`
  - `resolveMenuDrop(args: { structure: StructureNode[]; rows: MenuRow[]; activePath: string; overPath: string; offsetX: number; indentWidth?: number }): MenuDrop` (default `indentWidth` 24). `index` is the position among all real siblings after the active node is removed, the value `repositionNode` expects. `from` and `to` are addresses.
  - `dropRefusalMessage(reason): string` (copy per the "drop refused" board).

- [ ] **Step 1: Write failing tests:** (a) reorder two flagged siblings with an unflagged sibling between them: `index` accounts for the hidden one and `parentChanged` is false; (b) dragging right by one indent under the previous row gives `parentPath` of that row, `parentChanged` true, `from`/`to` equal `/about/team` and `/about/careers/team` for the spec's example; (c) dropping an unflagged-parent target sets `flagsPage` true when the active page is unflagged and the new parent is flagged; (d) the homepage as active gives `reason: 'homepage'`; (e) dropping under a collection page gives `'collection'`; (f) dropping a page under its own child gives `'own-descendant'`; (g) depth beyond 2 gives `'too-deep'`.
- [ ] **Step 2: Run, expect FAIL.**
- [ ] **Step 3: Implement.** Project depth and parent from the flat `rows` as `LeftSidebar.tsx` does (previous/next row bounds, `Math.round(offsetX / indentWidth)`), then convert to a real-tree index using `findNodeByPath`/the parent's `children` array, and compute `to` with `updatePathsRecursively`.
- [ ] **Step 4: Run, expect PASS. Commit** `feat(menus): resolve where a dropped page lands`.

### Task 3: setNavVisibility action

**Files:**
- Modify: `src/core/state/slices/contentSlice.ts` (add to `ContentSlice` and the `Pick` in `navigationActions.ts`), `src/core/state/slices/content/navigationActions.ts`
- Test: `src/core/state/slices/__tests__/navigationActions.test.ts` (create if absent; follow `contentSlice.test.ts` for store setup)

**Interfaces:**
- Produces: `setNavVisibility(siteId: string, path: string, visible: boolean): Promise<void>` on `ContentSlice`. `visible: true` sets `navOrder` to the node's index among its siblings if unset; `false` deletes `navOrder`. Persists via `updateManifest`. Touches nothing else (children keep their flags, paths unchanged).

- [ ] **Step 1: Write failing tests:** flag sets `navOrder` and leaves paths and other nodes unchanged; unflag deletes it; unflagging a parent leaves its children's `navOrder`; an unknown path does nothing and calls `updateManifest` zero times.
- [ ] **Step 2: Run, expect FAIL. Step 3: Implement** with `produce` over `manifest.structure` and `findNodeByPath`. **Step 4: Run, expect PASS. Commit** `feat(menus): setNavVisibility store action`.

### Task 4: Confirm and add dialogs

**Files:**
- Create: `src/features/menus/ConfirmMoveDialog.tsx`, `src/features/menus/AddToMenuDialog.tsx`
- Test: `src/features/menus/__tests__/ConfirmMoveDialog.test.tsx`, `AddToMenuDialog.test.tsx`

**Interfaces:**
- Consumes: `getAddablePages` result type (Task 1).
- Produces:
  - `ConfirmMoveDialog(props: { open: boolean; title: string; description: string; from: string; to: string; confirmLabel: string; onConfirm(): void; onCancel(): void })`. Shows Now and After rows, the redirect warning from Global Constraints, Cancel, and the confirm button. Used for both "Move Team under Careers?" (description "Its address will change.") and "Remove Careers from the header?" only when the caller passes addresses; remove-from-header does not use it (no address change), it uses a plain `AlertDialog` in Task 5.
  - `AddToMenuDialog(props: { open: boolean; pages: Array<{ path: string; title: string; address: string }>; onAdd(path: string): void; onOpenChange(open: boolean): void })`. Searchable list, one button per page named "Add <title>", empty message "Every page is already in the menu", and a note "Pages inside a page that isn't in the header can't be added".

- [ ] **Step 1: Write failing tests:** confirm dialog shows both addresses and the warning, confirm calls `onConfirm`, Cancel calls `onCancel` and not `onConfirm`; add dialog filters by typed text, clicking "Add Careers" calls `onAdd('content/careers.md')`, empty list shows the empty message.
- [ ] **Step 2: Run, expect FAIL. Step 3: Implement** with `AlertDialog`/`Dialog` and `Input` from `src/core/components/ui`. **Step 4: Run, expect PASS. Commit** `feat(menus): confirm-move and add-to-menu dialogs`.

### Task 5: Menus page, route and rail entry

**Files:**
- Create: `src/pages/sites/menus/MenusPage.tsx`, `src/features/menus/MenuRowItem.tsx`
- Modify: `src/App.tsx` (route `menus` inside `/sites/:siteId`, lazy, wrapped in `AuthGuard`), `src/pages/sites/SiteLayout.tsx` (rail order Pages, Menus, Collections, Settings; icon `ListTree` from lucide-react; active when path starts with `/sites/:id/menus`)
- Test: `src/pages/sites/menus/__tests__/MenusPage.test.tsx`

**Interfaces:**
- Consumes: `getMenuRows`, `getAddablePages` (Task 1), `resolveMenuDrop`, `dropRefusalMessage` (Task 2), `setNavVisibility` (Task 3), `ConfirmMoveDialog`, `AddToMenuDialog` (Task 4), store actions `repositionNode`, `updateContentFileOnly`.

- [ ] **Step 1: Write failing tests** (mock the store as `CollectionsListPage.test.tsx` does): rows render in order with label and address, a drafted page shows "Draft", the homepage row has no drag handle; "Remove from header" in a row's menu calls `setNavVisibility(siteId, path, false)` and, for a row with header children, a plain `AlertDialog` first says "<Title> stays published. Its child pages leave the menu too." and only calls after confirm; renaming a label calls `updateContentFileOnly` with `frontmatter.menuTitle` set and clearing the text removes `menuTitle`; "Add to menu" then "Add Careers" calls `setNavVisibility(siteId, careersPath, true)`; empty menu shows "No pages in the header yet" and an "Add to menu" button; a same-parent drop calls `repositionNode` at once, a parent change opens the confirm dialog and only calls `repositionNode` after confirm (Cancel: not called; keep this test on the page's handler by exporting `applyMenuDrop` from `MenusPage.tsx` if simulating dnd-kit events in jsdom is impractical).
- [ ] **Step 2: Run, expect FAIL. Step 3: Implement.** `DndContext` + `SortableContext` over the visible rows, same sensors as `LeftSidebar.tsx`; on drag end call `resolveMenuDrop`; refusal shows `toast.error(dropRefusalMessage(reason))`; `parentChanged` opens `ConfirmMoveDialog` with title `Move ${label} under ${parentLabel}?`; when `flagsPage`, call `setNavVisibility(..., true)` after the move. Row actions use `DropdownMenu`: Rename, Remove from header. Title "Menus", tabs omitted (Header only), primary button "Add to menu".
- [ ] **Step 4: Run, expect PASS. Run `npx tsc -b && npx eslint src` too. Commit** `feat(menus): Menus screen with reorder, nesting, add, rename, remove`.

### Task 6: Verify and record

- [ ] **Step 1:** Full run: `npx tsc -b`, `npx eslint src`, `npx vitest run`, `npm run build`. Expect all green.
- [ ] **Step 2:** Update this plan's header with "Done" notes: what was built, and what was not (Footer tab, non-page rows, redirects, browser check unless done). Update the "Deferred" list in `docs/superpowers/plans/2026-12-09-app-shell-and-editor.md` to remove Menus.
- [ ] **Step 3: Commit** `docs: record stage 4 outcome`. Report to Matt and ask whether to merge to `main`.
