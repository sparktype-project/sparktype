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

