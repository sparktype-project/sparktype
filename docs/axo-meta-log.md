# Axo meta log

Running log of Axo bugs, limitations and suggestions hit while designing Sparktype's editor redesign. Newest entries at the top of each section. Add to it every Axo session.

Each entry says what happened, what I expected, the workaround and how bad it is.
Severity: **blocker** (stopped the work), **costly** (wasted many calls or tokens), **minor** (small annoyance).

Last updated: 2026-12-13 (session: sites page grid boards)

---

## 1. Bugs and limitations

### 1.1 Custom components cannot hold icons — blocker
- **What happened.** `create_component_ir` accepts an `icon` prop (with `icons: { option: svg }`) and `validate_instance` reports every prop valid, but the bound part paints nothing. Tried on `span`, `div` and `svg` parts, with real Lucide SVG paths.
- **Slot route fails too.** A `slot` prop declared in `slots: [{ name, prop }]` registers fine. Filling it with `insert_component` (`parentId` = the instance) creates the child at `x: -4320, y: 0, width: 0, height: 0`. Passing `props: { icon: { componentId } }` is accepted and also paints nothing.
- **Impact.** A sidebar or header with icons cannot be a real component, so every screen repeats its own copy.
- **Workaround.** Duplicate frames with `duplicate_nodes`, then replace children. Copies are not linked.

### 1.2 `write_html` silently drops the `background` shorthand — costly
- **What happened.** `background: var(--color-zinc-100)` wrote no error and no warning, but the fill never rendered. `get_computed_styles` later reported it as "outside the v1 supported-property matrix".
- **Why it matters.** The doc for `write_html` says unplaceable styles refuse the call. This one passes silently, so a button with white text on a dropped dark fill is invisible and looks like a missing element.
- **Workaround.** Use `background-color`.

### 1.3 `border-top` / `border-bottom` shorthands are silently dropped — costly
- **What happened.** `border-top:1px solid var(--color-zinc-200)` rendered no line. Full `border:1px solid …` works. Per-side longhands work (`border-top-width`, `-style`, `-color`).
- **Workaround.** Longhands in `write_html`, or `update_styles` with `borderTopWidth` etc. afterwards.

### 1.4 Adjacent inline `span`s in a flex row merge into one text node — costly
- **What happened.** `<span>Draft</span><span>Saved</span>` became one layer named "Draft Saved", losing separate styles. The Publish button disappeared with its sibling.
- **Workaround.** Wrap each text in its own `div`.

### 1.5 Component text rendering is inconsistent — costly
- `div` parts with a static `text` project as empty frames and render no text. `span` and `p` parts render.
- A bound text prop does not override the static `text` default: an instance with `label: "Home"` still rendered "Pages". Probably the static text wins, or binding needs no static text. Not confirmed.
- **Workaround.** Use `span` or `p` for text parts.

### 1.6 Component IR error messages do not say how to fix the problem — minor
- `"alignItems" is not a CSS property name` — it wants kebab-case. The tool description says "css-property" but does not say kebab-case.
- `Part root stores declarations, which this component's styling system cannot hold` — the fix is `styleSystem: null`. The message does not say so.
- `padding must be a token reference, a keyword, a length or null` — it means multi-value shorthand (`16px 12px`) is not allowed. Use `padding-top` etc.
- **Suggestion.** Add the fix to each message.

### 1.7 `insert_component` places instances absolute at 0,0 — minor
- No `inFlow` option (`duplicate_nodes` has one). Putting a Sidebar instance in a flex row took three more calls: `update_styles` to `position: relative` and a height, then `move_nodes` to reorder.
- A new instance is also sized to its content (144px high for a full-height sidebar) until restyled.

### 1.8 `duplicate_nodes` of an instance gives an opaque node — minor
- `get_children` returns nothing for the copy. The only way to see the structure is `detach_component`, which then leaves loose `det_…` layers behind that need deleting.

### 1.8b `duplicate_nodes` on an artboard overlaps existing artboards — costly
- A duplicated artboard lands at the source's position plus 24px, so it sits on top of the original. Duplicating the same artboard twice in one call puts both copies at the identical spot (5888, 48 in this file), stacked on each other. No `x`/`y`/`index` argument, and `placed` is not returned (unlike `write_html` at root, which lays artboards out in a row).
- Earlier duplicates in this file also ended up at scattered positions (negative y, far right), so the canvas had no readable order.
- **Workaround.** After duplicating, move each with `update_styles` `{ left, top }` (works on root artboards). Check positions with `get_app_state` `verbose: true`.
- **Suggestion.** Place duplicated artboards in the next free slot to the right, and return `placed`. Add `x`/`y` args.

### 1.8c `find_nodes` `textValue` only matches the whole string — minor
- A substring ("words", "e") returned nothing; the full exact text found the node. There is no way to dump every text string on an artboard, so a copy audit needs screenshots or chained `get_children`. Suggest a `get_text_inventory` (id, name, text per text node, recursive).
- Notes tools (`create_note` etc.) are hidden until `find_tools` is asked for "notes". Good for keeping functionality text out of UI copy; worth listing in the main tool set.

### 1.8d `backdrop-filter` is accepted but cannot be seen — minor
- `update_styles` took `backdropFilter: blur(16px)` with no `ignored` entry and `get_computed_styles` returns it, but the canvas draws no blur, so the effect cannot be checked in a screenshot. Translucent fills (`rgba`) render. Suggest either rendering it or listing it under `ignored`.

### 1.8e Notes pile up: duplicates copy them, deletes orphan them — costly
- `duplicate_nodes` on an artboard copies every note anchored to it. Duplicating one board 6 times, then re-noting each, left 3 to 6 stale copies of the same note on each board. `delete_nodes` on an artboard does not delete its notes either: they become `anchor: null` with a stray `point`, so they float at old coordinates. After a restructure, 80 notes stood on a page with 21 boards.
- `create_note` with a `nodeId` and no `offset` anchors at the layer's top-left (0,0), so the note box lands on the board, not beside it. Use `offset: { x: 0, y: 1 }, side: "bottom"` to place it under the board; check `list_notes` (anchor point) afterwards.
- **Workaround.** After deleting or duplicating boards, `list_notes` and `delete_note` the strays. Write notes last, once per board, after all duplicating is done.
- **Suggestion.** Delete anchored notes with their layer (or ask), do not copy notes on duplicate unless asked, and add `delete_notes` (plural) so cleanup is one call.

### 1.9 Tool list is partly hidden and inconsistent — minor
- `find_tools` says `list_skills` is loadable, but `ToolSearch select:mcp__axo__list_skills` did not return its schema, and calling it by name failed with "No such tool available".
- Argument shapes differ between sibling tools: `update_styles` takes `updates[].nodeIds`, `set_text_content` takes `updates[].{ nodeId, textContent }`, `rename_nodes` takes `updates[].{ nodeId, name }`, `delete_nodes` takes `nodeIds`. I hit one avoidable schema error from this.


### 1.12 No way to switch pages or list them; `create_artboard` `pageId` is the route — minor (2026-12-13)
- `create_page` does not change the viewed page and there is no list-pages or switch-page tool. `write_html` to `root` lands on the viewed page. Build on another page with `create_artboard` (`pageId`, `key`, `x`, `y`) and then `write_html` into the new artboard id.
- `duplicate_nodes` is hidden until `find_tools` is asked for it ("ToolSearch select" alone does not find it). Pass `notes: false` to avoid copying notes.
- `write_html mode: replace` on a duplicated board's inner frame (ids via `get_children` with `fields: [id, name, childIds]`) was the cheapest way to make filter and state variants.

### 1.10 Slash-path targets only resolve on the page being viewed — minor (2026-12-11)
- `write_html` with `targetNodeId: "Board name / Editor header"` failed with "not found" for a board on another page (create_page does not switch the view). Ids work on any page. Use `get_children` on the board, then pass ids.

### 1.11 `fit: "content"` on an artboard shrinks it — minor (2026-12-11)
- `write_html fit: content` on a 1440x900 artboard resized it to 249px high. Reset the height with `update_styles` afterwards, or skip `fit` on artboards.

### 1.12 Duplicating one board N times in one call works if you then position them — minor (2026-12-11)
- `duplicate_nodes` with the same id repeated 9 times returned 9 copies, all stacked. One `update_styles` call with `left`/`top` per copy laid them out in a grid. `create_page` + `create_artboard` with `pageId` is the way to build on a new page.

### 1.13 A page created through MCP does not appear in the UI until the editor reloads — costly (2026-12-11)
- **What happened.** `create_page` succeeds and returns the page, and later calls can use its id, but the Pages panel does not list it until the editor is reloaded.
- **Likely cause (not confirmed).** In `web/editor-handlers-comments.js`, `create_page` does `app.mutate(() => doc.pages.push(page))`, an in-place push onto the existing array. The panel's own New Page (`addPage` in `web/editor-commands-document.js`) assigns a new array: `doc.pages = made.pages`. If the panel re-renders on a changed array reference, the push is invisible to it. `update_pages` calls `UI.refresh()` explicitly, which `create_page` does not.
- **Workaround.** Reload the editor. Work on the page by id in the meantime.
- **Suggestion.** Build the new array the way `addPage` does, or call `UI.refresh()` after the push. Add a test that `create_page` shows up in the panel's rows.

### 1.14 Agents keep writing raw values where a token exists or should exist — minor (2026-12-11)
- **What happens.** A colour, spacing or radius value is written as a literal (`#1f2937`, `13px`) and repeated many times across a design, instead of using the nearest token, or creating one when none is close.
- **What Axo does today.** Exact matches only: `snapTokens: true` on `write_html` and `update_styles`, and the `snap_tokens` tool, rewrite a raw value that equals a token. `review_design` reports each such match as a `token-match` hint, which is mostly noise (see 2.5). Both are opt-in, so an agent that does not pass the flag gets nothing.
- **Gaps.** No nearest-token match for a value that is close but not equal. No reuse threshold: a value used once and a value used 40 times are treated alike. No way to create a token from a repeated value. Not on by default.
- **Suggestion.** When a raw value repeats more than about three times in a write or on a page, `review_design` and the write result should name the nearest token (by colour distance, or the nearest step on the spacing and radius scale) with a ready `apply_ops` fix, or offer a new token when none is close. Make snapping of exact matches the default, with `snapTokens: false` to opt out. Say so in the `core-design` skill, which only says "a token wherever one exists".

### 1.15 Parallel `write_html` calls hang, then report a timeout although the write landed — costly (2026-12-12)
- **What happened.** Five `write_html` calls to five different artboards in one turn: one returned, four sat silent for 585 to 1110 seconds and the harness aborted them with "sent no response or progress". `get_children` afterwards showed all four had written their content.
- **Workaround.** Send `write_html` calls one at a time. After any timeout, check with `get_children` before retrying, so a retry does not append a duplicate.
- **Suggestion.** Queue concurrent writes server-side, or return as soon as the write is journaled.

---

## 2. Efficiency problems (token and call cost)

### 2.1 `write_html` echoes a huge `byName` map by default — costly
- A 100-node artboard returns about 5 to 8k tokens of `byName`, `duplicateNames`, `icons` and `tokens.matches` even without `verbose`. In this session, building 8 artboards spent more tokens reading results than writing HTML.
- **Suggestion.** Default to `compact`: return only fragment roots, node count and `ux.findings`. Make `byName`, `icons` and `tokens` opt-in.

### 2.2 `create_component_ir` echoes the whole IR back — costly
- Including every icon SVG, repeated in the response. A six-icon sidebar response was around 6k tokens. Same fix: a `compact` flag or ids only.

### 2.3 Finding ids needs chained `get_children` calls — costly
- To reach a duplicated artboard's inner frames I made four `get_children` calls in a row. A recursive tree dump (`get_tree` with `depth` and `fields: [id, name, box]`) would do it in one.

### 2.4 Same-named layers make targeting awkward — costly
- Repeated rows give many layers called "Frame", "Published", "Grip Vertical". `byName` then returns arrays and I could not tell which id was which row. Targeting by slash path only works when each step is unique.
- **Suggestions.** Let `data-name` take a suffix rule such as `Row {n}`. Or return `byPath` for every node, not only fragment roots. Or accept `data-key` for stable ids that survive `mode: replace`.

### 2.5 `review_design` suggestion noise — minor
- 12 of 15 issues were `token-match` hints like "14px is written 125 times and equals --text-sm". They bury the real findings. Add a `severity` filter or a `kinds` filter, or collapse all token-match hints into one line.

### 2.6 No bulk edit across repeated frames — costly
- A sidebar copied into four artboards is four separate edits. `replace_styles` can recolour, but cannot change structure.

---

## 3. Suggestions that would help most (ranked)

1. **Make components with icons work.** Either render `icon` props, or let a slot take a library icon instance in flow. This unblocks shared sidebars, headers and row templates.
2. **Compact write results by default** (see 2.1 and 2.2). Biggest token saving for the least change.
3. **Warn on dropped styles in `write_html`**, the way `update_styles` already returns `ignored`. Cover `background`, `border-top` and friends. Better still, accept the shorthands and expand them.
4. **`create_component_from_nodes`.** Promote a built frame to a component, so I do not have to re-describe it in IR.
5. **`inFlow` on `insert_component`**, and a `parentId` plus `index` so an instance lands in the right place in one call.
6. **`get_tree`**: a recursive id, name and box outline of a subtree.
7. **Unique names or stable keys for repeated layers** (see 2.4).
8. **Fix messages** in IR errors to include the fix (see 1.6).
9. **Make `list_skills` and the hidden tools discoverable** from one `find_tools` call, with schemas loaded.

---

## 4. Cheat sheet — what works, so the next session starts fast

- **Fills.** `background-color`, never `background`.
- **Dividers.** `border-top-width` + `-style` + `-color`, never `border-top`. Full `border:1px solid …` is fine for boxes.
- **Text.** Wrap each text run in its own `div`. Inside components, use `span` or `p`, not `div`.
- **Empty elements are Rectangles and cannot hold children.** A toggle pill with a knob needs `data-frame` on the pill, or the knob is silently lost. Appending into an existing Rectangle via `write_html` reports success and paints nothing (cost me a round trip).
- **Icons.** `<icon name="lucide:chevron-down" size="16" color="var(--color-zinc-700)"></icon>` works in `write_html`. Not inside component IR.
- **Absolute children.** Put `position: relative` on the parent (via `update_styles`) before appending absolute panels such as menus and drag previews.
- **Repeating a screen.** `duplicate_nodes`, then `write_html` with `mode: "replace"` on the inner frame, then `rename_nodes`. Get inner ids with `get_children` on the copy.
- **Component IR.** Kebab-case CSS, `styleSystem: null`, longhand padding, `compound: [{ when, delta }]` for state styles, `variants: {}`.
- **Before finishing.** `review_design`, and screenshot each artboard at `maxSide` 1000 to 1200.
- **File.** Design lives in the Axo file "Sparktype" (`29fd5fe6-4690-458a-ae04-6c0b9992286c`).
