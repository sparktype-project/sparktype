# Editor Cards and Menus Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Give the TipTap editor Koenig-style slash/selection menus, drag to reorder, and image, gallery, callout, CTA, video and collection-view cards, stored as `remark-directive` markdown.

**Architecture:** Cards are custom TipTap nodes sharing a `CardView` node-view wrapper, a card registry, and a container/leaf directive tokenizer factory. A shared remark plugin turns the directives into HTML in both the build pipeline and the in-app viewer. Themes own card CSS.

**Tech Stack:** TipTap 3 (`@tiptap/*`, all on one minor version), React 19, `@tiptap/markdown`, remark-directive, vitest, Tailwind/shadcn.

**Spec:** `docs/superpowers/specs/2026-12-07-editor-cards-design.md` (read it first; this plan only records decisions the spec leaves open).

## Global Constraints

- Tests run with `npx vitest run <path>` (vitest 4). CLAUDE.md says Jest; that is out of date.
- All `@tiptap/*` packages must resolve to the same minor version (installed core/react are `^3.32.0`; registry latest is 3.35.2).
- Markdown storage only. No JSON, no Lexical, no Koenig imports. Koenig is read for patterns.
- Plain images (`![alt](src "title")`), `<column_group>`, `<video>` and `::collection_view{}` must keep parsing, and re-saving untouched content must give identical markdown.
- Directive attribute names are lower-case. Defaults are omitted from output.
- Image width values: `regular`, `wide`, `full` (default `regular`). Callout colors: `white grey blue green yellow red pink purple accent` (default `green`). CTA layout: `minimal` or `immersive`. CTA `target` default is same tab and is omitted; external targets render with `rel="noopener noreferrer"`.
- Gallery: `GALLERY_MAX_IMAGES = 9`, `GALLERY_MAX_PER_ROW = 3`, one constant each, in `cards/constants.ts`.
- Rendered HTML uses the `sparktype-` class prefix. No inline `style` for card colors. No sanitiser allow-list change unless a test proves one is needed.
- Card CSS comes from themes (`public/themes/sparksite/styles.css`, `public/themes/sparkdocs/styles.css`). Cards must stay readable with no CSS. Editor chrome is styled in `src/globals.css`.
- Captions are plain text in v1. Underline and text alignment are removed from the editor.
- Verify before each commit: `npx vitest run` (affected files), `npm run lint`. Before finishing a phase: `npm run build:web`.
- Commits: conventional style (`feat(editor): ...`), ending with the attribution line from the session reminder.

## Review Focus

Inputs the spec implies but no feature task exercises on its own. Each has a pinning test in the owning task.

1. Opening and re-saving old content (plain image, `<column_group>`, `::collection_view`, video) must give byte-identical markdown. Pinned in Task 3 and Task 15.
2. An unclosed `:::callout`, or an unknown `:::foo`, must not swallow the rest of the document; it stays plain text. Pinned in Task 3.
3. Quotes, braces, backslashes, emoji and non-ASCII in alt text, captions and button text must round-trip. Pinned in Task 3.
4. Degenerate cards: an empty gallery emits nothing, a one-image gallery still round-trips, an empty callout keeps its directive, a CTA with no URL renders a non-link button. Pinned in Tasks 11, 12, 13.
5. `javascript:` and `data:` URLs in CTA `href` and figure `href` are rejected in the editor and stripped on render. Pinned in Tasks 9 and 13.

## File Structure

New, under `src/components/editor/tiptap/cards/`:

- `constants.ts`: card names, widths, colors, gallery limits.
- `directives.ts`: container and leaf directive tokenizer/serializer factory.
- `cardRegistry.ts`: card list (title, group, description, keywords, icon, insert) read by slash and "+" menus.
- `index.ts`: `getCardExtensions(options): Extension[]` so `TipTapEditor.tsx` takes one line per card.
- `CardView.tsx`, `CardToolbar.tsx`, `SettingsPanel.tsx`: shared node-view chrome and settings controls.
- `linkSearch.ts`: pure page search for links.
- `Figure.ts` (width/caption/href serialization helpers), `Gallery.tsx`, `Callout.tsx`, `CallToAction.tsx`: nodes.

New menus: `menus/SelectionToolbar.tsx`, `menus/BlockHandle.tsx`, `menus/useSelectionGate.ts`, `extensions/MoveBlock.ts`.

New render side: `src/core/services/renderer/cardDirectives.ts` (shared remark plugin).

Modified: `TipTapEditor.tsx`, `SlashCommands.tsx`, `SparktypeImage.tsx`, `SparktypeVideo.tsx`, `CollectionView.tsx`, `markdownPipeline.ts`, `MarkdownRenderer.tsx`, `constants.ts`, `src/globals.css`, both built-in theme stylesheets, `docs/THEME_SYSTEM.md`.

## Parallelisation (for fan-out)

- Sequential gate: Tasks 1, 2, 3.
- After Task 3: Tasks 4-6 (menus), Task 7 and 8 (infrastructure) can run in parallel.
- After Tasks 3, 7 and 8: Tasks 9-14 (cards) can run in parallel, one worktree each.
- Task 15 runs last.
- Shared files that will conflict if cards are built in parallel: `TipTapEditor.tsx`, `markdownPipeline.ts`, `src/globals.css`, both theme stylesheets. Task 7 and 8 create the registration points (`getCardExtensions`, `cardHandlers`) so each card task adds one entry. Theme CSS goes in per-card marked sections.

---

## Phase 0: Gate

### Task 1: Dependencies and licence check

**Files:**
- Modify: `package.json`, `package-lock.json`
- Create: `docs/superpowers/specs/2026-12-07-spike-results.md`

**Interfaces:**
- Produces: `@tiptap/extension-drag-handle` and `@tiptap/extension-drag-handle-react` installed at the same minor as `@tiptap/core`; `@tiptap/extension-highlight` is not needed.

- [ ] **Step 1:** Bump every `@tiptap/*` dependency to the same version (`^3.35.2`) and add `@tiptap/extension-drag-handle`, `@tiptap/extension-drag-handle-react`. Install with no auth token and no `.npmrc` registry override.
- [ ] **Step 2:** Run `npm ls @tiptap/core @tiptap/pm @tiptap/extension-drag-handle`. Expected: one version of each, no `invalid` or `UNMET`.
- [ ] **Step 3:** Run `npx vitest run src/components/editor/tiptap` and `npm run build:web`. Expected: pass (existing tests unchanged).
- [ ] **Step 4:** Record in the spike results file: installed versions, licence field from `npm view`, and whether install needed any token.
- [ ] **Step 5:** Commit `chore(deps): align tiptap to 3.35 and add drag handle`.

### Task 2: Prove and remove Underline/TextAlign data loss

**Files:**
- Modify: `src/components/editor/tiptap/__tests__/markdown.test.ts`, `TipTapEditor.tsx`, `package.json`
- Test: same markdown test file

- [ ] **Step 1: Write the failing test** `underline and text alignment do not survive markdown, so the editor does not offer them`: build the editor from `getEditorExtensions` (extract the extension list in `TipTapEditor.tsx` into an exported `getEditorExtensions(opts)` if not already testable), assert `editor.extensionManager.extensions.map(e => e.name)` contains neither `underline` nor `textAlign`.
- [ ] **Step 2:** Run it. Expected: FAIL.
- [ ] **Step 3:** Remove `Underline` and `TextAlign` from the extension list, delete the "U" bubble-menu button, remove the two packages from `package.json`, and adjust the test helper's own extension list.
- [ ] **Step 4:** Run `npx vitest run src/components/editor/tiptap`. Expected: PASS.
- [ ] **Step 5:** Append to the spike results: whether either mark used to lose data (create a doc with underline, `getMarkdown()`, record output). Commit `refactor(editor): drop underline and text align, markdown cannot store them`.

### Task 3: Directive tokenizer factory (the spike gate)

**Files:**
- Create: `src/components/editor/tiptap/cards/directives.ts`
- Test: `src/components/editor/tiptap/cards/__tests__/directives.test.ts`

**Interfaces:**
- Produces:
  - `parseDirectiveAttrs(raw: string): Record<string, string>` and `serializeDirectiveAttrs(attrs: Record<string, string | number | boolean | undefined>): string` (wrap the existing `parseDirectiveAttributes` / `serializeDirectiveAttributes` in `helpers.ts`; add proper escaping of `"`, `\`, `{`, `}`; omit `undefined`, empty strings and `false`).
  - `createContainerDirective(name: string): { markdownTokenName: string; markdownTokenizer: MarkdownTokenizerSpec; tokenFor(...) }`: tokenizes `:::name{attrs}` ... `:::` at block level, fence length N matching a closer of the same length N (so `::::` outer / `:::` inner nests), body re-lexed as block tokens.
  - `renderContainerDirective(name: string, attrs: Record<string, ...>, bodyMarkdown: string, fence?: number): string` and `renderLeafDirective(name: string, attrs): string`.
- Consumes: `helpers.parseChildren` from `@tiptap/markdown` parse helpers (confirm the exact helper name in the installed type definitions; if there is no child-parsing helper, report and stop: this is the spike's failure condition).

- [ ] **Step 1: Write the failing tests** (build a throwaway `Callout`-like test node in the test file using the factory, in an Editor with `StarterKit`, `Markdown`):
  - `parses a container directive with nested markdown children` (body has a paragraph with `**bold**` and a bullet list; assert node tree).
  - `round-trips a container directive byte-for-byte` (assert `editor.getMarkdown()` equals the input).
  - `nests containers using a longer outer fence` (`::::columns` outer, `:::callout` inner).
  - `unclosed container directive stays plain text and does not swallow later blocks` (assert following paragraph and heading still parse).
  - `unknown directive name is left as a paragraph`.
  - `attribute values with quotes, braces, backslashes, emoji and unicode round-trip` (`title="He said \"hi\" {x}"`, `emoji="💡"`, `alt="café 日本"`).
  - `serializeDirectiveAttrs omits undefined, empty and false`.
  - `existing content is unchanged`: fixtures of a plain image line, a `<column_group>` block, and a `::collection_view{...}` line load and re-save identically with the real extensions.
- [ ] **Step 2:** Run `npx vitest run src/components/editor/tiptap/cards/__tests__/directives.test.ts`. Expected: FAIL (module missing).
- [ ] **Step 3:** Implement the module per Interfaces. Approach: tokenizer's `start` finds `^:{3,}name`, `tokenize` scans lines counting fence length and matching closer; body goes through the lexer's block tokenizer so children carry tokens.
- [ ] **Step 4:** Run the tests. Expected: all PASS.
- [ ] **Step 5:** **Gate:** if the nested-children or nested-fence tests cannot pass with `@tiptap/markdown`'s extension API, stop, record the failure and the fallback (inline-only content in one line) in the spike results, and ask Matt before continuing. Otherwise append "gate passed" to the results file.
- [ ] **Step 6:** Commit `feat(editor): add directive tokenizer factory`.

---

## Phase 1: Infrastructure and menus

### Task 4: Card registry and slash menu

**Files:**
- Create: `cards/cardRegistry.ts`, `cards/constants.ts`
- Modify: `extensions/SlashCommands.tsx`, `TipTapEditor.tsx`
- Test: `cards/__tests__/cardRegistry.test.ts`, `extensions/__tests__/SlashCommands.test.tsx`

**Interfaces:**
- Produces:
  - `type CardGroup = 'text' | 'media' | 'cards' | 'layout' | 'embeds'`
  - `interface CardDefinition { id: string; title: string; description: string; group: CardGroup; keywords: string[]; icon: React.ReactNode; insert: (ctx: { editor: Editor; range: Range; param?: string }) => void; acceptsParam?: boolean }`
  - `registerCard(def: CardDefinition): void`, `getCards(): CardDefinition[]`
  - `parseSlashQuery(query: string): { command: string; param?: string }` (splits at the first space)
  - `filterCards(cards: CardDefinition[], query: string): CardDefinition[]` (matches title and keywords, case-insensitive, stable order)
  - `groupCards(cards): Array<{ group: CardGroup; label: string; items: CardDefinition[] }>`

- [ ] **Step 1: Write failing tests:** `parseSlashQuery('image https://x.com/a.png')` returns `{command:'image', param:'https://x.com/a.png'}`; `filterCards` matches on keyword and ignores case; `groupCards` orders groups text, media, cards, layout, embeds and drops empty ones; slash menu renders group headings and descriptions; typing a no-match query then a space closes the menu; `/image <url>` calls the card's `insert` with `param`.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement the registry. Move the existing default items (text, headings, lists, quote, code, divider, table, collection view, columns, image, video) into registry entries; delete the duplicate lists in `SlashCommands.tsx` and `TipTapEditor.tsx` so both read `getCards()`. Menu shows group headings and one-line descriptions, keeps current positioning (`slashMenuPosition.ts`) and keyboard behaviour.
- [ ] **Step 4:** Run the tests plus the existing `SlashCommands`/`TipTapEditor` tests. Expected: PASS.
- [ ] **Step 5:** Commit `feat(editor): grouped slash menu from a card registry`.

### Task 5: Block handle, "+" button, drag to reorder, keyboard move

**Files:**
- Create: `menus/BlockHandle.tsx`, `extensions/MoveBlock.ts`
- Modify: `TipTapEditor.tsx`, `src/globals.css`
- Test: `extensions/__tests__/MoveBlock.test.ts`, `menus/__tests__/BlockHandle.test.tsx`

**Interfaces:**
- Consumes: `getCards()`, slash menu open command from Task 4 (`editor.commands.openSlashMenu(pos?: number)`; add this command in Task 4's `SlashCommands` if missing).
- Produces: `MoveBlock` extension with commands `moveBlockUp()` and `moveBlockDown()`, bound to `Alt-ArrowUp` and `Alt-ArrowDown`; `<BlockHandle editor />` rendering `@tiptap/extension-drag-handle-react`'s `DragHandle` with a grip and a "+" button.

- [ ] **Step 1: Write failing tests:** `moveBlockDown swaps the current top-level block with the next` and `moveBlockUp at the first block is a no-op that returns false`; moves work on a heading, a list, a table, and a `collectionView` card; `BlockHandle renders a grip and a plus button`; clicking plus calls `openSlashMenu` with the block's position.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement `MoveBlock` (ProseMirror transaction swapping sibling nodes at depth 1, keep selection in the moved block) and `BlockHandle`; mount in `TipTapEditor.tsx` unless `readOnly`. Style handle and drop cursor in `globals.css`. Top-level only.
- [ ] **Step 4:** Run tests. Expected: PASS. Manually run `npm run dev`, drag a paragraph and a collection view card, confirm the order changes and survives save.
- [ ] **Step 5:** Commit `feat(editor): drag handle, plus button and Alt+Arrow block moves`.

### Task 6: Selection toolbar with link search

**Files:**
- Create: `menus/SelectionToolbar.tsx`, `menus/useSelectionGate.ts`, `cards/linkSearch.ts`
- Modify: `TipTapEditor.tsx` (replace the existing `BubbleMenu` block and the link branch of `UrlDialog`)
- Test: `cards/__tests__/linkSearch.test.ts`, `menus/__tests__/SelectionToolbar.test.tsx`

**Interfaces:**
- Produces:
  - `searchSitePages(structure: StructureNode[], query: string, limit?: number): Array<{ title: string; path: string }>` (flattens `children`, matches title and `path` case-insensitively, default limit 8, empty query returns first `limit`)
  - `useSelectionGate(opts?: { threshold?: number }): { visible: boolean }`: becomes visible only after mouse movement over `threshold` px (default 5) and mouseup; hides on selection collapse.
  - `<SelectionToolbar editor siteId />`: icon buttons Bold, Italic, Link, H2, H3, Quote, Code. H2/H3 toggle back to paragraph. Link swaps toolbar content for a field with page-search results; Enter accepts a typed URL; an existing link shows Open, Edit, Remove.
- Consumes: `isValidUrl` from `helpers.ts`; site manifest `structure` via `useAppStore().getSiteById(siteId)?.manifest.structure`.

- [ ] **Step 1: Write failing tests:** `searchSitePages` flattens nested children, matches path fragments, respects limit; `useSelectionGate` stays hidden for a 2px move and shows after a 10px drag and release; toolbar hides for a selection inside a code block and for a node selection of a card; H2 click on an H2 returns it to a paragraph; link field rejects `javascript:alert(1)`; typed URL plus Enter calls `setLink`.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement. Use the existing `BubbleMenu` as the positioning layer with `shouldShow` driven by the gate. Icons from `lucide-react`, with tooltips.
- [ ] **Step 4:** Run tests. Expected: PASS.
- [ ] **Step 5:** Commit `feat(editor): selection toolbar with inline link and page search`.

### Task 7: Card infrastructure

**Files:**
- Create: `cards/CardView.tsx`, `cards/CardToolbar.tsx`, `cards/SettingsPanel.tsx`, `cards/index.ts`
- Modify: `TipTapEditor.tsx` (one call to `getCardExtensions`), `src/globals.css`
- Test: `cards/__tests__/CardView.test.tsx`

**Interfaces:**
- Produces:
  - `<CardView selected label toolbar? settings? children />` wrapping `NodeViewWrapper`; renders `toolbar` above and `settings` below only while `selected`; adds `data-card` and a selected ring.
  - `<CardToolbar>` with `<CardToolbarButton icon label active onClick />` and `<CardToolbarSeparator />`.
  - `<SettingsPanel>` with `<ToggleSetting label checked onChange />`, `<ColorSetting label options value onChange />` (options `{ name: string; label: string; className: string }[]`), `<SegmentedSetting label options value onChange />`.
  - `getCardExtensions(opts: { siteId?: string; collections?: CollectionDefinition[] }): Extension[]`: returns `[]` now; each card task adds one entry.

- [ ] **Step 1: Write failing tests:** `settings and toolbar are not rendered when not selected`; `selected card shows toolbar and settings`; `ColorSetting calls onChange with the swatch name`; `read-only editor never renders toolbar or settings`.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement from existing shadcn `Popover`, `Button`, `Switch`. Settings controls are accessible (labels, `aria-pressed`, 24px minimum targets).
- [ ] **Step 4:** Run tests. Expected: PASS.
- [ ] **Step 5:** Commit `feat(editor): card view, toolbar and settings primitives`.

### Task 8: Shared render plugin

**Files:**
- Create: `src/core/services/renderer/cardDirectives.ts`
- Modify: `src/core/services/renderer/markdownPipeline.ts`, `src/features/viewer/components/MarkdownRenderer.tsx`
- Test: `src/core/services/renderer/__tests__/cardDirectives.test.ts`

**Interfaces:**
- Produces:
  - `type CardHandler = (node: MdastDirectiveNode) => void` (mutates `node.data = { hName, hProperties }`)
  - `registerCardHandler(name: string, handler: CardHandler): void`
  - `remarkSparktypeCards(): (tree) => void`: remark plugin visiting `containerDirective` and `leafDirective` nodes and applying the registered handler; leaves `collection_view` and unknown names untouched.

- [ ] **Step 1: Write failing tests:** a registered handler for `callout` turns `:::callout{color="blue"}\nhi\n:::` into `<div class="sparktype-callout sparktype-callout--blue">...hi...</div>` through `remark().use(remarkDirective).use(remarkSparktypeCards).use(remarkRehype).use(rehypeStringify)`; unknown directive passes through unchanged; `::collection_view{...}` is still turned into its `data-collection-directive` placeholder by the existing code (run the existing pipeline test file too).
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement the plugin and registry. Insert it into the `markdownPipeline.ts` chain after the collection directive visitor and before image URL rewriting; add the same plugin to `MarkdownRenderer.tsx`'s chain. Do not change the order of the existing stages.
- [ ] **Step 4:** Run `npx vitest run src/core/services` and `src/features/viewer`. Expected: PASS.
- [ ] **Step 5:** Commit `feat(renderer): shared remark plugin for card directives`.

---

## Phase 2: Media cards

### Task 9: Image card (figure)

**Files:**
- Create: `cards/Figure.ts`
- Modify: `extensions/SparktypeImage.tsx`, `cards/constants.ts`, `cards/index.ts`, `cardDirectives.ts` handlers, `public/themes/sparksite/styles.css`, `public/themes/sparkdocs/styles.css`, `docs/THEME_SYSTEM.md`
- Test: `__tests__/imageCard.test.ts`, renderer test for `figure`

**Interfaces:**
- Consumes: `createContainerDirective`, `renderContainerDirective` (Task 3); `CardView`, `CardToolbar` (Task 7); `registerCardHandler` (Task 8).
- Produces: `SparktypeImage` gains attrs `width: 'regular'|'wide'|'full'` (default `regular`), `caption: string | null`, `href: string | null`. `serializeFigure(attrs): string` returns plain `![alt](src "title")` when width is `regular` and caption and href are empty, else `:::figure{width href}\n![alt](src)\ncaption\n:::`. Renders `<figure class="sparktype-figure sparktype-figure--wide"><img ...><figcaption>...</figcaption></figure>`, wrapped in `<a href>` when `href` is set.

- [ ] **Step 1: Write failing tests:** plain image re-saves identically; `wide` plus caption serializes to `:::figure{width="wide"}` form and re-parses to the same attrs; `href="javascript:alert(1)"` is rejected by the editor command `setImageHref` (no change) and stripped when rendered; renderer emits `figure`, `figcaption`, and the width class; image `src` inside `figure` is still rewritten by the image pipeline (use an existing image fixture from `pageResolver.render.integration.test.ts`); output passes `sanitizeHtml` with the `sparktype-figure` classes and `<figcaption>` intact.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement: node attrs and serializer in `SparktypeImage`; node view uses `CardView` with toolbar (width segmented control, alt text field, link field, replace, remove) and an editable caption line; empty state shows Upload and "Paste URL". Register the `figure` handler. Add `.sparktype-figure*` rules to both themes and document the class list in `THEME_SYSTEM.md`.
- [ ] **Step 4:** Run tests. Expected: PASS. Manually insert an image, set wide and a caption, save, reload, build the site, confirm the published HTML.
- [ ] **Step 5:** Commit `feat(editor): image card with width, caption and link`.

### Task 10: Video card

**Files:**
- Modify: `extensions/SparktypeVideo.tsx`, `extensions/MediaEmbed.tsx`, `cardDirectives.ts` handlers, both theme stylesheets, `docs/THEME_SYSTEM.md`
- Test: `__tests__/videoCard.test.ts`

**Interfaces:**
- Consumes: `CardView`, `serializeFigure`-style wrapper from Task 9 (reuse `:::figure` for video and embed).
- Produces: `SparktypeVideo` and `MediaEmbed` gain `width` and `caption`; `SparktypeVideo` also `loop: boolean` (default false, emitted only when true). Default-only videos keep their current markup unchanged.

- [ ] **Step 1: Write failing tests:** existing `<video ...>` markup re-saves identically; a video with caption and `wide` serializes inside `:::figure{width="wide"}`; `loop` is emitted as `data-sparktype-loop` and renders as `loop`; renderer test confirms a video MDX element nested inside `figure` survives (not stripped by the HTML-preserving step).
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement attrs, toolbar (width, loop, replace) and caption in the node views. Keep the upload, provider and URL paths in `SparktypeVideo` untouched.
- [ ] **Step 4:** Run `npx vitest run src/components/editor/tiptap src/core/services`. Expected: PASS.
- [ ] **Step 5:** Commit `feat(editor): video card with width, caption and loop`.

### Task 11: Gallery card

**Files:**
- Create: `cards/Gallery.tsx`
- Modify: `cards/constants.ts`, `cards/index.ts`, `cardRegistry.ts` entry, `cardDirectives.ts` handlers, both theme stylesheets, `docs/THEME_SYSTEM.md`
- Test: `cards/__tests__/gallery.test.ts`

**Interfaces:**
- Consumes: `createContainerDirective`, `CardView`, `useSparkTypeUpload` (existing hook), `registerCard`.
- Produces: node name `NODE_NAMES.gallery = 'gallery'` (add to `constants.ts`), attrs `images: Array<{ src: string; alt: string; caption: string | null; imageRef: ImageRef | null; width?: number; height?: number }>`; `galleryRows(count: number, perRow = GALLERY_MAX_PER_ROW): number[]` (Koenig's rule: fill rows left to right, so the last row holds the remainder) used by both editor and renderer; markdown `:::gallery` with one `![alt](src "caption")` per line and an optional trailing caption line.

- [ ] **Step 1: Write failing tests:** `galleryRows(1)` equals `[1]`, `galleryRows(4)` equals `[3,1]`, `galleryRows(7)` equals `[3,3,1]`, `galleryRows(9)` equals `[3,3,3]` (no row over `GALLERY_MAX_PER_ROW`); round-trip of 3 images with a caption; images beyond `GALLERY_MAX_IMAGES` are dropped on insert with an error message state; empty gallery serializes to an empty string; a one-image gallery round-trips; renderer emits `sparktype-gallery` with one `sparktype-gallery-row` per computed row and images still pass the image URL rewriting.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement the node, node view (add by upload, drop or paste; immediate local-object-URL previews; per-image alt field and delete; drag to reorder inside the card using native pointer events or `@dnd-kit/sortable` if already installed, otherwise HTML5 drag) and renderer handler. Register in the slash menu under Media. Add gallery rules to both themes.
- [ ] **Step 4:** Run tests. Expected: PASS. Manually add 9 images, try a 10th, reorder, save, build.
- [ ] **Step 5:** Commit `feat(editor): gallery card`.

---

## Phase 3: Content cards

### Task 12: Callout card

**Files:**
- Create: `cards/Callout.tsx`
- Modify: `cards/constants.ts` (`CALLOUT_COLORS`), `cards/index.ts`, `cardRegistry.ts` entry, `cardDirectives.ts` handlers, both theme stylesheets, `docs/THEME_SYSTEM.md`
- Test: `cards/__tests__/callout.test.ts`

**Interfaces:**
- Produces: node `callout` (content `paragraph`, inline only), attrs `color: CalloutColor` (default `green`, omitted when default), `emoji: string | null` (default `💡`; `null` means none and is emitted as `emoji=""`). Markdown `:::callout{color="blue" emoji="💡"}\ntext\n:::`. HTML `<div class="sparktype-callout sparktype-callout--blue"><span class="sparktype-callout__emoji">💡</span><div class="sparktype-callout__body">...</div></div>`.

- [ ] **Step 1: Write failing tests:** default callout serializes to `:::callout\ntext\n:::`; each of the nine colors round-trips; emoji off round-trips as no emoji; empty callout keeps its directive; inline bold and links survive; renderer emits the classes and no inline style.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement node, node view (emoji button with picker, `NodeViewContent` for the text), settings panel (emoji toggle, color swatches using `ColorSetting`) and handler. Add colors as CSS variables per theme.
- [ ] **Step 4:** Run tests. Expected: PASS.
- [ ] **Step 5:** Commit `feat(editor): callout card`.

### Task 13: CTA card

**Files:**
- Create: `cards/CallToAction.tsx`
- Modify: `cards/index.ts`, `cardRegistry.ts` entry, `cardDirectives.ts` handlers, both theme stylesheets, `docs/THEME_SYSTEM.md`
- Test: `cards/__tests__/cta.test.ts`

**Interfaces:**
- Produces: node `cta` (content `paragraph+`), attrs `layout: 'minimal'|'immersive'` (default `immersive`), `align: 'left'|'center'` (default `left`), `color: CalloutColor` (default `grey`), `button: string`, `href: string`, `target: '_blank' | null`, `buttonColor: 'accent' | 'dark' | 'light'` (default `accent`), `imageRef: ImageRef | null`. Markdown `:::cta{layout="minimal" align="center" color="grey" button="Get started" href="/signup" target="_blank"}` then body, then `:::`. HTML `<div class="sparktype-cta sparktype-cta--immersive">...<a class="sparktype-cta__button" href rel="noopener noreferrer" target="_blank">`.

- [ ] **Step 1: Write failing tests:** defaults omitted from the serialized directive; `target="_blank"` renders `rel="noopener noreferrer"`; `href="javascript:alert(1)"` is rejected in the settings field and stripped on render; a CTA with button text but no `href` renders a `<span class="sparktype-cta__button">` not a link; round-trip with emoji and quotes in button text; two body paragraphs survive.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement node, node view (editable body, inline button text field), settings panel (layout and alignment segmented controls, background color, button color, URL field with validation via `isValidUrl`, "Open in new tab" toggle, optional image) and handler. Reuse the callout color tokens.
- [ ] **Step 4:** Run tests. Expected: PASS.
- [ ] **Step 5:** Commit `feat(editor): call to action card`.

### Task 14: Collection view settings panel

**Files:**
- Modify: `extensions/CollectionView.tsx`
- Test: `extensions/__tests__/CollectionView.test.tsx` (existing)

**Interfaces:**
- Consumes: `CardView`, `SettingsPanel`, `SegmentedSetting`.
- Produces: the settings dialog is replaced by the inline panel below the selected card; same fields (collection, layout, display type, max items, sort by, sort order, tag filters), same attribute names and syntax.

- [ ] **Step 1: Write failing tests:** selecting the card shows the settings panel and no dialog; changing max items calls `updateAttributes` with the new number; `renderMarkdown` output for a fixed attrs fixture is byte-identical to before the change (copy the current output into the test first).
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Move the dialog's form body into the panel; remove the dialog and its open state.
- [ ] **Step 4:** Run `npx vitest run src/components/editor/tiptap/extensions`. Expected: PASS.
- [ ] **Step 5:** Commit `feat(editor): inline collection view settings`.

---

## Phase 4: Close-out

### Task 15: Integration fixture and full verification

**Files:**
- Create: `src/components/editor/tiptap/__tests__/cards.integration.test.ts`
- Modify: `docs/THEME_SYSTEM.md` (final class list check)

**Interfaces:**
- Consumes: every card extension via `getCardExtensions`.

- [ ] **Step 1: Write the test** `a page using every card round-trips and renders`: fixture markdown with a plain image, a wide captioned figure, a video figure, a 5-image gallery, a callout inside `::::columns`-style nesting, a CTA, and a collection view. Assert `getMarkdown()` equals the fixture after load; render the fixture through `renderMarkdownToHtml` and `sanitizeHtml`; assert each `sparktype-*` class appears and no `data-sparktype-` markers leak, no `<script>`.
- [ ] **Step 2:** Run it. Expected: PASS (all cards exist) or a failure that points to the card that breaks; fix in that card's files.
- [ ] **Step 3:** Run `npx vitest run`, `npm run lint`, `npm run build:web`. Expected: all green.
- [ ] **Step 4:** Manual pass in `npm run dev` and `npm run tauri:dev`: every card insertable from the slash menu and "+", selection toolbar appears after selecting text, drag reorder works, saved file reopens unchanged, published build of both built-in themes shows styled cards.
- [ ] **Step 5:** Commit `test(editor): card round-trip and render integration`.
