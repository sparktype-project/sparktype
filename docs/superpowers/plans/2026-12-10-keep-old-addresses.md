# Keep the old address working (stage 5b) Implementation Plan

**Status: built on `feature/keep-old-addresses` (not merged).** The final review found and fixed: moving a collection page from the editor opened a page that does not exist (the editor now follows the moved file, not the address); the Address field kept the previous page's value when switching pages (now keyed by page); using a page as the homepage from the drawer let the next autosave erase the redirect it had just recorded (the drawer now refreshes the open page's copy); dragging a collection page to a new parent at the same index did nothing; the rename clash check compared file names, not addresses, and ignored collection folders. Deferred minors: pressing Enter then Confirm can start a second rename while the first is running; a failure while recording redirects after a move says "Reverting changes" though nothing reverts; swapping the homepage back and forth leaves a harmless self-entry in `redirect_from`; an old-style (object) `collection` frontmatter reports the wrong address after a nested move; `slugify` keeps leading and trailing hyphens and turns non-Latin text into an empty address; a failed rename can show two error toasts; a failed save shows a generic move error.

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Moves, renames and homepage swaps record the old address in `redirect_from` (on by default), the Address in the drawer is editable in its last segment, and every address shown is the real one.

**Architecture:** Pure helpers first (real addresses, redirect recording), then store changes (`repositionNode` and `setAsHomepage` record redirects; rename reuses `changePageSlugWithContent`), then one shared move sequence used by the picker, the Address editor and Menus. No manifest, builder or theme change.

**Tech Stack:** React 19, TypeScript, Zustand, Vitest + Testing Library, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-10-keep-old-addresses-design.md`.

## Global Constraints

- No change to `manifest.json` shape, builder or themes. Redirects are the existing `redirect_from` frontmatter (`src/core/services/seo/redirects.ts`).
- Copy: British English, sentence case, no full stop on labels, buttons are a verb plus the object, no instructions about how the interface works. Targets at least 24 px; icon-only controls have an `aria-label`.
- Run tests under Node 22: `PATH=/Users/mattkevan/.nvm/versions/node/v22.17.0/bin:$PATH`. Verify with `npx vitest run <file>`, then `npx tsc -b` and `npx eslint <dirs>` before each commit. macOS: `sed -i ''`. Leave the uncommitted `package.json` change (`vite --host`) alone: stage files by name.
- Selectors given to `useAppStore` return stable values (no inline `?? []`).
- Real-browser runs need a temporary Playwright config (not committed): `launchOptions.executablePath` set to the installed `chromium_headless_shell-1255` binary, `trace/video/screenshot: 'off'`.
- End every commit message with the trailer `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`.

## Review Focus

- Moving a page that has children, some of which already have `redirect_from`: old entries are kept, new ones added, none duplicated.
- Moving a page back to an address it redirected from: that entry is removed, not left as a self-redirect.
- Two actions in a row (move then rename) accumulate both old addresses.
- Collection pages and items: no dialog, no redirects, addresses are the collection's.
- Rename clash with an existing page, with a child's address, and with a `redirect_from` of another page.
- Unsaved edits in the open page when moving or renaming; leaving the editor mid-move; refreshing right after.
- Homepage swap: new homepage gets its old address; the old one gets nothing; no crash when the old homepage was unflagged.
- A page with no frontmatter file (structure node without content) does not crash recording.

---

### Task 1: Real addresses everywhere

**Files:**
- Create: `src/features/menus/pageAddress.ts`, `src/features/menus/__tests__/pageAddress.test.ts`
- Modify: `src/features/menus/menuTree.ts`, `src/features/menus/planMove.ts`, `src/features/menus/menuDrop.ts` and their tests

**Interfaces:**
- Produces: `getPageAddress(node: StructureNode, site: Pick<LocalSiteData, 'manifest' | 'contentFiles'>): string` returning `'/'` for the homepage, otherwise `'/' + generateExportUrl(node, site.manifest, undefined, site)`. Plain `getAddress(slug, isHomepage)` is kept only where no site is at hand.
- Consumes: `generateExportUrl` (`src/core/services/urlUtils.service.ts`).

- [ ] **Step 1: Write failing tests:** `getPageAddress` for a normal page (`/about/team`), the homepage (`/`), a collection page whose slug differs from its collection id (`/<collection id>`), and a nested collection page. `getMenuRows` rows for a collection page carry that address. `planMove` for a collection page returns equal `from` and `to`, and `parentChanged` stays true. `resolveMenuDrop` for a collection page returns equal `from` and `to`.
- [ ] **Step 2: Run** the files. Expected: FAIL.
- [ ] **Step 3: Implement** `getPageAddress` and use it in `getMenuRows` (rows' `address`), `planMove` (`from`, `to` computed on the node and the moved node with the same site) and `resolveMenuDrop`. `planMove` and `resolveMenuDrop` gain an optional `site` argument (`Pick<LocalSiteData,'manifest'|'contentFiles'>`); callers pass it.
- [ ] **Step 4: Run** `npx vitest run src/features/menus src/features/pages src/pages/sites`, `npx tsc -b`. Expected: PASS.
- [ ] **Step 5: Commit** `fix(menus): show a page's real address, including collection pages`.

---

### Task 2: Recording old addresses

**Files:**
- Create: `src/features/menus/redirectRecords.ts`, `src/features/menus/__tests__/redirectRecords.test.ts`

**Interfaces:**
- Produces: `recordOldAddresses(args: { moves: Array<{ path: string; oldAddress: string; newAddress: string }>; frontmatterByPath: Record<string, Record<string, unknown>> }): Array<{ path: string; redirect_from: string[] | undefined }>`. `path` is the page's path after the move. Only entries that change are returned. `redirect_from` is the new list (`undefined` when it becomes empty so the key can be removed).
- Consumes: `getRedirectFromValues`, `normalizeRedirectPath` (`src/core/services/seo/redirects.ts`).

- [ ] **Step 1: Write failing tests:** adds the old address; keeps existing entries; does not add a duplicate (compare normalised); does not add the old address when it equals the new one (collection pages); removes an existing entry equal to the new address (moved back); never records `/` (the homepage cannot redirect); a single-string `redirect_from` is read and returned as an array; a page with no frontmatter entry is skipped without throwing; moving twice accumulates.
- [ ] **Step 2: Run** the file. Expected: FAIL (module missing).
- [ ] **Step 3: Implement** `recordOldAddresses`.
- [ ] **Step 4: Run** the file, `npx tsc -b`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(menus): work out redirect entries for moved pages`.

---

### Task 3: Store: moves, renames and homepage swaps record redirects

**Files:**
- Modify: `src/core/state/slices/content/navigationActions.ts`, `src/core/state/slices/contentSlice.ts` (types), `src/core/state/slices/__tests__/` (extend or add `redirectRecording.test.ts`), the characterisation test if the action list changes

**Interfaces:**
- `repositionNode(siteId, activeNodePath, newParentPath, newIndex, options?: { keepOldAddress?: boolean })`. When `keepOldAddress` is true, after the files and manifest are saved, the moved page and each descendant get `redirect_from` from `recordOldAddresses` (old addresses taken from before the move, new from after, via `getPageAddress`), written through the same path as `updateContentFileOnly`. Default is false at this level; callers pass true by default.
- `changePageSlugWithContent` keeps its signature. A new `renamePageKeepingAddress(siteId, path, newSlug, keepOldAddress): Promise<{ success: boolean; error?: string; newPath?: string }>` in `slugActions.ts` wraps it for a page that is already saved: it reads the current file, renames, then records redirects for the page and its descendants.
- `setAsHomepage(siteId, filePath)` additionally records the new homepage's old address (unless it was already `/`).

- [ ] **Step 1: Write failing tests** with the real store and `createSiteFixture`: moving a page with `keepOldAddress: true` adds its old address to its file's frontmatter and to a child's; false adds nothing; moving back removes the entry; a collection page move records nothing; rename records the old address and fails with `error` on a clash without changing anything; `setAsHomepage` records the old address on the new homepage and nothing on the old one. Reuse the characterisation test's mocking of `localSiteFs`.
- [ ] **Step 2: Run** the tests. Expected: FAIL.
- [ ] **Step 3: Implement.** Compute old addresses before mutating state; after the file moves, apply `recordOldAddresses` and save each changed file with `localSiteFs.saveContentFile` plus the state write that `updateContentFileOnly` does (reuse it). Add `'renamePageKeepingAddress'` to the characterisation action list.
- [ ] **Step 4: Run** `npx vitest run src/core/state`, `npx tsc -b`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(content): moves, renames and homepage swaps keep the old address working`.

---

### Task 4: Confirm dialog and one move sequence

**Files:**
- Modify: `src/features/menus/ConfirmMoveDialog.tsx`, `src/features/menus/applyMenuDrop.ts`, `src/pages/sites/menus/MenusPage.tsx`, `src/features/editor/components/forms/ParentPagePicker.tsx` and their tests
- Create: `src/features/menus/commitMove.ts`, `src/features/menus/__tests__/commitMove.test.ts`

**Interfaces:**
- `ConfirmMoveDialog` props gain `affectedCount?: number` and `onConfirm(options: { keepOldAddress: boolean }): void`. It renders the checkbox `Keep the old address working` (checked) and, when `affectedCount > 0`, `N pages under it change too.` (singular for 1).
- `commitMove(args: { saveFirst?: () => Promise<void>; move: () => Promise<void>; isStillHere: () => boolean; follow?: () => void }): Promise<void>`: awaits `saveFirst`, then `move`, then calls `follow` only if `isStillHere()`.
- `applyMenuDrop` and the picker open the dialog only when the address changes (`from !== to`); an equal address applies at once. `PendingMove` gains `affectedCount`.

- [ ] **Step 1: Write failing tests:** dialog checkbox default checked, unchecking reports `keepOldAddress: false`, count line singular and plural; `commitMove` order (save, move, follow), no follow when `isStillHere()` is false, a rejected move skips `follow`; `applyMenuDrop` and the picker skip the dialog for equal addresses; picker passes `{ keepOldAddress: true }` by default to `repositionNode`; Menus drag confirm passes it too.
- [ ] **Step 2: Run** the tests. Expected: FAIL.
- [ ] **Step 3: Implement.** The picker's confirm handler becomes `commitMove` with `saveFirst: editor?.triggerSave`, `isStillHere` from the pathname ref, `follow` navigating to the new editor address. Menus drags call `repositionNode(..., { keepOldAddress })` with no save or follow.
- [ ] **Step 4: Run** `npx vitest run src/features src/pages/sites`, `npx tsc -b`, eslint. Expected: PASS.
- [ ] **Step 5: Commit** `feat(menus): confirm moves with a keep-the-old-address option`.

---

### Task 5: Editable Address

**Files:**
- Create: `src/features/editor/components/forms/AddressField.tsx`, `src/features/editor/components/forms/__tests__/AddressField.test.tsx`
- Modify: `src/features/editor/components/FrontmatterSidebar.tsx` and its test

**Interfaces:**
- `AddressField({ siteId, filePath }: { siteId: string; filePath: string })`: read-only parent prefix (`/about-us/`) and an input holding the last segment, labelled `Address`. Enter or blur with a changed value: slugify (`slugify` from `src/core/libraries/utils`), reject empty (`Address can't be empty`) and a clash (`Another page has that address`, checked with `planMove`-style path arithmetic against structure and `contentFiles`), otherwise open `ConfirmMoveDialog` (title `Change the address of <label>?`, From and To, the redirect checkbox, count). Confirm runs `commitMove` with `saveFirst`, `renamePageKeepingAddress`, and `follow` to the new editor address. Escape reverts. Not editable for the homepage (shows `/` as text) or for a collection page (its address is the collection id: show it read-only).

- [ ] **Step 1: Write failing tests:** input shows the last segment with the prefix; editing and pressing Enter opens the dialog with From and To; Cancel reverts the input; confirm calls `renamePageKeepingAddress(siteId, path, newSlug, true)`; unchecking passes false; empty and clash show the message and do not open the dialog; the homepage and a collection page are read-only; the sidebar renders `AddressField` for saved pages and keeps the slug input for new pages.
- [ ] **Step 2: Run** the files. Expected: FAIL.
- [ ] **Step 3: Implement** `AddressField` and swap it for the read-only block in `FrontmatterSidebar` (keep `data-testid="page-address"` only on the read-only variants).
- [ ] **Step 4: Run** the files, `src/features/editor`, `npx tsc -b`, eslint. Expected: PASS.
- [ ] **Step 5: Commit** `feat(editor): edit a page's address, keeping the old one working`.

---

### Task 6: Build check, browser check, docs and final review

**Files:**
- Create: `src/core/services/builder/__tests__/movedPageRedirects.test.ts`, `tests/e2e/keep-old-address.spec.ts`
- Modify: the 5a and 5b plan headers, `docs/superpowers/plans/2026-12-09-app-shell-and-editor.md` Deferred note

- [ ] **Step 1: Write the build test:** a site fixture whose moved page has `redirect_from: ['/team']` and new address `/about/team` produces a stub at `team/index.html` and a `_redirects` line `/team /about/team 301` through `generateRedirectFiles`; a collection page records none.
- [ ] **Step 2: Write the e2e spec** (create site, three pages, move one with the picker, rename another, check each page's `Redirect from` field in Search and sharing lists the old address; export a ZIP and assert the stub files exist, using the approach in the existing seo spec where it still works). Run with the temporary Chromium config.
- [ ] **Step 3:** full unit suite, `npx tsc -b`, `npx eslint src tests`, `npm run build`.
- [ ] **Step 4:** update plan headers and the Deferred note (editable Address, redirects, collection-page decision done). Final whole-branch review by a fresh reviewer on the most capable model with the Review Focus above; fix Critical and Important findings test-first; record minors in this plan's header.
- [ ] **Step 5: Commit** `docs: record stage 5b status`.
