# Sparktype

### Publishing made easy

Sparktype is a browser-based publishing platform that combines the ease of use of a content management system with the performance and simplicity of a static site generator.

### Prinicples

**Simplicity**

Sparktype deliberately takes a content-first approach, favouring readability and accessibility over complex layouts and features. Sites are pure HTML and CSS (with just a tiny bit of Javascript), meaning they can be hosted almost anywhere and viewed by almost anything.

**Security** 

Being static, Sparktype sites do not need ongoing maintenance or security updates. As the editor runs locally in your browser, no private information is uploaded or published and there is no tracking by default.

**Usability**

With a simple but powerful editing interface, Sparktype handles the complexity of building and publishing your site enabling you to focus on your content.

## Development

### Runtime

Sparktype is built and tested on **Node.js 22**, which is what CI runs
(`.github/workflows/ci.yml`). The exact version is pinned in `.nvmrc` and declared in the
`engines` field of `package.json`:

```bash
nvm use        # picks up .nvmrc (Node 22)
npm ci
```

Do not run the test suite on Node 26+. There, `globalThis.localStorage` is an accessor that
returns `undefined` unless the process is started with `--localstorage-file`, and it exists before
jsdom populates globals, so `localStorage.clear()` in tests throws
`TypeError: Cannot read properties of undefined (reading 'clear')` and **45 tests across 5 files
fail for runtime reasons, not because of the code under test** (counted with `npx vitest run` on
Node 26). The same suite is green on Node 22. `npm test` runs a `pretest` guard
(`scripts/check-node-version.mjs`) that exits with a clear message on any Node major other than 22;
`npx vitest run` bypasses the guard.

### Commands

```bash
npm run dev        # web dev server
npm run build      # production web build (also type-checks)
npm test           # Vitest unit and integration suite
npm run test:e2e   # Playwright browser smoke suite
npm run lint       # ESLint
```

### Environment

Variables are read at build time by Vite (`.env`, `.env.local`, or the shell):

- `VITE_SPARKTYPE_SERVICE_URL`: the Sparktype Services origin. Defaults to
  `https://api.sparktype.org`.
- `VITE_TURNSTILE_SITE_KEY`: the Cloudflare Turnstile site key used by the sign-in dialog and
  `/account` (the secret key stays on the service). Production sets it as the GitHub Actions variable
  `VITE_TURNSTILE_SITE_KEY` (a site key is public by design). The
  widget only solves on the hostnames allowed in its Cloudflare settings. In development and
  tests, when it is unset, the editor falls back to Cloudflare's always-pass test key
  `1x00000000000000000000AA`. A production build without a key shows the failed-captcha state
  and logs an error.
- `VITE_SPARKTYPE_PROXY_URL`: the import proxy's origin. Defaults to `https://proxy.sparktype.org`.
  The proxy only answers the origins it is configured to allow.

### Themes

The bundled themes (`sparksite`, `sparkdocs`) are Handlebars templates, a `theme.json` manifest and
Tailwind CSS under `themes/<id>/src/`. `npm run themes:build` builds each one into
`public/themes/<id>`, where the app serves it. `public/themes/` is generated and git-ignored, so edit
`themes/`, never `public/themes/`. `dev`, `build` and `test` run the theme build first.

| Command | What it does |
|---|---|
| `npm run themes:new -- --name "My theme"` | Scaffold a theme. Flags: `--id`, `--fonts inter,ibm-plex-serif\|all`, `--headings`, `--body`. Prompts for anything you leave out. |
| `npm run themes:layout -- <theme> <id> --type page\|item\|list` | Add a layout and register it in `theme.json`. |
| `npm run themes:sync -- <theme>` | Regenerate the `files` and `layouts` lists in `theme.json` and `layout.json` from disk. `--check` reports drift without writing. |
| `npm run themes:validate -- <theme>` | Build, then run the app's own import validator on the result. |
| `npm run themes:pack -- <theme>` | Validate, then write `dist-zips/<id>.zip`, ready to import in the app. |
| `npm run themes:build` | Build every theme into `public/themes`. |
| `npm run themes:watch -- <theme>` | Rebuild on every change to `themes/<theme>/src`. |

`--all` works for validate and sync, and build and watch cover every theme when none is named.

**Create a theme.** Run `npm run themes:new -- --name "Field Notes" --fonts inter,ibm-plex-serif --headings ibm-plex-serif --body inter`
for a `themes/field-notes/` with a base shell, partials, a `page` layout, `styles.css`, generated
`font-faces.css` and a `theme.json` already in sync. Add layouts with `themes:layout`: an `item`
layout (one collection entry, shipping `card` and `full` partials) and a `list` layout (a collection
listing that renders items through the item layout). Read colours and fonts in `styles.css` through
the CSS variables declared in `appearanceSchema` (`var(--color-primary)`, `var(--font-headings)`) so
users can change them in the app. Run `themes:sync` after adding or removing files, then
`themes:validate`. To try it, run `themes:pack` and import the zip, or add the theme to `CORE_THEMES`
in `src/config/editorConfig.ts` and use `themes:watch`.

**Develop an existing theme.** Run `npm run dev` in one terminal and
`npm run themes:watch -- sparksite` in another, edit `themes/sparksite/src/`, and refresh. After
adding, renaming or deleting a partial or layout file, run `themes:sync`. Run `themes:validate`
before committing. A theme only appears in the app once it is in `CORE_THEMES`.

Fonts come from one catalogue, `scripts/themes/lib/fonts.js`, which generates the font pickers in
`theme.json`, the `--font-family-*` variables and `font-faces.css`. They load from the Fontsource CDN
(cdn.jsdelivr.net), which the validator trusts. The Claude skill in `.claude/skills/sparktype-theme`
covers the template context, helpers and import constraints. The renderer in
`src/core/services/renderer/` is the source of truth for both.

### Hosting

The app is deployed to Cloudflare Workers static assets at `app.sparktype.org`, configured in
`wrangler.jsonc` with response headers in `public/_headers`. The `deploy` job in
`.github/workflows/ci.yml` runs on pushes to `main` once the tests pass and needs the secrets
`CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`.

Importing from a URL reads the site directly, and goes through the import proxy when the site does
not allow that. The proxy is a separate Cloudflare Worker, kept in the
[`sparktype-project/proxy`](https://github.com/sparktype-project/proxy) repo.

### Notes

- **Editor**: TipTap 3.x (`src/components/editor/tiptap/`).
- **Edit protection**: `src/core/services/authPolicy.service.ts` is the single decision point
  (`requiresAuthentication(manifest)`). `manifest.auth` is
  preserved untouched through load, save, export, and backup.
- **Backups**: ZIP archives rooted at `_site/` (see `src/core/services/backup/backupFormat.ts`
  for the contract). Legacy archives carrying originals but no media index are still restored
  via the legacy-originals path; damaged archives are rejected before storage is touched.
- **Modules**: content slice composes `src/core/state/slices/content/`; renderer splits into
  focused modules behind `src/core/services/renderer/render.service.ts`; backups live under
  `src/core/services/backup/`; the GitHub provider splits under
  `src/core/services/publishing/github/`.


