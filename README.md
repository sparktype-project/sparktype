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

### Developing themes

Bundled themes (`sparksite`, `sparkdocs`) live in the sibling `sparktype-themes` repo and are copied
into `public/themes/`. That repo has generators (`new:theme`, `new:layout`), a `watch` loop that
copies changes in, and `validate`/`pack` commands that run this app's own import validator
(`themeValidation.service`), so keep both repos side by side. A theme copied into
`public/themes/` is not listed until it is added to `CORE_THEMES` in `src/config/editorConfig.ts`.
See that repo's README for the walkthroughs. The renderer in `src/core/services/renderer/` is the
source of truth for template context and helpers.

### Hosting

The app is deployed to Cloudflare Workers static assets at `app.sparktype.org`, configured in
`wrangler.jsonc` with response headers in `public/_headers`. The `deploy` job in
`.github/workflows/ci.yml` runs on pushes to `main` once the tests pass and needs the secrets
`CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`. Cross-origin remote import is unavailable in
production until its proxy (`netlify/functions/remote-import.mjs`) is rehosted.

### Notes

- **Editor**: TipTap 3.x (`src/components/editor/tiptap/`).
- **Edit protection**: `src/core/services/authPolicy.service.ts` is the single decision point
  (`requiresAuthentication(manifest)`, `hasStoredEditProtection(manifest)`). `manifest.auth` is
  preserved untouched through load, save, export, and backup.
- **Backups**: ZIP archives rooted at `_site/` (see `src/core/services/backup/backupFormat.ts`
  for the contract). Legacy archives carrying originals but no media index are still restored
  via the legacy-originals path; damaged archives are rejected before storage is touched.
- **Modules**: content slice composes `src/core/state/slices/content/`; renderer splits into
  focused modules behind `src/core/services/renderer/render.service.ts`; backups live under
  `src/core/services/backup/`; the GitHub provider splits under
  `src/core/services/publishing/github/`.


