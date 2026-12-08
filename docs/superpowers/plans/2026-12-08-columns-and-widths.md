# Columns Card and Content Widths Implementation Plan (Plan 2 of 2)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A `:::columns` card with 1 to 12 equal columns, per-screen-size counts and fixed spacing and background settings, plus a width toggle (regular, wide, full) on columns and gallery.

**Architecture:** `columns` is a registry card stored as nested directives. A shared contract module (like `figureContract.ts`) defines tokens and class names for editor and renderer. The renderer handler emits classes; explicit CSS in both themes maps them to Tailwind token values. The editor renders a CSS grid with a dotted outline and an inline settings panel. Legacy `<column_group>` keeps rendering until edited.

**Tech Stack:** TypeScript, TipTap 3, `remark-directive`, vitest, hand-written theme CSS.

**Spec:** `docs/superpowers/specs/2026-12-08-columns-and-widths-design.md`. **Depends on Plan 1** (`2026-12-08-theme-palette.md`): `PaletteColor`, `usePalette`, `isPaletteName`, `.sparktype-color--<name>` rules.

## Global Constraints

- Format: `::::columns{count="6" tablet="3" mobile="2" gap="lg" padding="md" margin="md" bg="blue" width="wide"}` containing `:::column` containers, closed by `::::`. Defaults omitted from stored markdown.
- `count` 1 to 12; `tablet` and `mobile` 1 to 12, clamped to `count`. Defaults: mobile 1, tablet 2 (clamped), wide = count.
- Breakpoints: mobile < 768px, tablet 768px to < 1024px, wide ≥ 1024px.
- Spacing tokens `none` 0, `sm` 0.5rem, `md` 1rem, `lg` 2rem, `xl` 4rem for `gap`, `padding`, `margin`. Defaults: gap `md`, padding `none`, margin `md`, bg none.
- `width`: `regular | wide | full` (`FIGURE_WIDTHS`), omitted when `regular`. Gallery: `:::gallery{width="wide"}`.
- `full` columns: background edge to edge, content constrained to the wide measure.
- Children are authoritative; lowering count merges removed content into the last kept column (one undoable transaction); extras past 12 merge into the 12th.
- No nested columns in v1. No hex or inline styles in saved content.
- Legacy `<column_group>` pages publish unchanged until saved from the editor.
- Repo style: single quotes, width 100, trailing commas.

## Review Focus

- `count="3"` with five `:::column` children: render shows five, editor repairs `count` to 5 (Tasks 2, 4).
- 13+ `:::column` children: extras merge into the 12th (Tasks 1, 4).
- Fence length: a columns card holding a callout (`:::callout`) and a gallery must serialize with `::::` outside and re-parse identically (Task 2).
- Unknown `bg`, `gap` or `width` values and `count="abc"` or `count="0"` fall back to defaults without throwing (Task 1).
- Lowering count with content in the removed columns loses no text (Task 4).

## File Structure

- Create `src/core/services/renderer/columnsContract.ts` — dependency-leaf tokens, clamp/normalize functions, class names (shared by editor and renderer, no imports from either).
- Create `src/core/services/renderer/cardHandlers/columns.ts`; modify `cardHandlers/index.ts`, `cardHandlers/gallery.ts`.
- Create `src/components/editor/tiptap/cards/Columns.tsx` (nodes `columns` and `column`, settings panel, markdown tokenizer/serializer); modify `cardRegistry.ts`, `constants.ts` (`NODE_NAMES`), `extensions/Columns.ts` (legacy nodes get a migration path), `Gallery.tsx` (width).
- Create `src/components/editor/tiptap/cards/columnsEdit.ts` — pure ProseMirror helpers `setColumnCount`.
- Modify `src/globals.css` (editor grid and dotted outline), `public/themes/{sparksite,sparkdocs}/styles.css`, `docs/THEME_SYSTEM.md`.
- Tests beside each source in `__tests__`.

---

### Task 1: Columns contract

**Files:** Create `src/core/services/renderer/columnsContract.ts`; Test `src/core/services/renderer/__tests__/columnsContract.test.ts`.

**Interfaces:**
- Produces:
  - `COLUMNS_MIN = 1`, `COLUMNS_MAX = 12`, `SPACING_TOKENS = ['none','sm','md','lg','xl'] as const`, type `SpacingToken`.
  - `interface ColumnsSettings { count: number; tablet: number; mobile: number; gap: SpacingToken; padding: SpacingToken; margin: SpacingToken; bg: string | null; width: FigureWidth }`
  - `normalizeColumns(raw: Record<string, unknown>): ColumnsSettings` — applies clamping and defaults above; `bg` kept only if `isPaletteName`.
  - `columnsAttrs(s: ColumnsSettings): Record<string, string | undefined>` — attributes with defaults omitted (defaults per Global Constraints; `tablet`/`mobile` omitted when equal to their computed defaults).
  - `columnsClassNames(s: ColumnsSettings): string[]` — `sparktype-columns`, `sparktype-columns--cols-<n>`, `--tablet-<n>`, `--mobile-<n>`, `--gap-<t>`, `--padding-<t>`, `--margin-<t>`, `sparktype-color--<bg>` when bg set, and `sparktype-columns--wide|--full` when not regular. Always emit the three count classes so CSS needs no defaults logic.
  - `mergeOverflowColumns<T>(columns: T[], merge: (into: T, extra: T) => T): T[]` — folds items beyond 12 into the 12th.

- [ ] **Step 1: Write failing tests:** `normalizeColumns({})` equals `{count:3,tablet:2,mobile:1,gap:'md',padding:'none',margin:'md',bg:null,width:'regular'}`; `{count:'0'}` → 1; `{count:'99'}` → 12; `{count:'abc'}` → 3; `{count:'6',tablet:'9'}` → tablet 6; `{gap:'huge'}` → `'md'`; `{bg:'Not A Slug'}` → null; `columnsAttrs` of defaults is `{}`-valued (all undefined); `columnsClassNames` for the spec example contains `sparktype-columns--cols-6`, `--tablet-3`, `--mobile-2`, `--gap-lg`, `sparktype-color--blue`, `sparktype-columns--wide`; `mergeOverflowColumns` of 14 items returns 12 with the last merged from items 12 to 14.
- [ ] **Step 2:** Run `npx vitest run src/core/services/renderer/__tests__/columnsContract.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Implement. Import `FigureWidth`, `normalizeFigureWidth` from `figureContract` and `isPaletteName` from `palette.service`.
- [ ] **Step 4:** Rerun. Expected: PASS.
- [ ] **Step 5:** Commit `feat(columns): shared columns contract`.

### Task 2: Renderer handler and directive round-trip

**Files:** Create `cardHandlers/columns.ts`; Modify `cardHandlers/index.ts`; Test `renderer/__tests__/cardHandlers.columns.test.ts`.

**Interfaces:**
- Consumes: `normalizeColumns`, `columnsClassNames`, `mergeOverflowColumns` (Task 1); `CardHandler` type from `cardDirectives`.
- Produces: `columnsHandler: CardHandler` registered under name `columns`; `:::column` registered as a handler that adds class `sparktype-column`. Output: outer `div` with `columnsClassNames` classes; one `div.sparktype-column` per `:::column` child; the `.sparktype-columns__inner` wrapper only for `width="full"` (spans the band, constrains content). Children beyond 12 merged into the 12th.

- [ ] **Step 1: Write failing tests:** markdown for the spec example renders `<div class="sparktype-columns sparktype-columns--cols-6 … sparktype-color--blue sparktype-columns--wide">` with six `sparktype-column` divs; `count="3"` with five children renders five columns; 13 children render 12; width `full` adds the inner wrapper; `bg` unknown name still renders (class only); a nested callout inside a column still renders as a callout.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement; follow `cardHandlers/callout.ts` for node data (`hName`, `hProperties`). Check `cardDirectives.ts` that nested container directives reach their handlers (the pipeline walks the tree); extend it if only top-level containers are visited.
- [ ] **Step 4:** Run `npx vitest run src/core/services/renderer`. Expected: PASS.
- [ ] **Step 5:** Commit `feat(columns): render :::columns directives`.

### Task 3: Theme CSS for columns and widths

**Files:** Modify `public/themes/sparksite/styles.css`, `public/themes/sparkdocs/styles.css`, `docs/THEME_SYSTEM.md`.

**Interfaces:** Consumes the class names from Task 1. Produces a `/* sparktype-columns: begin/end */` block in each theme and `sparktype-gallery--wide|--full` rules in the existing gallery block (copy the figure's `--wide`/`--full` rules, `100vw` plus negative margins).

- [ ] **Step 1:** Write the CSS: grid with `grid-template-columns: repeat(var(--cols), minmax(0, 1fr))`; `--mobile-N` classes set `--cols` at the base, `--tablet-N` inside `@media (min-width: 768px)`, `--cols-N` inside `@media (min-width: 1024px)`, for N = 1..12; gap, padding, margin classes map to the spacing tokens; `.sparktype-color--*` backgrounds read `var(--sparktype-bg)` and `var(--sparktype-fg)` when the block has a colour class; `--wide` and `--full` follow the figure's pattern, `--full` with `.sparktype-columns__inner` limited to the wide measure.
- [ ] **Step 2:** Add gallery width rules.
- [ ] **Step 3:** Add a `## Card: Columns` section to `docs/THEME_SYSTEM.md` listing every class and variable a theme must define; update the gallery section for width.
- [ ] **Step 4:** Verify in the browser with a hand-written markdown page at three viewport sizes (`orca viewport`): 6 columns show 2 / 3 / 6.
- [ ] **Step 5:** Commit `feat(themes): columns and gallery width CSS`.

### Task 4: Editor card, settings and count change

**Files:** Create `cards/Columns.tsx`, `cards/columnsEdit.ts`; Modify `cards/constants.ts` (`NODE_NAMES.columns`), `cardRegistry.ts`, `src/globals.css`, `TipTapEditor.tsx` extension list; Test `cards/__tests__/columns.test.ts`, `cards/__tests__/columnsEdit.test.ts`.

**Interfaces:**
- Consumes: Task 1 contract; `usePalette` (Plan 1); `SettingsPanel`, `SegmentedSetting`, `ColorSetting`, `FIGURE_WIDTH_OPTIONS`.
- Produces:
  - Nodes `columns` (attrs: all `ColumnsSettings` fields; content `column+`) and `column` (content `block+`, isolating, `columns` is in group `columnsBlock`, not `block`, and `column`'s content is `block+`, so a columns card cannot nest; the slash menu and drop paths must still insert it at top level).
  - `setColumnCount(doc node, pos, count)` in `columnsEdit.ts`: `(tr: Transaction, pos: number, count: number) => Transaction` — raises by appending empty columns; lowers by moving removed columns' content, in order, to the end of the last kept column; clamps to 1..12; updates `count` attr.
  - Markdown: tokenizer reads `::::columns{…}` with `:::column` children (reuse `directives.ts` helpers); serializer picks the fence length as `max child fence + 1` (children containing deeper containers push it up); `count` is written from the child count.
  - Registry entry `columns`, title `Columns`, default count 3, replacing the `3 columns` entry.
  - Settings panel controls: count (1 to 12 stepper), mobile/tablet/wide count, gap, padding, margin (segmented over `SPACING_TOKENS`), background (`ColorSetting` from `usePalette` plus "none"), width (`FIGURE_WIDTH_OPTIONS`).
  - Editor CSS: grid driven by inline CSS variables from the settings; `.card-columns .column` has `border: 1px dashed` at low alpha (faint dotted outline: `border-style: dotted`); the editor shows the **wide** layout and the settings control previews of each size via a small preview toggle only if cheap, otherwise skip.

- [ ] **Step 1: Write failing tests (`columns.test.ts`):** markdown round-trip of the spec example returns identical text; a columns card holding a callout serializes with `::::` outside `:::` inside; `count="3"` with five children parses to five and reserializes with `count="5"`; defaults produce `::::columns` with no attribute block; legacy `<column_group>` parses to a `columns` node with `count` equal to its column count.
- [ ] **Step 2: Write failing tests (`columnsEdit.test.ts`):** 3 → 5 appends two empty columns; 5 → 2 puts the text of columns 3 to 5 into column 2, in order, nothing lost; 1 → 0 clamps to 1; 13 clamps to 12; one `undo` restores the 5-column doc.
- [ ] **Step 3:** Run both. Expected: FAIL.
- [ ] **Step 4:** Implement the nodes, helpers, registry entry, CSS. Replace the legacy `ColumnGroup` parse with an HTML-parse rule that produces the new node so old content loads as `columns`; keep the legacy `<column_group>` renderer branch untouched in `markdownPipeline.ts`.
- [ ] **Step 5:** Run `npx vitest run` and `npm run lint`. Expected: PASS.
- [ ] **Step 6:** Browser check at `#/sites/slash-menu-test-57a30f88/edit`: insert Columns, change count to 6, set 2/3/6, edit text in two columns, lower to 2 and confirm text kept, undo, save and reload, confirm the dotted outline and that the page publishes at the three sizes.
- [ ] **Step 7:** Commit `feat(editor): columns card with settings`.

### Task 5: Gallery width toggle

**Files:** Modify `cards/Gallery.tsx`, `cardHandlers/gallery.ts`, `globals.css`; Test `cards/__tests__/gallery.test.ts`, `renderer/__tests__/cardDirectives.test.ts`.

**Interfaces:**
- Consumes: `normalizeFigureWidth`, `FIGURE_WIDTH_OPTIONS`, `DEFAULT_FIGURE_WIDTH`.
- Produces: gallery node attr `width` (default `regular`); markdown `:::gallery{width="wide"}` (omitted when regular); rendered class `sparktype-gallery--wide|--full`; the gallery settings panel gets a width `SegmentedSetting`; editor class `card-gallery--wide|--full` mirrors `card-figure--*` in `globals.css`.

- [ ] **Step 1: Write failing tests:** round-trip `:::gallery{width="wide"}`; regular gallery serializes without the attribute (existing gallery tests stay green); renderer output has `sparktype-gallery--full`; `width="bogus"` normalizes to regular.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run tests. Expected: PASS. Check in the browser that a wide gallery breaks out of the text column in the editor.
- [ ] **Step 5:** Commit `feat(editor): gallery width toggle`.

### Task 6: Verification

- [ ] **Step 1:** `npx vitest run` and `npm run lint` pass; `npm run build` passes.
- [ ] **Step 2:** In the browser: a legacy `<column_group>` page publishes unchanged; after editing it saves as `:::columns`; a landing-page example (full-width coloured band with three feature columns each holding a heading, text and CTA) renders correctly at all three sizes; wide image, video, gallery and columns break out of the text column; full ones reach the window edge.
- [ ] **Step 3:** Report results to the user and ask whether they have questions about what was built.
