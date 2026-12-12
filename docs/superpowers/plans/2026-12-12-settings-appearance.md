# Settings stage 3: Appearance split

**Goal:** Replace the single Appearance page with three pages (Theme, Colours and fonts, Header and footer) and a theme picker.

**Spec:** `docs/superpowers/specs/2026-12-11-settings-rebuild-design.md` (Appearance), `docs/theme-thumbnails.md`.

## Decisions

- Routes under `settings/`: `theme`, `colours`, `header-footer`. They are siblings, so the sidebar's `startsInSettings('theme')` does not light up for the other two.
- Colours and fonts edits `manifest.theme.config` (from `appearanceSchema`). Header and footer edits `manifest.theme.themeData` (from `themeDataSchema`), moved out of Site details. Both use the unsaved-changes bar.
- Switching theme is not a bar edit. The picker asks for confirmation, then saves the new theme name and merged config at once.
- The Theme page links to Colours and fonts and to Header and footer, but only when the theme has fields for them.
- Upload (.zip) moves to the Theme page, with the import report dialog.
- Not in this stage: contrast warning, invalid colour disabling Save (the colour widget does not report invalid values to the form yet). Both are deferred.

## Tasks

1. **Sidebar and routes.** Appearance group lists Theme, Colours and fonts, Header and footer. `App.tsx` gets the two routes.
   - Test: `SiteSidebar.test.tsx`, entries and active state per path.
2. **`ColoursAndFontsPage`.** Form from `getMergedThemeDataForForm`; bar; empty state "This theme has no colour or font options."
   - Tests: no bar until a change, save, failed save keeps the edit, Discard, empty state.
3. **`HeaderFooterPage`.** Form from `getMergedThemeDataFieldsForForm`, sanitised with `HtmlSanitizerService.sanitizeThemeData`; bar; empty state. Remove the theme content form, state and props from `SiteDetailsPage` and `SiteSettingsForm`.
   - Tests: same five; Site details no longer shows theme content.
4. **`ThemePage` and picker.** Current theme card (`ThemePreviewCard`), links, `ThemePicker` (one card per theme, current one marked), switch confirmation, upload. Replaces `AppearancePage` (deleted, its tests move).
   - Tests: shows current theme; picking asks first; confirming saves name and merged config; cancelling changes nothing; links hidden for a theme without fields; upload report still shows.
5. **Verify and commit.** Full suite, tsc, eslint, build, browser check.
