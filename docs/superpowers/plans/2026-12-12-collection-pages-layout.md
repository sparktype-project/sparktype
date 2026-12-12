# Collection and tag group pages on the new layout

**Goal:** The collection page and the tag group page use the site shell and the column the other screens use, and stop using the three-column layout.

**Decision (Matt):** The settings live in a drawer opened from a Settings button in the page header, the same pattern as Page settings in the page editor.

## Today

Both pages render `ThreeColumnLayout` with `LeftSidebar` (the page tree) on the left and a settings sidebar on the right, inside the site shell, so there are three columns beside the site sidebar. The content is a 900 px column with a 3xl heading.

## Design

- Content: `mx-auto max-w-[1000px] p-6 md:p-10`, heading `text-3xl font-bold` with the page actions on its right (`New item` stays in the list's own toolbar; `Settings` is added to the header row), like Pages.
- Collection page: breadcrumb "Collections" above the heading, as now.
- `ScreenDrawer`: the drawer shell for a site screen. A right-hand panel, closed by default, with a title and a close button. Escape closes it, focus moves in on open and back to the button on close, and on small screens it covers the page with a backdrop.
- The settings sidebars keep their fields and behaviour. Their accordion (one section, the same name as the drawer title) goes.
- The page tree column goes. Pages, Menus and Collections in the site sidebar are the way to other places.

## Tasks

1. `ScreenDrawer` (`src/features/shell/ScreenDrawer.tsx`). Tests: closed by default, opens, Escape closes, close button closes, focus moves in and returns, backdrop closes on small screens.
2. `CollectionManagementPage` on the new layout; `CollectionSettingsSidebar` without the accordion. Tests: heading, breadcrumb, Settings opens the drawer with the fields, no left column.
3. `TagGroupManagementPage` and `TagGroupSettingsSidebar` the same way.
4. Check at 1280 and 390 px; full suite; commit.

## Not in this change

- A Tags screen (tag groups still have no list page).
- Removing `ThreeColumnLayout`, `LeftSidebar` and the sidebar state in `uiStore` if nothing else uses them: reported at the end.
