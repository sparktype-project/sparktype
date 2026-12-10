# Keep the old address working (stage 5b) design

Axo file "Sparktype", boards "Menus - confirm moving a page" and "Page settings - slug and menu positions". Follows stage 5a (`2026-12-10-shell-pages-editor-design.md`).

## Intent

Moving or renaming a page changes its address and breaks every link to the old one. The builder already writes redirects from a page's `redirect_from` frontmatter, but nothing fills it in. Make "keep the old address working" the default whenever an address changes, and let a person rename a page's address.

## Goals

- Every address-changing action offers "Keep the old address working", ticked by default: moving a page (Menus drag, Parent page picker) and renaming its address.
- When ticked, the old address of the moved page and of every page under it is added to that page's `redirect_from`. An entry equal to the page's new address is removed.
- "Use as homepage" records the new homepage's old address (it then redirects to `/`) without asking.
- The Address in the drawer is editable in its last segment; the parent stays the picker's job. A rename uses the same confirm, redirect option and clash check.
- Addresses shown anywhere are the real ones: a collection page's address is its collection id, and moving or renaming it changes no address, so it shows no warning and records no redirect.

## Non-goals and anti-goals

- No manifest, builder or theme change: redirects are the existing `redirect_from` mechanism (stubs plus `_redirects`).
- No site-level redirect list or editor beyond the existing "Redirect from" field.
- The old homepage's old address `/` cannot be redirected (the new homepage now serves it); this is stated, not hidden.
- No change to Tags, Footer or the stale e2e specs.
- Anti-goal: a move or rename that silently leaves the old address dead (with the option on), or that loses the person's unsaved edits.

## Constraints from the code

- `redirect_from` is frontmatter (string or array). `planRedirects` ignores a redirect equal to the page's own address, and never lets a redirect shadow a real page or generated file; the pre-publish checks warn about both.
- Collection items' addresses are `<collection id>/<item slug>` and a collection page's is its collection id (`urlUtils.service.ts`), so neither depends on tree position.
- `repositionNode` moves files and children but does not check clashes (the pickers do). `changePageSlugWithContent(siteId, path, newSlug, frontmatter, content)` already renames a page and its children, checks conflicts and updates the structure.
- `useFileContent` shows a loading screen if the open page's path disappears; the editor must follow a moved or renamed page to its new address.
- Menus' and the Pages table's addresses currently come from `/slug`; collection pages are wrong (a 5a bug fixed here).

## Approaches

1. **`redirect_from` on each affected page, written by one shared sequence (chosen).** No data-model change; the existing field and checks keep working.
2. A site-level redirects list. A data-model change and a second place to look; rejected.
3. Redirect only the moved page, not its children. Leaves child links dead; rejected.

## Design

- **Addresses:** one function returns a page's real address from the URL rules; Menus, Pages, the picker, `planMove` and the dialog use it. A move or rename whose from and to are equal (collection pages) applies at once with no dialog.
- **Confirm dialog:** adds a checkbox `Keep the old address working` (checked), and when the page has pages under it, the line `<N> pages under it change too.` Cancel changes nothing. Confirm reports `{ keepOldAddress }`.
- **Recording:** a pure function takes the moved nodes (old and new paths and addresses) and the current frontmatter and returns the new `redirect_from` per file: old address added unless equal to the new one or already listed, and any entry equal to a new address removed. The store writes them after the files move, for the moved page and each descendant.
- **Safe sequence:** save the open page's pending edits, move or rename, record redirects, then follow the page to its new address in the editor unless the person has gone elsewhere. One function used by the picker, the Address editor and Menus drags (Menus has no open page, so it skips the save and the follow).
- **Address editor:** in the drawer, the parent path is read-only text and the last segment is an input (slugified, no empty, no clash, not editable for the homepage). Save on Enter or blur opens the confirm; Escape reverts. It calls `changePageSlugWithContent` and then records redirects.
- **Use as homepage:** after it succeeds, the new homepage gets its old address in `redirect_from`. No dialog.

## Left to the builder

Copy follows the ux-writing rules used so far. Tests: the address function, the recording function (including moving back), store actions with a real store, the dialog, the picker, the Address editor, Menus, and a build check that a moved page's old address produces a stub and a `_redirects` line. A real-browser check that a moved page's old address redirects in the built site.

## Calls I made (not yours yet)

- Descendants get redirects too, written into their own files.
- Homepage swap is automatic and has no checkbox.
- Reserved or taken old addresses are left to the existing build rules and pre-publish warnings.
- A site that has never been published still records redirects (they are cheap and harmless).
