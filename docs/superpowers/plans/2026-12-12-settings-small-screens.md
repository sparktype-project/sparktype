# Settings stage 5: small screens

**Goal:** The settings screens and the shell work at phone width (390 px checked).

**Spec:** `docs/superpowers/specs/2026-12-11-settings-rebuild-design.md` (Stage 5).

## Found at 390 px, then fixed

- The settings bottom bar had no way back to the site, its labels overlapped, and the current entry could be off screen. Fix: "Back to site" is its first item, labels do not wrap, groups do not shrink, and the current entry scrolls into view.
- The header's "Sites" button was crushed by the search icon. Fix: it is just the arrow on a phone (the label stays for screen readers), the status badge steps aside, and the search sits with the actions instead of the middle.
- The unsaved-changes bar wrapped its message to four lines. Fix: the message gets its own line, the buttons sit below it on the right.

## Left as it is

- The site title does not fit in the header at 390 px. Each settings page has its own heading, so it is not shown there.
- No horizontal page scroll on Pages, Site details, Theme, Colours and fonts or Publishing.

## Tests

Class-level tests for each fix (jsdom has no layout), a scroll-into-view test, and a real-browser check at 390 px.
