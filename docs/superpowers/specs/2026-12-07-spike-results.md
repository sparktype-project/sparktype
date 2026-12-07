# Spike results: editor cards gate

Date: 2026-12-07
Branch: `MattKevan/editor-cards-gate`
Plan: `docs/superpowers/plans/2026-12-07-editor-cards.md`, Phase 0 (Tasks 1–3)

## Task 1: Dependencies and licence check

### Installed versions

All `@tiptap/*` packages resolve to `3.35.2` (one minor version, no `invalid` or `UNMET`):

- `@tiptap/core` 3.35.2
- `@tiptap/pm` 3.35.2
- `@tiptap/react` 3.35.2
- `@tiptap/markdown` 3.35.2
- `@tiptap/starter-kit` 3.35.2
- `@tiptap/extension-drag-handle` 3.35.2 (new)
- `@tiptap/extension-drag-handle-react` 3.35.2 (new)
- Every other direct and transitive `@tiptap/*` package: 3.35.2

### Licence field from the npm registry

- `npm view @tiptap/extension-drag-handle version license` → `version = '3.35.2'`, `license = 'MIT'`
- `npm view @tiptap/extension-drag-handle-react version license` → `version = '3.35.2'`, `license = 'MIT'`

Both are MIT, so the spec's licence check holds despite the "Pro" wording on Tiptap's docs pages.

### Install token

- No auth token was needed. There is no `.npmrc` in the worktree and no registry override;
  `npm config get registry` is `https://registry.npmjs.org/`.
- `npm install` succeeded against the public registry.
- One wrinkle: the existing `package-lock.json` pinned the whole `@tiptap` tree to 3.32.0, which
  made npm refuse to resolve the 3.35.2 peers (`Conflicting peer dependency: @tiptap/pm@3.35.2`).
  Removing the stale `@tiptap/*` entries from the lock and reinstalling resolved it; nothing in
  the registry or the package licences was involved.

### Verification

- `npx vitest run src/components/editor/tiptap` → 7 files, 29 tests, all pass.
- `npm run build:web` → succeeds.

## Task 2: Underline and TextAlign data loss

Probe: an editor with `StarterKit` (underline off), `Markdown`, `Underline` and `TextAlign`, loading
`# Aligned\n\n<u>underlined text</u> and plain text\n` and calling `setTextAlign('center')`, then
`getMarkdown()`, gave:

```text
# Aligned

<u>underlined text</u> and plain text
```

while `getHTML()` gave:

```html
<h1>Aligned</h1><p style="text-align: center;"><u>underlined text</u> and plain text</p>
```

Findings:

- **Text alignment is lost.** The `text-align: center` style exists in the editor's HTML but has no
  representation in the markdown output at all. Confirmed data loss, so `TextAlign` is removed.
- **Underline does not round-trip as a mark.** It survives only as literal inline HTML `<u>`, not as
  a markdown mark, so an underline applied in the editor is written as raw HTML rather than
  markdown. That is not a stable, intended markdown representation (and it is not what the plan
  assumed either: the plan expected it to be lost outright). Removed with `TextAlign` per spec
  call 6, since markdown has no syntax for it. Note the sanitiser does allow `<u>`, so any `<u>`
  already present in content still renders.

Both `@tiptap/extension-underline` and `@tiptap/extension-text-align` were removed from
`package.json`, the "U" bubble-menu button was deleted, and `StarterKit` keeps `underline: false`
so the mark cannot come back through the kit. `getEditorExtensions()` is now exported from
`TipTapEditor.tsx` and pinned by a test.

## Task 3: Directive tokenizer factory (the spike gate)

### Result: gate passed

`src/components/editor/tiptap/cards/directives.ts` builds container directives with
`@tiptap/markdown`'s extension API. All three risky points are proven:

- **(a) Container directives with nested markdown children round-trip.** The tokenizer's
  `tokenize` re-lexes the body with the lexer's `blockTokens`, and `tokenFor` turns those tokens
  into children with the parse helper. A body of a bold paragraph plus a bullet list parses to
  `paragraph` + `bulletList` and re-serializes byte-for-byte.
- **(b) Fence nesting works.** A closer must use exactly the opening fence's colon count, so
  `::::columns` outer and `:::callout` inner nest and round-trip unchanged. Nesting the same
  directive inside itself is also depth-tracked.
- **(c) Drag handle installed with no token** (Task 1), so nothing here blocks the design.

### The child-parsing helper

The exact name is **`helpers.parseChildren`**, on `MarkdownParseHelpers` from `@tiptap/core`,
provided by `MarkdownManager.createParseHelpers()` in `@tiptap/markdown`
(`parseChildren: (tokens) => this.parseTokens(tokens)`). There is also an optional
`helpers.parseBlockChildren`. For re-lexing the body, the tokenizer's `lexer.blockTokens(src)`
is used (the manager wraps it to preserve lexer `state.top`).

So the plan's spike failure condition ("if there is no child-parsing helper, report and stop")
does not apply: the helper exists and works.

### Interface delivered

- `parseDirectiveAttrs(raw)` / `serializeDirectiveAttrs(attrs)`
- `createContainerDirective(name)` → `{ markdownTokenName, markdownTokenizer, tokenFor }`
- `renderContainerDirective(name, attrs, bodyMarkdown, fence?)`
- `renderLeafDirective(name, attrs)`

### Deviations from the plan's literal interface text

- **Brace escaping.** The plan asked for escaping `"`, `\`, `{` and `}`. Only `"` and `\` are
  escaped. Values are always double-quoted and both the tokenizer and attribute parser scan for
  the closing `}` with quote awareness, so `{x}` stays literal. Escaping braces would rewrite
  every caption containing `{` into `\{` and risk a mismatch with `remark-directive`'s own
  attribute grammar on the render side; the plan's own round-trip fixture
  (`title="He said \"hi\" {x}"`) can only pass byte-for-byte with braces unescaped. (Wave 2 later
  changed how the quote is written; see the Wave 2 note below.)
- `serializeDirectiveAttrs` also omits `null`, not just `undefined` / `''` / `false`, because
  TipTap attribute defaults are often `null`.
- `tokenFor` returns `{ attrs, content, fence, bodyMarkdown }`: a neutral shape the card node
  spreads into `helpers.createNode`. The fence is returned so a node can keep its opening fence
  length and re-serialize nested containers byte-for-byte.
- Card nodes must render children with `helpers.renderChildren(node.content, '\n\n')`, otherwise
  blocks are joined with a single newline. This is noted here because every card will need it.

### Verification

- `npx vitest run src/components/editor/tiptap/cards/__tests__/directives.test.ts` → 11 tests pass.
- `npx vitest run src/components/editor/tiptap` → 8 files, 41 tests pass.
- `npx eslint` on the new files → clean.



## Wave 2 note: directive attribute escaping

Task 8's escaping check asked whether `micromark`/`remark-directive` understand a backslash-escaped
quote inside a quoted attribute value. They do not: `micromark-extension-directive` 4's
attribute factory has no escape handling in `valueQuoted`, so the value ends at the inner quote
and the attribute block fails. Running both forms through `remark().use(remarkDirective)` (the
pipeline's chain) gives:

- `:::callout{title="He said \"hi\""}\ntext\n:::` is **not a directive at all**. It stays one
  paragraph of literal text: `:::callout{title="He said "hi""} text :::`.
- `:::callout{title="He said &quot;hi&quot;"}\ntext\n:::` parses, and `mdast-util-directive`
  decodes the references (`parseEntities(..., { attribute: true })`) to `He said "hi"`.

So `serializeDirectiveAttrs` in `src/components/editor/tiptap/cards/directives.ts` now writes `"`
as `&quot;` and a bare `&` as `&amp;`, and `parseDirectiveAttrs` decodes both (quotes first, then
ampersands, so a literal `&quot;` round-trips). Backslashes are still written as `\\` and decoded,
so values with a literal `\` still round-trip and legacy `\"` input still parses. Braces remain
unescaped, as in Task 3. `src/core/services/renderer/__tests__/cardDirectives.test.ts` pins the
micromark behaviour; the directives tests pin the new serialized form plus the existing unicode,
brace and backslash cases.

Note for the render side: `\\` is doubled in the stored form but `micromark` does not unescape it,
so an attribute value that actually contains a backslash reads back doubled in a render handler.
Card attributes are tokens (colour names, widths, URLs, short captions), so this was accepted for
v1 rather than changing the editor-side round-trip guarantee.
