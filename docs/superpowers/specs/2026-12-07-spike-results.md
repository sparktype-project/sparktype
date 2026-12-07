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
