# Settings rebuild, Stage 1: shell and settings mode

**Spec:** `docs/superpowers/specs/2026-12-11-settings-rebuild-design.md`

**Goal:** every site screen gets the full-height sidebar with a "← Sites" row and a content-only header; Settings swaps the sidebar to the grouped settings list; the three-column settings layout is removed.

## Tasks

1. `SiteSidebar` has two modes chosen from the path. Site mode: "← Sites" row (56 px), Pages, Menus, Collections, Settings at the bottom. Settings mode (`/settings`): "← Back to site" row (to Pages), then the three groups with their entries, the current one marked. Full height, 220 px. Tests: both modes, current entry marked, back links.
2. A `SiteHeader` wrapper in shell: 56 px, no bottom border, 16 px left and 20 px right padding, translucent white. `SiteLayout` uses it, starting after the sidebar (full width when there is no sidebar), and lays out sidebar and content side by side. Tests in `SiteLayout.test.tsx`.
3. `AppHeaderContent` drops the "Sites" button on large screens (the sidebar has it) and keeps it on small screens, where the sidebar is the bottom bar.
4. `SettingsLayout` becomes a plain outlet; `SettingsNav` and its store wiring are removed.
5. Update the affected tests; type check, lint, build; check every screen in the browser.

## Out of scope for this stage

Save bar, Appearance split, Publishing merge, small-screen settings list.
