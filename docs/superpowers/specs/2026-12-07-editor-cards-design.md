# Editor upgrade: Koenig-style cards and menus on TipTap

Status: draft for approval. No code has been written.
Date: 2026-12-07

## Intent

Make the TipTap editor feel like Ghost's Koenig editor (slash menu, selection toolbar, media and content cards, drag to reorder) without a rewrite and without changing how content is stored. Content stays markdown files. New cards serialize to `remark-directive` syntax, which `::collection_view{}` already uses and the render pipeline already parses.

Why: the TipTap migration (from Plate) dropped most of the editing affordances Plate had. Writers get a bare toolbar of letter buttons, a flat slash menu, images with no caption or width, no block reordering, and no callout, gallery or CTA.

## Scope

Requested by Matt:

1. Slash menu (plus a "+" button)
2. Selection ("highlight") menu
3. Image card
4. Gallery card
5. Callout card
6. CTA card
7. Video card
8. Collection view card
9. Drag to reorder blocks

## Goals

- Every card round-trips: markdown, editor, markdown, with no loss.
- Every card renders identically in the editor, the in-app viewer, and the published site.
- Existing content opens unchanged. Plain `![alt](src)`, `<column_group>`, `<video>` and `::collection_view{}` all keep working.
- Koenig's interaction patterns are copied where they help (listed per feature below). Koenig's code is not imported.

## Non-goals

- Replacing TipTap, switching to Lexical, or storing JSON.
- Ghost-specific cards: signup, paywall, product, email-only, Transistor, snippets, visibility rules, member/email features.
- Rich-text captions in v1 (captions are plain text, see call 4).
- Real-time collaboration, AI features, nested editors.

## Anti-goals (failure even if it technically works)

- A card that displays in the editor but not on the published site.
- A file that changes meaning when opened and re-saved without edits.
- A new dependency that forces a TipTap major bump or breaks the web build.

## Constraints and facts found

- TipTap core and react are `^3.32.0`. All `@tiptap/*` packages must stay on the same minor version. The registry's latest is 3.35.2.
- Licences checked on the npm registry on 2026-12-07: `@tiptap/extension-drag-handle`, `-drag-handle-react`, `-details`, `-highlight` and `-node-range` are all MIT, published under the public `@tiptap/` scope. Tiptap's docs pages still say "Pro" for drag handle. The package metadata says otherwise, so the install step must confirm `npm install` works with no auth token.
- Koenig (`TryGhost/Koenig`) is MIT. It is Lexical-based and is read here for patterns only.
- Sparktype's sanitiser (`src/core/services/renderer/sanitize.ts`) already allows `div`, `aside`, `figure`, `figcaption`, `details`, `summary`, `button`, `a`, and the `class`, `style` and `data-*` attributes. No allow-list change should be needed. Tests must prove it.
- `markdownPipeline.ts` runs `remarkDirective` then `remarkMdx`. Image URLs are rewritten before `remarkRehype`. The pipeline's own comment says that order is load-bearing.
- `Underline` and `TextAlign` are enabled in the editor, but markdown has no syntax for them. They are probably lost on save. To be confirmed in the spike. If so, remove both.

## Approaches considered

1. **Extend the current editor (chosen).** Add custom TipTap nodes using the pattern `CollectionView` and `Columns` already use. Costs per card: a node, a markdown tokenizer and serializer, a node view, a render step in the pipeline. Keeps all existing nodes and tests.
2. **Adopt BlockNote or Novel.** BlockNote has its own block model and JSON storage, which is the rewrite we are avoiding. Novel adds nothing we don't already have.
3. **Embed Koenig.** Lexical, JSON storage, coupled to Ghost APIs. Same cost as a rewrite, plus a markdown converter for every card.

Matt chose approach 1 (and the directive syntax) in conversation.

## Architecture (shared by all cards)

New folder `src/components/editor/tiptap/cards/`.

- **`CardView`** (Koenig's `CardWrapper` and `CardContext`). A node-view wrapper that provides: selected and editing state, a floating card toolbar above the card, an optional settings panel below it when selected, a drag handle target, and a click-to-select overlay on read-only/static content. TipTap node views host editable content directly with `NodeViewContent`, so Koenig's nested editors are not needed.
- **`CardToolbar`** and **`SettingsPanel`** primitives (Koenig's `ToolbarMenu`, `SettingsPanel`, `ToggleSetting`, `ColorOptionSetting`, segmented layout buttons). Built from the existing shadcn `Popover`, `Button`, `Switch`.
- **`directives.ts`**: a shared tokenizer factory for container directives (`:::name{attrs}` ... `:::`) and leaf directives (`::name{attrs}`). Reuses `serializeDirectiveAttributes` from `helpers.ts`. Container parsing must support nested markdown children.
- **`cardRegistry.ts`**: one list of cards (name, icon, group, description, keywords, insert command). The slash menu, "+" menu and docs read from it, so adding a card is one entry.

## Directive syntax

| Card | Markdown |
|------|----------|
| Image (plain) | `![alt](src "title")` unchanged. Emitted whenever width, caption and link are all default. |
| Image (card) | `:::figure{width="wide" href="https://..."}` then `![alt](src)` then the caption line, then `:::` |
| Video | existing `<video ...>` markup, wrapped in `:::figure{width="wide"}` when it has a caption or non-default width; `loop` stays on the `<video>` element (`loop` plus `data-sparktype-loop="true"`) |
| Gallery | `:::gallery` then 1 to 9 `![alt](src "caption")` lines, then an optional shared gallery-level caption line, then `:::` |
| Callout | `:::callout{color="blue" emoji="💡"}` then one paragraph of inline markdown, then `:::`; `emoji="none"` stores "no emoji" |
| CTA | `:::cta{layout="immersive" align="center" color="grey" button="Get started" href="/signup" target="_blank" buttoncolor="dark" image="assets/images/hero.jpg"}` then body paragraph(s), then `:::` |
| Collection view | `::collection_view{...}` unchanged |

Rules: attribute names are lower-case, except the legacy camelCase `collection_view` attributes (`displayType`, `maxItems`, `sortBy`, `sortOrder`, `tagFilters`); defaults are omitted from output so files stay clean. A `"` in an attribute value is written as `&quot;` and a bare `&` as `&amp;`, because micromark's directive grammar has no backslash escaping inside quoted values. Unknown attributes are not preserved on round-trip: only each card's known attribute set is read back.

## Feature specs

### 1. Slash menu and "+" button (Koenig: `SlashCardMenuPlugin`, `CardMenu`, `PlusMenu`)

- Items grouped under headings: Text, Media, Cards, Layout, Embeds. Each shows an icon, a title and a one-line description.
- Type to filter on title and keywords. No match closes the menu after a space.
- Arrow keys, Enter and Escape work. Selection scrolls into view. Menu flips above the line when there is no room below (existing `slashMenuPosition.ts`).
- Command parameters (Koenig pattern): `/image https://...`, `/video https://...` and `/embed https://...` insert directly from the URL. Upload variants stay as separate entries.
- A "+" button appears on empty paragraphs and in the drag-handle gutter and opens the same menu.
- Replaces the duplicated default list in `SlashCommands.tsx` and the second list in `TipTapEditor.tsx` with the registry.

### 2. Selection menu (Koenig: `FloatingFormatToolbar`, `FormatToolbar`, `LinkActionToolbarWithSearch`)

- Icon buttons with tooltips: Bold, Italic, Link, H2, H3, Quote, Code. Heading buttons toggle back to a paragraph on a second click.
- Appears only after the mouse has moved more than 5px and been released, so it doesn't jitter or flash while selecting (Koenig's mouse threshold).
- Link button swaps the toolbar for an inline URL field. Typing searches the site's own pages and shows results (title and path). Enter accepts a typed URL. Existing link shows Open, Edit, Remove.
- Never shows in code blocks or on card node selections.
- Underline, strike and text alignment buttons are removed. Markdown cannot store underline or alignment.
- Replaces the modal link dialog for links. The URL dialog stays for image and video by URL.

### 3. Image card (Koenig: `ImageCard`, `ImageNodeComponent`)

- Floating toolbar: width (regular, wide, full), alt text, link, replace, remove.
- Caption line under the image, editable in place, plain text.
- Placeholder state with Upload and "Paste URL" while empty. Upload progress shows on the card.
- Keeps the current `imageRef` and image service display-URL logic in `SparktypeImage`.
- Serialization: plain `![](...)` when width is regular and there is no caption or link, otherwise `:::figure`.

### 4. Gallery card (Koenig: `GalleryCard`, `GalleryNode`)

- 2 to 9 images (Koenig's `MAX_IMAGES = 9`), laid out in rows of at most 3 (`recalculateImageRows`).
- Add images by upload, drop or paste. Reorder by dragging within the card. Delete a single image from its hover button. Per-image alt text.
- Previews show immediately from local object URLs while uploads run (Koenig does this).
- Rows are computed at render time from image order and dimensions, not stored.

### 5. Callout card (Koenig: `CalloutCard`)

- Colored box with an optional emoji button and one editable paragraph of inline text.
- Settings panel: emoji toggle and picker, background color swatches (Koenig's white, grey, blue, green, yellow, red, pink, purple, accent).
- Colors are named tokens, not hex, so themes can restyle them. Output uses classes, not inline style.

### 6. CTA card (Koenig: `CallToActionCard`)

Reduced from Koenig. Kept: layout (minimal or immersive), alignment, background color, body text, button text, button URL, link target (same tab or new tab), button color. Dropped: sponsor label, dividers, visibility, member and email options. Matt confirmed URL and target are the extra fields needed.

Syntax gains a `target` attribute: `:::cta{... button="Get started" href="/signup" target="_blank"}`. Default is same tab and is omitted. External targets render with `rel="noopener noreferrer"`.

- Optional image uses the existing image service.
- Settings panel as for callout.

### 7. Video card (Koenig: `VideoCard`)

- Same card chrome and width toolbar as image. Adds caption and loop.
- Keeps the existing upload, provider (Cloudinary), URL and embed paths in `SparktypeVideo` and `MediaEmbed`.
- Custom thumbnail is out of scope for v1.

### 8. Collection view card

- Replace the settings dialog with the inline settings panel shown when the card is selected. Same fields as today.
- Syntax and renderer are unchanged.

### 9. Drag to reorder

- Use `@tiptap/extension-drag-handle-react` (MIT, per the licence check above). A grip appears in the left gutter next to the hovered top-level block, with the "+" button beside it.
- Works for paragraphs, headings, lists, tables, and every card. A drop indicator shows the target. Nested drag (inside columns and lists) is not in v1.
- Keyboard alternative: Alt+Up and Alt+Down move the current block. The gallery's inner image reordering is separate and lives in the card.

## Render pipeline changes

In `markdownPipeline.ts`:

- Handle container directives `figure`, `gallery`, `callout` and `cta`. Map them to hast with `data.hName` and `data.hProperties` so `remarkRehype` emits the HTML, with no placeholder-then-replace step (only collection view needs that).
- Output classes use a `sparktype-` prefix, for example `sparktype-callout sparktype-callout--blue`, `sparktype-figure--wide`, `sparktype-gallery-row`.
- Directive processing must leave the image nodes inside `figure` and `gallery` as mdast images, so the existing image URL rewriting still applies.
- Check video MDX elements nested inside `figure` survive the existing HTML-preserving step.
- The in-app viewer (`features/viewer/components/MarkdownRenderer.tsx`) also mentions directives. It needs the same handling, or it must be routed through the same pipeline.

CSS (decided by Matt): card styles come from the theme, not core. Core defines the HTML and class contract (the `sparktype-*` classes above, documented in `docs/THEME_SYSTEM.md`), and each theme styles them. Consequences:

- Every built-in theme needs card styles added in phases 2 and 3, or cards render unstyled on the published site.
- Imported third-party themes won't style cards until updated. Cards must degrade to readable plain content with no CSS (a callout is still a visible block of text, a gallery is still a list of images).
- The editor styles its own card chrome separately (in `globals.css`), so editing looks right whatever the theme does.

## Phasing

0. **Spike (gate).** Prove three risky things before building: (a) a container directive with nested markdown content round-trips through `@tiptap/markdown`; (b) a `:::callout` renders correctly through the pipeline to sanitised HTML; (c) the drag handle installs with no token and works with the current node views. Also confirm whether Underline and TextAlign lose data.
1. **Shared infrastructure and menus.** Card infrastructure, registry, slash and "+" menu, selection menu with page search, drag handle, removal of unsupported marks.
2. **Media cards.** Image card, video card, gallery card, with renderer and CSS.
3. **Content cards.** Callout, CTA.
4. **Collection view settings panel.**

Each phase ships on its own, with tests: markdown round-trip tests (as in `__tests__/markdown.test.ts`), renderer integration tests, and component tests for menus.

## Risks

- **Container directive parsing in `@tiptap/markdown`.** Current custom tokenizers are leaf-only or HTML-tag based. This is the biggest unknown, and the spike exists for it. Fallback: cards with only inline content store it in a single attribute or line.
- **Version drift.** New TipTap packages must match the installed minor.
- **Two render paths** (build pipeline and in-app viewer) can drift. One shared directive module should serve both.
- **Theme styling.** Cards look wrong in themes that haven't been updated. Mitigation: a documented class contract, updated built-in themes, and cards that stay readable with no CSS.

## Calls I made (change any)

1. Callout holds one paragraph of inline text, as Koenig does. Not multi-block.
2. `:::figure` is the one wrapper for image, video and embed captions and widths, and plain `![]()` is kept for default images.
3. Gallery per-image caption goes in the markdown image title.
4. Captions are plain text in v1.
5. CTA is reduced to the fields listed above.
6. Underline and text alignment are removed from the editor.
7. Nested drag (columns, lists) is out of v1.
8. Alt+Up and Alt+Down move blocks as a keyboard fallback.

## Decisions from Matt

1. CTA extra fields: URL and target. Nothing else.
2. Card CSS comes from the theme.
3. Gallery limit of 9 images (3 per row) is fine for now. Keep it a single constant so it is easy to change.

No open questions remain.

## As built

The following records how the shipped implementation differs from, or pins down, the draft above. It was verified against the code on branch `MattKevan/editor-cards-final` after Tasks 1-15.

- **Directive attribute escaping.** `serializeDirectiveAttrs` writes `"` as `&quot;` and a bare `&` as `&amp;`; `parseDirectiveAttrs` decodes both. This is required: `micromark-extension-directive` has no escape handling inside a quoted value, so `\"` ends the value and the whole directive stops parsing. Backslashes are doubled (`\\`) and decoded on the editor side; braces stay literal because values are always quoted. On the render side micromark does not unescape `\\`, so an attribute value containing a literal backslash reads back doubled in a render handler; card attributes are tokens, short captions and URLs, so this was accepted for v1.
- **Callout with no emoji.** The default emoji is 💡 and is omitted from output. "No emoji" is stored as `emoji="none"`, not `emoji=""`, because the shared serializer omits empty values by contract. A legacy `emoji=""` still reads as no emoji.
- **CTA attribute names.** The stored attributes are `layout`, `align`, `color`, `button`, `href`, `target`, `buttoncolor` (`accent` | `dark` | `light`) and `image` (a stored image URL). `imageRef` is editor-only and never written. Defaults are omitted, so the canonical fully-configured form is the one in the table above.
- **Gallery caption.** A gallery has one shared, gallery-level caption, stored as the trailing line after the last image. Per-image captions are the markdown image titles. Rows are computed at render time; nothing about row layout is stored. A gallery holds one to nine images and an empty gallery serializes to an empty string.
- **Video and embed.** Both reuse `:::figure` for width and caption. `loop` is not a figure attribute: it is emitted on the `<video>` element as both `loop` and `data-sparktype-loop="true"`.
- **Render-handler registration.** `src/core/services/renderer/cardHandlers/index.ts` exports the `CARD_RENDER_HANDLERS` record; `cardDirectives.ts` seeds its handler map from that record. That file is the single place to register a card render handler, and the build pipeline and in-app viewer both run the same plugin, so they cannot drift.
- **Editor registration.** `getCardExtensions(opts)` in `src/components/editor/tiptap/cards/index.ts` returns `Extensions`; `TipTapEditor` calls it once. Adding a card is one entry there plus one registry entry for the menus.
- **Collection view is unchanged.** It keeps the legacy `::collection_view{...}` camelCase syntax and the `data-collection-directive` placeholder stage; card handlers never touch it.
- **Only known attributes round-trip.** Each card reads its own attribute set; unknown attributes are dropped when the page is saved, rather than preserved.
