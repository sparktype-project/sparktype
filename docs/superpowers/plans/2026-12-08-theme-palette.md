# Theme Palette Implementation Plan (Plan 1 of 2)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the hard-coded nine callout colours with a palette defined by the theme, extendable per site, used by callout and CTA (and by columns in Plan 2).

**Architecture:** A pure module resolves `theme palette + site entries` into one list. The build emits one `.sparktype-color--<name>` rule per entry into the existing `signum-style-overrides` block; card CSS reads three generic variables. The editor lists the resolved palette and paints swatches from real values. Content still stores only the colour name.

**Tech Stack:** TypeScript, React 19, TipTap 3, vitest (Node 22), Zustand, RJSF theme settings, hand-written CSS blocks in `public/themes/*/styles.css`.

**Spec:** `docs/superpowers/specs/2026-12-08-columns-and-widths-design.md` (sections "Palette", "Palette details", "What a background does"). Plan 2 (`2026-12-08-columns-and-widths.md`) depends on this one.

## Global Constraints

- Content stores the colour **name** (`color="blue"`), never a hex value; no inline styles in saved content.
- Themes ship compiled CSS: card styling is explicit CSS in `/* sparktype-<card>: begin/end */` blocks, not new Tailwind classes.
- `theme.json` gains `palette: [{ name, label, bg, fg, border }]`; site entries live in `manifest.theme.palette`, keyed by `name`.
- Names are lowercase slugs `[a-z0-9-]+`. Custom colour = one `bg` input; `fg` chosen by WCAG contrast against black/white; `border` derived from `bg`.
- Themes without a `palette` fall back to the built-in nine: white, grey, blue, green, yellow, red, pink, purple, accent.
- Unknown colour name renders with the card's default styling, no error.
- Existing pages (`color="blue"` etc.) must render exactly as before in both built-in themes.
- Repo style: single quotes, width 100, trailing commas. Tests beside source in `__tests__`.

## Review Focus

- Name that is not a valid slug (`Brand Blue`, empty, `../x`) must be rejected, not emitted into CSS: test in Task 1.
- Hex value containing CSS-breaking text (`red;}</style><script>`) must never reach the style block: test in Task 2.
- Site entry that overrides a theme name replaces its values, keeps list position: test in Task 1.
- Site with no `palette` and a theme with none still renders `color="blue"` callouts: test in Task 2.
- Theme switch leaves site entries that match no theme colour as custom colours: test in Task 1.

## File Structure

- Create `src/core/services/palette.service.ts` — pure: types, built-in fallback, merge, contrast, slug validation, CSS generation.
- Create `src/core/services/__tests__/palette.service.test.ts`.
- Modify `src/core/types/index.ts` — `PaletteColor` type, `ThemeManifest.palette?`, `ThemeConfig.palette?`.
- Modify `src/core/services/renderer/asset.service.ts` and `context.service.ts` — emit palette rules.
- Modify `src/components/editor/tiptap/cards/constants.ts` — `CALLOUT_COLORS` becomes the fallback source.
- Create `src/components/editor/tiptap/cards/usePalette.ts` — hook returning the resolved palette for the open site.
- Modify `Callout.tsx`, `CallToAction.tsx`, `SettingsPanel.tsx` (`ColorSetting`), callout handlers in `src/core/services/renderer/cardHandlers/{callout,cta}.ts`.
- Modify `public/themes/{sparksite,sparkdocs}/theme.json` and `styles.css`; `docs/THEME_SYSTEM.md`.
- Create the palette editor in the theme appearance settings (find the component that renders `appearanceSchema`; it is under `src/features/`).

---

### Task 1: Palette module

**Files:** Create `src/core/services/palette.service.ts`; Test `src/core/services/__tests__/palette.service.test.ts`; Modify `src/core/types/index.ts`.

**Interfaces:**
- Produces:
  - `interface PaletteColor { name: string; label: string; bg: string; fg: string; border: string }` (exported from `core/types`)
  - `BUILT_IN_PALETTE: readonly PaletteColor[]` — the nine names with the values currently in `public/themes/sparksite/styles.css`.
  - `isPaletteName(value: unknown): value is string` — true for `/^[a-z0-9-]+$/`.
  - `mergePalette(themePalette: PaletteColor[] | undefined, sitePalette: PaletteColor[] | undefined): PaletteColor[]` — theme (or built-in when undefined/empty) first; site entry with a matching name replaces it in place; new names append; invalid names dropped.
  - `contrastText(bg: string): '#000000' | '#ffffff'` and `deriveBorder(bg: string): string` (darken ~12%).
  - `makeCustomColor(name: string, label: string, bg: string): PaletteColor | null` — null for invalid slug or non-`#rrggbb` bg.
  - `paletteCss(palette: PaletteColor[]): string` — rules `.sparktype-color--<name>{--sparktype-bg:…;--sparktype-fg:…;--sparktype-border:…}`, skipping any entry whose name is not a slug or whose values are not `#rgb`/`#rrggbb`.

- [ ] **Step 1: Write failing tests**, one per item: `isPaletteName('Brand Blue')`, `''`, `'../x'` false and `'brand-2'` true; `mergePalette(undefined, undefined)` returns the nine built-ins; a site `blue` replaces theme `blue` at the same index; a new `brand` appends; an invalid-named site entry is dropped; `contrastText('#000000') === '#ffffff'`, `contrastText('#ffffff') === '#000000'`; `makeCustomColor('brand','Brand','#336699')` has `fg` `#ffffff`; `makeCustomColor('Brand','x','#336699')` is null; `paletteCss` omits an entry with `bg: 'red;}</style>'` and contains `.sparktype-color--blue{` for a good one.
- [ ] **Step 2:** Run `npx vitest run src/core/services/__tests__/palette.service.test.ts`. Expected: FAIL (module missing).
- [ ] **Step 3:** Implement the module and add `PaletteColor`, `ThemeManifest.palette?: PaletteColor[]`, `ThemeConfig.palette?: PaletteColor[]` to `core/types`. Contrast: WCAG relative luminance, pick the colour with the higher ratio.
- [ ] **Step 4:** Rerun. Expected: PASS.
- [ ] **Step 5:** Commit `feat(theme): palette module`.

### Task 2: Emit the palette at build

**Files:** Modify `asset.service.ts` (`generateStyleOverrides`), `context.service.ts:230`; Test `src/core/services/renderer/__tests__/asset.service.test.ts`.

**Interfaces:**
- Consumes: `mergePalette`, `paletteCss` (Task 1).
- Produces: `generateStyleOverrides(themeConfig, palette?: PaletteColor[]): string` — palette rules appended inside the existing `<style id="signum-style-overrides">` block; with no config variables but a palette the block is still emitted.

- [ ] **Step 1: Write failing tests:** with `palette=[{name:'brand',…}]` the output contains `.sparktype-color--brand{`; with a hostile `bg` it contains no `</style>` beyond the closing tag and no `<script`; with `undefined` palette the output equals today's output (regression); with an empty config and a palette the block is still returned.
- [ ] **Step 2:** Run the file. Expected: FAIL on the new tests only.
- [ ] **Step 3:** Add the optional second parameter; in `context.service.ts` pass `mergePalette(themePalette, manifest.theme.palette)` where `themePalette` is the active theme manifest's `palette`.
- [ ] **Step 4:** Run `npx vitest run src/core/services/renderer`. Expected: PASS.
- [ ] **Step 5:** Commit `feat(build): emit palette colour rules`.

### Task 3: Theme CSS and renderer use the generic variables

**Files:** Modify `public/themes/sparksite/{theme.json,styles.css}`, `public/themes/sparkdocs/{theme.json,styles.css}`, `cardHandlers/callout.ts`, `cardHandlers/cta.ts`, `cards/constants.ts`; Tests: `cardDirectives.test.ts`, `cards/__tests__/callout.test.ts`.

**Interfaces:**
- Produces: callout and CTA output carry `class="sparktype-callout sparktype-color--<name>"` (CTA likewise). `isCalloutColor` is replaced by `isPaletteName`; `resolveCalloutColor` stays but accepts any slug; unknown names are handled by CSS (no matching rule = default styling).

- [ ] **Step 1: Write failing tests:** `:::callout{color="brand"}` renders with `sparktype-color--brand` (today it falls back to green); `color="blue"` still renders with `sparktype-color--blue`; callout with no `color` attribute renders the default.
- [ ] **Step 2:** Run both test files. Expected: FAIL.
- [ ] **Step 3:** Update handlers. In both `theme.json` files add `palette` with the nine entries (values copied from the existing `--sparktype-callout-<name>-*` variables). In both `styles.css` rewrite the callout/CTA blocks to read `var(--sparktype-bg, <old default>)`, `--sparktype-fg`, `--sparktype-border`, and delete the per-name `--sparktype-callout-*` rules.
- [ ] **Step 4:** Run `npx vitest run`. Expected: PASS. Build a site with the dev server and confirm an existing blue callout looks identical (screenshot before/after).
- [ ] **Step 5:** Update the callout and CTA sections of `docs/THEME_SYSTEM.md`; commit `feat(theme): palette drives callout and CTA colours`.

### Task 4: Editor reads the palette

**Files:** Create `cards/usePalette.ts`; Modify `SettingsPanel.tsx`, `Callout.tsx`, `CallToAction.tsx`; Test `cards/__tests__/usePalette.test.tsx`, update `CardView.test.tsx` if it asserts swatch classes.

**Interfaces:**
- Consumes: `mergePalette`; the editor's site id (already passed into the extensions as `siteId`).
- Produces: `usePalette(siteId: string): PaletteColor[]`; `ColorSettingOption` gains `swatch?: { bg: string; border: string }` — when present the swatch is painted with an inline style, `className` is optional.

- [ ] **Step 1: Write failing tests:** the hook returns built-ins for a site whose theme has no palette; returns theme entries plus a site custom entry; a callout whose colour is not in the palette shows no selected swatch and does not throw.
- [ ] **Step 2:** Run them. Expected: FAIL.
- [ ] **Step 3:** Implement the hook from the store (`manifest.theme.palette`, active theme manifest `palette`). Replace `COLOR_OPTIONS` in Callout and CTA with options built from `usePalette`; remove `COLOR_LABEL`. Keep the `callout-swatch--*` CSS only if still referenced.
- [ ] **Step 4:** Run the tests and `npm run lint`. Expected: PASS.
- [ ] **Step 5:** Commit `feat(editor): callout and CTA pick from the site palette`.

### Task 5: Palette editor in theme settings

**Files:** Modify the theme appearance settings component (locate via `grep -rn appearanceSchema src/features`); Create `src/features/site-settings/components/PaletteEditor.tsx` (adjust folder to match where the appearance form lives); Test beside it.

**Interfaces:**
- Consumes: `makeCustomColor`, `mergePalette`, `isPaletteName`; store action that updates `manifest.theme` (use the existing theme-config update action; extend it to accept `palette`).
- Produces: `<PaletteEditor palette={PaletteColor[]} themePalette={PaletteColor[]} onChange={(next: PaletteColor[]) => void} />` — lists the resolved palette with swatches; add custom colour (name, one colour input); override a theme colour's `bg`; remove a custom colour; reset an override.

- [ ] **Step 1: Write failing tests:** adding `brand` `#336699` calls `onChange` with a list containing `fg: '#ffffff'`; an invalid name shows an error and does not call `onChange`; removing a theme colour is not offered (only reset); overriding `blue` stores one entry named `blue`.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement and mount under the appearance form. Persist through the store so the manifest saves.
- [ ] **Step 4:** Run tests; in the browser add a custom colour, use it on a callout, publish preview, confirm the colour renders on the built page.
- [ ] **Step 5:** Commit `feat(theme): edit the site palette`.

### Task 6: Verification

- [ ] **Step 1:** `npx vitest run` and `npm run lint` pass.
- [ ] **Step 2:** In the browser: an old site with `color="blue"` looks unchanged; a custom colour appears in callout, CTA, and the built page; switching theme keeps the custom colour; a removed colour falls back to default styling.
- [ ] **Step 3:** Report results to the user before starting Plan 2.
