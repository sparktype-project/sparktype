# Settings rebuild, Stage 2: the unsaved-changes bar

**Spec:** `docs/superpowers/specs/2026-12-11-settings-rebuild-design.md` (decision "One save pattern").

**Goal:** one bar at the bottom of a settings page that appears on the first edit, replacing each page's own Save button.

## Findings

- Stage 1 left settings pages without a scroll container (the old three-column layout provided it). Fixed first.
- Site details, Media and Appearance track a `hasChanges` flag; Publishing tracks nothing (its Save is always enabled). Media swallows a failed save, so nothing would reach the bar.
- Each page re-initialises its form from the stored site when the site changes; Discard reuses that.

## Tasks

1. `SettingsLayout` is a scroll container.
2. `UnsavedChangesBar` (`src/features/settings/`): props `dirty`, `onSave` (a promise), `onDiscard`, optional `invalidMessage`. It owns the saving and failed states. Sticky at the bottom of the scroll area. Tests for every state.
3. Adopt it, one page at a time, test-first: Site details, Media, Publishing (add dirty tracking), Appearance. Each page's save rejects on failure so the bar can say so; the page no longer shows its own error toast. Discard re-reads the stored values.
4. Verify in the browser; full suite; type check; lint.

## Not in this stage

Warning when leaving with unsaved changes; the invalid-field wiring for the colour widget (Stage 3).
