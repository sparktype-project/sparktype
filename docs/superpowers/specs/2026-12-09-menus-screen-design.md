# Menus screen (stage 4) design

Axo file "Sparktype" (id `29fd5fe6-4690-458a-ae04-6c0b9992286c`), boards "Menus - header", "Menus - add to menu", "Menus - confirm moving a page", "Menus - confirm removing from header", "Menus - drop refused", "Menus - empty footer".

## Intent

Give people one place to see and change the site's header menu: which pages are in it, in what order, and which are dropdown children. Today that is done indirectly in the Pages tree, and nothing says "this page is in the menu". It is the Ghost-style Menus screen from the redesign, built on the data we already have.

## Goals

- A Menus screen at `/sites/:siteId/menus` with a "Menus" entry in the left rail (Pages, Menus, Collections, Settings).
- Show the header menu exactly as the builder renders it today.
- Reorder, nest and un-nest by drag, rename a label, add a page, remove a page.
- Warn before any change that moves a page's address.

## Non-goals and anti-goals

- No data-model change. No manifest, builder or theme change. A change to this screen must produce the same `navLinks` the themes already get.
- No Footer tab, and no collection, tag or external-link rows. They need a menus config that doesn't exist yet.
- No redirects and no "Keep the old address working" option. That is stage 5.
- Anti-goal: a drag that silently breaks a published address, or that leaves the menu showing something the built site doesn't.

## How the menu works today (constraints)

- A page is in the header when its `StructureNode.navOrder !== undefined`. Only presence matters: it is set to `structure.length` when a page is created and is never updated on moves. Real order is the node's position in `manifest.structure` or in its parent's `children`.
- `generateNavLinks` keeps top-level nodes that have `navOrder`, and recurses into the children of those nodes only, and not into collection pages' children. A flagged child under an unflagged parent never renders.
- A node's position in the tree is also its URL: `repositionNode` moves the content file when the parent changes (a same-parent reorder moves nothing).
- `structure[0]` is the homepage and `repositionNode` refuses to move it.
- Label is `node.menuTitle || node.title`; `menuTitle` is also in page frontmatter, so a label change must update the file as well as the manifest node (`updateContentFile` already does both).

## Approaches considered

1. **Screen first, same data (chosen).** Smallest, safe, ships alone.
2. Real `manifest.menus` config with Header and Footer slots, migration and theme changes. Larger and overlaps with stage 5, so deferred.

Nesting by drag is allowed with a confirm dialog (chosen over reorder-only), showing the address before and after and saying the old address stops working until redirects exist.

## Design

- **Tree to show:** the header tree = the same filter the builder uses (flagged top-level nodes, recursing only into flagged nodes' children, not into collection pages). One pure function in `src/features/menus/menuTree.ts` returns rows `{ path, label, address, depth, isDraft, isHomepage, isCollection, parentPath }`; the builder's rule is mirrored by a test that compares it with `generateNavLinks` on the same fixture.
- **Drag:** dnd-kit, as the Pages tree does. The list is the filtered tree, so a drop position is mapped back to an index among all siblings in the real tree before calling `repositionNode`. The homepage row is locked. Dropping onto a collection page is refused with the "drop refused" board's message. A page can't be dropped under itself or its descendants.
- **Confirm:** a same-parent reorder applies at once. A change of parent opens the dialog with Now and After addresses (computed by the same path rules as `repositionNode`) and a warning that the old address will stop working. Cancel leaves the tree unchanged. A page dropped under a header parent that isn't flagged yet gets flagged.
- **Remove from header:** clears `navOrder`. It does not move the page or change its address. If it has header children, the dialog says they leave the menu with it (they stay where they are in the tree).
- **Add to menu:** a dialog lists pages not in the header whose parent is the root or a header page, searchable, and flags the chosen page. It appears last among its siblings. Pages under an unflagged parent aren't listed, and the dialog says why.
- **Rename:** inline label edit on the row, writes `menuTitle` (empty clears it).
- **States:** empty ("No pages in the header yet" with "Add to menu"), loading, and read-only rows for Draft pages (shown with a Draft tag, since a draft page doesn't build).
- **New store action:** `setNavVisibility(siteId, path, visible)` in `navigationActions.ts`, updating the manifest node only.

## Left to the builder

Row visuals follow the Axo boards. Exact copy follows the ux-writing rules already used in stages 1 to 3. Tests: `menuTree` (including the builder-parity test), the action, the confirm dialog, the page (render, add, remove, rename). Browser check by hand, since Playwright isn't runnable here.

## Calls I made (not yours yet)

- "Add to menu" excludes pages under unflagged parents instead of flagging the whole chain.
- Drafts stay visible in the menu with a tag.
- Removing a parent from the header takes its children out of the menu without changing their flags.
