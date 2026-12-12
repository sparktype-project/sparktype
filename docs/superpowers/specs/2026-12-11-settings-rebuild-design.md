# Settings rebuild and site shell (design)

Axo file "Sparktype", pages "Settings" and "Page 1" (main-site boards). Source of the look and the states.

## Intent

Settings today is a three-column layout with a second column, six pages that each own their save behaviour, and one Appearance page that renders every theme option in a single form. The designs replace it with the settings entries in the main sidebar, one save pattern, and an Appearance section split by task. The same shell change applies to every site screen.

## Decisions (from the design sessions)

- **Shell, every site screen.** A full-height sidebar. Its top row, 56 px high like the header, is "← Sites" (to the sites list). The header (56 px, no bottom border, 16 px left and 20 px right padding, translucent white) sits over the content area only. The editor has no sidebar and keeps its own full-width header.
- **Settings mode.** Choosing Settings swaps the same sidebar to the settings list. Its top row is "← Back to site" (to Pages). Groups: General (Site details, Media), Appearance (Theme, Colours and fonts, Header and footer), Publishing and access (Publishing, Security).
- **One save pattern.** A bar at the bottom of the content area appears on the first edit: "You have unsaved changes", Discard, Save changes. A failed save keeps the edits and says so; an invalid field disables Save and says what to fix.
- **Appearance.** Theme page (current theme, link into the two customisation pages), a theme picker (cards with thumbnails, upload, switch confirmation), Colours and fonts (built from the theme's `appearanceSchema`; no live preview, a theme cannot supply one), Header and footer (built from `themeDataSchema`).
- **Publishing and Sparktype Cloud are one entry, "Publishing".** A local site sees its providers and a quiet offer to move to Sparktype Cloud. A cloud site sees address, domain, sync, local copy and remove-from-cloud. The cloud half is hidden until the service exists. The old Sync page is retired; the development token is not shown to people.
- **Theme thumbnails** are in `docs/theme-thumbnails.md` and are built on `feature/theme-thumbnails`.

## Non-goals

- No change to the page editor's layout or header.
- No new settings (no Tags or Footer menus here).
- The cloud service work (address checks, billing, domains) is not part of this.

## Constraints from the code

- `SiteLayout` renders `UnifiedHeader` and `SiteSidebar` around an `Outlet`; the sidebar is hidden on `edit/content`. `UnifiedHeader` is also used by the home page, so it is not changed; the site screens get their own header wrapper.
- `ThreeColumnLayout` and `LeftSidebar` stay for Collections and tag groups.
- Settings pages are lazy routes under `settings` with `SettingsSectionLayout`.
- Small screens keep the bottom bar until Stage 5.

## Stages

1. Shell and settings mode (this plan).
2. Unsaved-changes bar, adopted by Site details, Media and Publishing.
3. Appearance split: Theme, picker, Colours and fonts, Header and footer.
4. Publishing (with the cloud half gated) and Security; retire Sync.
5. Small screens.

Each stage is planned when reached, built test-first, and reviewed before merge.
