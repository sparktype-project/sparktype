# Shell, Pages screen and editor (stage 5a) design

Axo file "Sparktype" (id `29fd5fe6-4690-458a-ae04-6c0b9992286c`), boards "Editor - drawer closed", "Editor - page settings open", "Page settings - slug and menu positions", "Pages - flat list", "Pages - no results", "Pages - first run", "Menus - header", "Header - account menu", "Header - signed out".

## Intent

Make the app look and work like the designs. Today the editor is still the old three columns (page tree left, settings drawer open on the right) and navigation is a narrow icon rail. The designs have a wide labelled sidebar, a flat Pages table as the way into a page, and a single-column editor with a closed Page settings drawer. Stages 1 to 4 deliberately left this for later.

## Goals

- A wide labelled left sidebar on site screens: Pages, Menus, Collections, with Settings at the bottom.
- A Pages screen at `/sites/:siteId/pages`: flat table (Title, Address, Menus, Status), filter chips (All, Drafts, Scheduled, Published), search, "New page", and the "no results" and "first run" states.
- The page editor as one writing column with a "← Pages" header and a Page settings drawer that is closed by default.
- Page settings drawer: Layout, Address (read-only), Parent page, Header menu (eye switch), Menu label, Publish date, Search and sharing, Use as homepage, Delete page.
- Menus screen shows every page, each row with an eye toggle. All pages are in the header menu by default (new pages already are); the person can hide one.
- A page can be moved under another page, or to the top level, from the drawer.

## Non-goals and anti-goals

- No Footer tab or customisable menus (later). No Tags screen or Tags sidebar entry (later; the sidebar shows an entry only when its screen exists).
- No redirects and no editable Address. That is stage 5b: until then, every address-changing move shows the confirm dialog with its "old address stops working" warning.
- No "Edited" column: no modified time is stored, and adding one touches every save and sync.
- No floating 56 px header, and no change to the account button: it already shows the account's initial once its menu has been opened, because the session is only checked then, to avoid a network call on every page load.
- No manifest, builder or theme change.
- Anti-goal: a move or a hide that silently changes a published address or leaves the menu showing something the built site doesn't.

## Constraints from the code

- A page is in the header when `StructureNode.navOrder !== undefined`; real order is position in `structure`/`children`. `generateNavLinks` never renders children of an unflagged parent and never recurses into collection pages. New pages get `navOrder` when created. Pages from older sites may have none, so they show as hidden.
- Position in the tree is the address; `repositionNode(siteId, path, newParentPath, newIndex)` moves files. Max menu depth is 2 (`MAX_DEPTH` in `menuDrop.ts`), and the picker uses the same limit.
- `ThreeColumnLayout` and `LeftSidebar` are also used by the Collections and Tag group screens. The page editor gets its own layout; the old ones stay until those screens are restyled.
- `setNavVisibility(siteId, path, visible)` exists (stage 4). Unflagging a page that was last keeps its position; flagging one moves it last among its siblings.

## Approaches

1. **Shell and editor first, redirects second (chosen).** Largest visible change first; the Address field is read-only until redirects exist, so nothing unsafe ships.
2. Redirects first, then restyle. Smaller, but leaves the old UI the person has asked to see changed.
3. Everything in one stage. Too large to review.

Moving pages without the tree: **Parent page picker in the drawer (chosen)**, over an editable Address field (needs redirects) or an optional tree view (keeps the old UI).

## Design

- **Menus rows.** One row per page in tree order (collection pages included, their items not). A row has: drag handle (not the homepage), icon, label, address, Draft tag, eye toggle, actions menu (Rename). The eye toggles the page's own header flag. A hidden row is dimmed. A page whose parent is hidden shows dimmed with its eye disabled and "Hidden with <parent>", and keeps its own flag. Hiding a parent needs no dialog: it changes only that page's flag. The "Add to menu" button and dialog and "Remove from header" are removed.
- **Parent picker.** Options: "Top level" and every page that is not the page itself, not one of its descendants, not a collection page, and shallow enough that the page and its subtree stay within `MAX_DEPTH`. Choosing one opens `ConfirmMoveDialog` (Now / After addresses, warning); confirming calls `repositionNode` with the page last among the new siblings. The homepage has no picker. Picking the current parent does nothing.
- **Header menu switch** in the drawer is the same flag as the eye. **Menu label** edits `menuTitle` and replaces the Menu title field in the metadata form.
- **Pages table.** Rows link to `/sites/:siteId/edit/content/<slug>`. Menus column reads "Header" when the page shows in the built menu, otherwise "None". Status: Draft, Scheduled for <date>, Published (same rules as the collection items list). The homepage row has a home icon. The default sort is tree order. The sidebar's Pages entry goes here, and `/edit` with no page redirects to it.
- **Editor.** Header: "← Pages" (to the Pages screen), page state ("Draft" or "Published", then save state), the existing sync and schedule indicators, Preview, Publish, drawer toggle. No left sidebar. The drawer opens over the right side. Delete page asks first, as today.
- **Sidebar.** Wide on desktop, the existing bottom bar on mobile. Hidden on editor routes. Active entry highlighted.

## Left to the builder

Row and table visuals follow the Axo boards. Copy follows the ux-writing rules used in stages 1 to 4. Tests: the menu model and parity with `generateNavLinks`, `planMove`, the Menus screen, the picker, the drawer, the Pages table, the sidebar. A real-browser check of every screen with the Playwright runner (a temporary config pointing at the installed Chromium is needed on this machine).

## Calls I made (not yours yet)

- Sidebar omits Tags until its screen exists.
- Address is read-only in 5a.
- "Edited" column is left out.
- Pages from older sites without `navOrder` show as hidden in Menus.
- Moving from the picker puts the page last among its new siblings.
