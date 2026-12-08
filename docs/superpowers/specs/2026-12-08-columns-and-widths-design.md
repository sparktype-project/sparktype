# Columns card, content widths and a theme palette

Status: draft for approval. Date: 2026-12-08.

## Intent and the why

Sparktype's editor now has cards (callout, CTA, gallery, figure, collection view). The owner wants
to build flexible landing pages (feature blocks, CTAs) and more interesting articles from them.
Two things block that today:

- The columns block is a fixed "3 columns" layout with no settings, written in an older
  `<column_group>` JSX form that does not match the other cards.
- Only image and video can switch between content, wide and full width. Gallery and columns
  cannot, so a layout cannot break out of the text column.

A third need came up while specifying this: the available colours should be set by the theme or
be custom, not a hard-coded list of nine names in the editor.

## Goals

1. **Columns card**: 1 to 12 equal columns. The author picks the count, then the number of
   columns shown at mobile, tablet and wide screen sizes. Example: 6 columns, 2 on mobile, 3 on
   tablet, 6 on wide.
2. **Editor feel**: each column has a faint dotted outline in the editor so the author can see
   where the columns are.
3. **Settings**: column count, per-screen-size counts, background colour, margin, padding, gap and
   width, all chosen from fixed sets (see Decisions).
4. **Width toggle**: content, wide or full for columns and gallery, matching image and video.
   Image and video already have it (`:::figure{width=…}`); the work is gallery and columns.
5. **Palette**: one colour palette, defined by the theme, extendable with custom colours per
   site, used by callout, CTA and columns.
6. Existing pages keep rendering: `<column_group>` content, the nine existing colour names, and
   existing figure and gallery directives.
7. Content stays markdown with `remark-directive` syntax. No inline styles or hex codes in saved
   content.

## Non-goals

- Unequal columns or per-column spans (a possible later addition; the format must not block it).
- Nested columns (a columns card inside a column). Other cards inside a column are allowed.
- Free-form pixel or hex values in the card settings. Custom colours live in the palette, not on
  the card.
- Per-column backgrounds or alignment in v1.
- Redesigning image or video width. It already works; only reuse its vocabulary.

## Anti-goals

- Pages that look different in the editor than when published.
- Saved markdown full of presentation detail (`gap="lg"` is fine, `style="gap:2rem"` is not).
- A second, different way to store width than the figure's `regular | wide | full`.

## Constraints

- **Themes ship compiled Tailwind v4 CSS.** `public/themes/*/styles.css` contains only utility
  classes that were used when it was built, so a card cannot emit arbitrary Tailwind classes at
  publish time (no `gap-8`, no `md:grid-cols-6`). Card styling is explicit CSS in the theme's
  appended `/* sparktype-<card>: begin/end */` blocks, as the existing cards do.
- **How colours reach a page today:** `theme.json` has an `appearanceSchema` (an RJSF form whose
  fields are CSS variables such as `--color-primary`). The owner's values are saved in
  `manifest.theme.config`, and `generateStyleOverrides` writes them into a
  `<style id="signum-style-overrides">:root{…}` block on every page. So site-chosen colours reach
  published pages without recompiling CSS.
- **Current card colours:** a fixed list in `cards/constants.ts` (`CALLOUT_COLORS`); the theme
  defines `--sparktype-callout-<name>-bg|fg|border` and `.sparktype-callout--<name>` rules; the
  editor swatches use fixed Tailwind classes, not the theme's colours.
- **Container directive fences:** a nested container needs a longer outer fence than its children
  (`::::` outside `:::`). Columns hold nested blocks, so the serializer must pick the fence from
  the nesting depth.
- Tests use vitest on Node 22. The renderer and the editor share one directive parser
  (`remarkSparktypeCards` and `cardHandlers`).

## Approaches considered

- **A. A new `:::columns` card, old format still readable (chosen in principle).** Registry card
  like callout and CTA. Stored as a directive; `<column_group>` pages still render and convert to
  the new form on first edit. Most new code, most consistent.
- **B. Extend the existing `<column_group>` tag with attributes.** Least code, but that format
  runs through the MDX path with special-case column handling and per-count generated CSS, and it
  stays the odd one out. Rejected.
- **C. As A, but responsive by container width (container queries).** Rejected: "2 on mobile, 3
  on tablet" means screen sizes, and container queries would make those labels depend on where
  the block sits.

The owner leaned to A and asked for the settings values to map to Tailwind tokens. Because themes
ship compiled CSS, this design maps the token *values* (spacing scale, breakpoints) into the
theme's explicit card CSS, not Tailwind class names. That is the builder-facing reading of that
request and is flagged under "Calls made".

## Decisions

### Columns card format

```markdown
::::columns{count="6" tablet="3" mobile="2" gap="lg" padding="md" margin="md" bg="blue" width="wide"}
:::column
First column content (any blocks, no nested columns).
:::
:::column
Second column.
:::
::::
```

- One `:::column` container per column; the number of columns equals `count`.
- Defaults are omitted from the stored markdown, as with other cards.
- `count` 1 to 12. `tablet` and `mobile` are 1 to 12 and are clamped to `count` when read.
- `width` is `regular | wide | full`, the same tokens as `FIGURE_WIDTHS`.

### Fixed value sets, mapped to Tailwind token values

- **Breakpoints** (Tailwind's `md` and `lg`): mobile is below 768px, tablet is 768px to below
  1024px, wide is 1024px and up.
- **Spacing** for gap, padding and margin: `none` 0, `sm` 0.5rem (Tailwind 2), `md` 1rem (4),
  `lg` 2rem (8), `xl` 4rem (16). Margin is the space above and below the block; padding is on all
  sides inside the block.
- **Background**: a palette colour name (see Palette), or none.
- The theme CSS owns these values, so a theme can restyle spacing without touching content.

### Width toggle

- Columns and gallery gain `width` with the figure's tokens, `regular | wide | full`, omitted when
  `regular`. Gallery is `:::gallery{width="wide"}`. Image and video keep `:::figure{width=…}`.
- The editor toggle reuses the figure's width control and class vocabulary (`card-<x>--wide`,
  `--full`). The published classes follow the existing `sparktype-figure--wide|full` pattern.
- `full` is edge to edge of the browser window (the existing figure rule is `100vw` with negative
  margins). For columns, the background spans the full width and the column content stays within
  the wide measure, so a landing-page band does not run text to the screen edge.

### Palette

- **Theme-defined:** `theme.json` gains a `palette` array of `{ name, label, bg, fg, border }`.
  Each built-in theme ships the nine current names (white, grey, blue, green, yellow, red, pink,
  purple, accent) so existing callouts and CTAs are unchanged.
- **Custom:** a site can override a theme colour's values or add new ones. Stored on the site in
  `manifest.theme` (a new `palette` list, keyed by `name`). A name that matches a theme colour
  overrides it; a new name is a custom colour.
- **Resolved palette** = theme palette merged with the site's entries. The editor card pickers
  list the resolved palette, with swatches painted from the real values (inline styles are fine in
  the editor only).
- **Stored in content** as the colour name (`color="blue"`, `bg="brand"`), never a hex value.
- **Published CSS:** the build extends the style-overrides block to emit one generic rule per
  resolved colour, for example `.sparktype-color--brand{--sparktype-bg:…;--sparktype-fg:…;
  --sparktype-border:…}`. Card CSS (callout, CTA, columns) reads those three variables. This is
  why custom colours work without recompiling the theme.
- **Unknown name** (colour removed from the palette): the card renders with its default styling
  and no error.
- Owner-facing editing of the palette: lives in the existing theme appearance settings.

### Editor

- The editor renders `:::columns` as a CSS grid driven by the same count and spacing values. The
  settings control the editor's own preview, so the author sees the wide layout. The responsive
  counts are previewed through the settings (not by resizing the editor).
- Each column shows a faint dotted outline, in the editor only.
- Settings use the existing card settings pattern (the panel shown under a selected card), with
  the same width control as image and video.
- The slash menu's "3 columns" entry becomes "Columns", inserting a default (count 3).

### Changing the column count

- The `:::column` children are authoritative; `count` is written for readability. When they
  disagree on read (for example `count="3"` with five children), the renderer shows the children
  that exist and the editor repairs `count` to the child count, clamped to 1 to 12. Extra children
  beyond 12 are merged into the 12th column.
- Raising the count in the editor appends empty columns.
- Lowering the count never deletes content. The content of the removed columns is appended, in
  order, to the last column that is kept. This is a single undoable transaction.

### Palette details

- **Fallback:** a theme without a `palette` (older or imported site copies of a theme) falls back
  to a built-in default palette in code, the current nine names, so existing `color="blue"`
  content never loses its colour. `CALLOUT_COLORS` becomes that fallback and is no longer the
  editor's list of choices.
- **Custom colour inputs:** the owner picks one colour (the background). The text colour is chosen
  automatically for readable contrast (a WCAG contrast check against black and white) and the
  border is derived from the background. Entering text and border colours by hand is out of scope
  for v1.
- **Names:** a custom colour's name is a lowercase slug (a to z, 0 to 9, hyphen), because it
  becomes the class `sparktype-color--<name>`. A name that matches a theme colour overrides that
  colour's values; this is how an owner restyles a theme colour.
- **Theme change:** the site's palette entries persist across a theme switch. An entry that
  matches a colour name in the new theme still overrides it; one that does not match becomes a
  plain custom colour.

### What a background does

- A columns background sets the block's `background-color` and its text colour (`fg`), so text
  stays readable on dark colours. The palette's border colour is not used by columns.
- Cards placed inside a column keep their own backgrounds and text colours.

### Compatibility

- `<column_group>` / `<column>` content keeps rendering. When opened in the editor it loads as a
  columns card with `count` equal to its number of columns (extras merged into the 12th, as
  above) and default settings, and saves in the new directive form.
- Published output for an unedited legacy page stays identical: the legacy renderer branch and
  its per-count CSS remain until a later cleanup. Only pages saved from the editor switch to the
  new form.

## Left to the builder

- Exact fence-length computation for nested containers.
- Default responsive counts when `tablet` and `mobile` are not set (the author's example is 6
  columns showing 2, 3, 6).
- CSS details for the three breakpoints and the `full` band, in both built-in themes
  (`sparksite`, `sparkdocs`), and the matching `docs/THEME_SYSTEM.md` sections.
- The palette editor's layout in the theme appearance settings.
- Test coverage and the migration of the legacy render path.

## Calls made (not decided by the owner)

- Settings live in the existing inline card settings panel, not a modal dialog.
- Spacing scale values and the breakpoint cut-offs above.
- No nested columns in v1.
- Defaults for responsive counts (mobile 1, tablet 2, wide equal to count) until the owner sets
  them.
- `full` columns constrain their inner content to the wide measure.
- Custom colours are stored on the site's theme settings and emitted at build, not written into
  theme files.
- Lowering the column count merges removed columns' content into the last kept column; `count` is
  repaired from the children on read.
- Themes without a `palette` fall back to the built-in nine colours in code.
- Custom colours take one input (the background); text colour is chosen for contrast and the
  border is derived; names are lowercase slugs.
- Columns backgrounds set the text colour too; unedited legacy `<column_group>` pages publish
  unchanged.
- Site palette entries persist across a theme switch.
