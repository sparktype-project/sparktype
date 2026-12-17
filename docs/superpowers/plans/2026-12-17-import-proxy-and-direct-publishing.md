# Import Proxy and Direct Publishing Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make importing from a URL, backup URL or GitHub work again, remove publishing tokens from backups, and publish sites of any practical size to Netlify without a proxy.

**Architecture:** A small standalone Cloudflare Worker in `sparktype-project/proxy` fetches public site files and backup zips when the browser is blocked from reading them. The app tries the site directly first. GitHub import and Netlify publishing call those services' APIs straight from the browser, so neither uses a proxy.

**Tech Stack:** TypeScript, Vitest, React 19, JSZip, Cloudflare Workers (Wrangler), Netlify API, GitHub REST API.

**Spec:** The Design section below. There is no separate spec document.

## Design

**Why imports broke.** The app calls `/.netlify/functions/remote-import`. Since the move to Cloudflare, that path returns the app's `index.html` with status 200, which the importer tries to parse as JSON.

**Decisions**

| Decision | Reason |
|---|---|
| The importer reads public sites and backups only. It never requests or keeps `secrets.json`. | Site source files must contain no private data. |
| New backups contain no `secrets.json`. Old backups opened from a local file still restore their secrets. | Backups should be safe to store or host anywhere. |
| Importing over an existing site keeps the secrets already saved on the device when the import has none. | Otherwise restoring a new backup would wipe the saved token. |
| The proxy is a standalone Worker at `https://proxy.sparktype.org`. | Fetched content never shares an origin with the app, so it can't reach site data in browser storage. |
| The app tries a direct request first, then the proxy. | Sites that allow direct reads use no proxy capacity. |
| Published sites include a `_headers` file allowing reads of `/_site/*`. | Netlify and Cloudflare honour it, so those sites import directly. |
| Netlify publishing uses file digest deploys from the browser. | Removes the 6MB limit and keeps tokens away from our servers. Netlify's API sends `Access-Control-Allow-Origin: *`. |
| Render is not used. | Its free plan sleeps, and nothing here needs a long-running server. |

**Out of scope:** importing private GitHub repositories, upload percentage in the publish dialog, Sparktype Cloud serving headers.

**Delivery:** four parts, each shippable alone. Part A deploys before Part C merges. Parts B and D are independent.

| Part | Tasks | Repo |
|---|---|---|
| A. Proxy | 1, 2 | `sparktype-project/proxy` |
| B. Backups | 3 | `sparktype` |
| C. Import | 4, 5, 6, 7 | `sparktype` |
| D. Netlify publishing | 8, 9 | `sparktype` |

## Global Constraints

- In `sparktype`, work in a new git worktree on a branch off `main`. The main checkout has someone's uncommitted e2e changes: leave them alone.
- Stage only the files each task names. Never commit `pnpm-lock.yaml` or `pnpm-workspace.yaml`.
- Node 22. No new runtime dependencies in `sparktype`.
- Before each `sparktype` commit, `npm run lint` and `npm run build` pass. Before each part is finished, `npm test` passes.
- Proxy URL: `https://proxy.sparktype.org`. App override: `VITE_SPARKTYPE_PROXY_URL`.
- Never log or store tokens. Never forward cookies, `Authorization` or any client header through the proxy.
- Proxy limits: 5 redirects, 100MB per response, 600 requests per minute per client IP.
- Netlify limits: 500 API requests per minute, so start uploads at least 130ms apart.
- User-facing copy: sentence case, plain words, says what to do next.

## Review Focus

- **A host that returns its home page for every URL (status 200, HTML).** The user sees "This address isn't a Sparktype site", not a JSON error. Pinned in Task 5.
- **Restoring a token-free backup over a site with a saved token.** The token survives. Pinned in Task 3.
- **A public URL that redirects to a private address.** The proxy refuses it at the redirect. Pinned in Task 1.
- **Netlify returns 429 or drops a connection halfway through a large upload.** The file is retried, and a deploy with any missing file never reports success. Pinned in Task 8.
- **Two files with identical contents.** Netlify lists that hash once; publish uploads it once and still succeeds. Pinned in Task 8.

---

## Part A: Proxy

### Task 1: Proxy Worker

**Files** (in `~/Sites/sparktype-netlify-proxy`, the local checkout of the empty GitHub repo):
- Create: `src/index.ts`, `src/target.ts`, `src/limitBody.ts`, `wrangler.jsonc`, `tsconfig.json`, `test/index.test.ts`, `test/target.test.ts`
- Modify: `package.json`, `README.md`
- Delete: `functions/netlify-deploy.js`, `netlify.toml`

**Interfaces:**
- Produces: `GET https://proxy.sparktype.org/fetch?url=<encoded URL>`.
  - Reached the target: target's status, body streamed, header `X-Sparktype-Proxy: ok`.
  - Proxy refused or failed: JSON `{ "error": string }`, header `X-Sparktype-Proxy: error`.

- [ ] **Step 1: Preserve the old function.** It has never been committed, and this is its only source. Commit the existing files as they are (`.netlify` is already ignored), then tag the commit `netlify-function`.

```bash
git add .gitignore README.md functions/netlify-deploy.js netlify.toml package.json
git commit -m "chore: keep the original Netlify publishing proxy"
git tag netlify-function
```

- [ ] **Step 2: Set up the Worker project.** Match the dev dependency versions in `~/Sites/sparktype-services/worker/package.json` for `typescript`, `vitest`, `wrangler` and `@cloudflare/workers-types`. Package name `sparktype-proxy`; scripts `test`, `typecheck`, `dev`, `deploy`. Remove the old function and `netlify.toml`. `wrangler.jsonc`:

```jsonc
{
  "name": "sparktype-proxy",
  "main": "src/index.ts",
  "compatibility_date": "2026-12-17",
  "workers_dev": false,
  "preview_urls": false,
  "routes": [{ "pattern": "proxy.sparktype.org", "custom_domain": true }],
  "vars": { "ALLOWED_ORIGINS": "https://app.sparktype.org,http://localhost:5173" },
  "ratelimits": [
    { "name": "RATE_LIMITER", "namespace_id": "1001", "simple": { "limit": 600, "period": 60 } }
  ]
}
```

- [ ] **Step 3: Write failing tests for `test/target.test.ts`.**

```ts
test.each([
  'https://example.com/_site/manifest.json',
  'https://example.com/blog/_site/content/home.md',
  'http://example.com/backups/My-Site.ZIP',
])('allows %s', (url) => expect(parseTarget(url).ok).toBe(true));

test.each([
  ['not a url'], ['ftp://example.com/_site/a'], ['https://user:pw@example.com/_site/a'],
  ['https://example.com:8443/_site/a'], ['https://example.com/index.html'],
  ['http://localhost/_site/a'], ['http://foo.local/_site/a'], ['http://foo.internal/_site/a'],
  ['http://127.0.0.1/_site/a'], ['http://2130706433/_site/a'], ['http://10.0.0.1/_site/a'],
  ['http://169.254.169.254/_site/a'], ['http://[::1]/_site/a'],
  ['https://proxy.sparktype.org/_site/a'],
])('refuses %s', (url) => expect(parseTarget(url).ok).toBe(false));

test('a redirect may leave the _site path but not the public internet', () => {
  expect(isPublicHttpUrl(new URL('https://cdn.example.com/file?id=1'))).toBe(true);
  expect(isPublicHttpUrl(new URL('http://192.168.0.1/'))).toBe(false);
});
```

- [ ] **Step 4: Run `npx vitest run test/target.test.ts`.** Expected: FAIL, module not found.

- [ ] **Step 5: Implement `src/target.ts`.**
  - `parseTarget(raw: string | null): { ok: true; url: URL } | { ok: false; error: string }`: requires `isPublicHttpUrl` plus a path containing `/_site/` or ending `.zip` (case-insensitive).
  - `isPublicHttpUrl(url: URL): boolean`: http or https, no credentials, default port, and not `localhost`, `*.localhost`, `*.local`, `*.internal`, `proxy.sparktype.org` or any IP literal. `new URL` normalises forms like `2130706433` to dotted IPv4, so test the parsed hostname.

- [ ] **Step 6: Write failing tests for `test/index.test.ts`.** Call `handleRequest(request, env, fetchImpl)` with a stub fetch and a stub `RATE_LIMITER`. Assert:
  - Allowed `Origin`: status 200, body matches, `Access-Control-Allow-Origin` equals that origin, `Vary: Origin`, `X-Sparktype-Proxy: ok`.
  - Missing or other `Origin`: 403, and `fetchImpl` not called.
  - `POST`: 405. `OPTIONS` from an allowed origin: 204. Unknown path: 404 with `X-Sparktype-Proxy: error`.
  - HTML upstream: response has `Content-Type: application/octet-stream`, `X-Content-Type-Options: nosniff`, `Content-Disposition: attachment`, `Content-Security-Policy: sandbox; default-src 'none'` and `Cache-Control: no-store`.
  - Request headers sent upstream contain no `cookie` or `authorization`, even when the client sends them. Upstream `set-cookie` is not returned.
  - Upstream 404 is passed on as 404 with `X-Sparktype-Proxy: ok`.
  - Redirect to `http://127.0.0.1/`: 400, and `fetchImpl` called once. A sixth redirect: 502.
  - `Content-Length` over 100MB: 413. A stream with no length that passes the limit errors while being read.
  - Rate limiter returns `success: false`: 429, keyed on `CF-Connecting-IP`.
  - `fetchImpl` rejects: 502 with a JSON error.

- [ ] **Step 7: Run `npm test`.** Expected: `index.test.ts` FAILS.

- [ ] **Step 8: Implement.**
  - `src/limitBody.ts`: `limitBody(body: ReadableStream<Uint8Array>, maxBytes: number): ReadableStream<Uint8Array>`, using a counting `TransformStream`. Never buffer the body.
  - `src/index.ts`: `handleRequest(request: Request, env: Env, fetchImpl?: typeof fetch): Promise<Response>` and the default export. Use `redirect: 'manual'`, resolve `Location` against the current URL, and check `isPublicHttpUrl` at every hop. Add `Access-Control-Expose-Headers: X-Sparktype-Proxy`. Errors carry the CORS headers too when the origin is allowed.

- [ ] **Step 9: Run `npm test && npm run typecheck`.** Expected: PASS.

- [ ] **Step 10: Rewrite `README.md`.** Cover what the proxy is for, the endpoint, its limits, and how to run and deploy it. Say that the origin check stops other websites using it but not scripts, which is why the path rule and rate limit exist.

- [ ] **Step 11: Commit** as `feat: add the import proxy Worker`.

### Task 2: Publish and deploy the proxy

**Files:**
- Create: `.github/workflows/ci.yml`

**Needs Matt:** approval to rename the repo and deploy; repo secrets `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`.

- [ ] **Step 1: Add the workflow.** On pull requests and pushes to `main`: install, typecheck, test. A `deploy` job needs those to pass, runs only on pushes to `main`, and uses `cloudflare/wrangler-action@v4`.
- [ ] **Step 2: Test locally.** Run `npx wrangler dev --port 8788`, then:

```bash
curl -si -H 'Origin: https://app.sparktype.org' \
  'http://localhost:8788/fetch?url=https%3A%2F%2Fwww.sparktype.org%2F_site%2Fmanifest.json' | head -20
```

Expected: 200, `X-Sparktype-Proxy: ok`, then JSON containing `"siteId": "sparktype-li2pc"`.

- [ ] **Step 3: With Matt's approval,** rename the repo, update the remote, commit and push `main` and the tag.

```bash
gh repo rename proxy --repo sparktype-project/netlify-proxy
git remote set-url origin git@github.com:sparktype-project/proxy.git
git add .github/workflows/ci.yml && git commit -m "ci: test and deploy the proxy"
git push -u origin main && git push origin netlify-function
```

- [ ] **Step 4: Repeat the Step 2 request against `https://proxy.sparktype.org`.** Same result. Without the `Origin` header, expect 403.
- [ ] **Step 5: Check CPU time.** Fetch a zip of at least 20MB through the proxy, then look at the Worker's metrics in Cloudflare. Expected: no "exceeded CPU" errors against the free plan's 10ms. If there are, stop and discuss the paid plan with Matt.

---

## Part B: Backups

### Task 3: Remove secrets from backups

**Files:**
- Modify: `src/core/services/backup/backupExport.ts`, `src/core/services/backup/backupFormat.ts`, `src/pages/HomePageDashboard.tsx` (`finishImport`), `src/features/editor/components/LeftSidebar.tsx`
- Test: `src/core/services/__tests__/siteBackup.roundtrip.integration.test.ts`, `src/core/services/__tests__/siteBackup.service.test.ts`, `src/pages/__tests__/HomePageDashboard.restore.integration.test.tsx`, `src/features/editor/components/__tests__/LeftSidebar.test.tsx`

**Interfaces:**
- Produces: in `finishImport`, secrets that are missing or `{}` mean "none supplied", so the device's saved secrets are kept. Tasks 5 to 7 rely on this by returning `secrets: {}`.

- [ ] **Step 1: Write failing tests.**
  - Round trip: for a site with `accessToken: 'token-1'`, the zip has no `_site/secrets.json`, no text entry contains `token-1`, and `imported.secrets` equals `{}`. This replaces the existing "Secrets travel in the archive" assertion.
  - Service: a zip that does contain `_site/secrets.json` still returns those secrets from `importSiteFromZip`.
  - Dashboard: a site on the device has a Netlify token; restoring a token-free backup over it leaves `loadSiteSecretsFromDb(siteId)` unchanged. Restoring an old backup that has secrets replaces them.
  - Sidebar: for a site with `manifest.auth`, clicking "Export site backup" calls `downloadSiteBackup` straight away with no dialog. Remove the credential-warning tests.

- [ ] **Step 2: Run the four files with `npx vitest run <paths>`.** Expected: the new tests FAIL, except the old-backup service test, which already passes.

- [ ] **Step 3: Implement.**
  - Export: stop writing `SECRETS_FILE`. Keep the constant, because the reader still uses it.
  - `backupFormat.ts` comment: mark `secrets.json` as legacy, read but never written.
  - `finishImport`: read the saved secrets before `deleteSiteAndState`, then save the imported secrets if there are any, or the previous ones if not.
  - `LeftSidebar.tsx`: use the plain export button for every site and remove the warning dialog. Its claim is no longer true: `manifest.auth` holds only public passkey details, which published sites already include. Remove unused imports.

- [ ] **Step 4: Run the same tests.** Expected: PASS.
- [ ] **Step 5: Commit** as `feat(backup): leave publishing tokens out of backups`.

---

## Part C: Import

### Task 4: Fetch remote files directly, with proxy fallback

**Files:**
- Create: `src/core/services/import/remoteFetcher.ts`, `src/core/libraries/concurrency.ts`
- Modify: `src/core/services/sync/syncOps.ts:76` (move `forEachWithConcurrency` to the new library file, unchanged, and import it)
- Test: `src/core/services/import/__tests__/remoteFetcher.test.ts`

**Interfaces:**
- Consumes: the proxy endpoint and `X-Sparktype-Proxy` header from Task 1.
- Produces:
  - `type RemoteFetcher = (url: string) => Promise<Response>`
  - `createRemoteFetcher(): RemoteFetcher`
  - `forEachWithConcurrency`, exported with its existing signature

- [ ] **Step 1: Write failing tests** with a stubbed global `fetch`:
  - Direct success: one call, with `{ credentials: 'omit' }`, and no proxy call.
  - Direct 404: returned as it is, with no proxy call.
  - Direct `TypeError`: the second call goes to `https://proxy.sparktype.org/fetch?url=` plus the encoded URL.
  - After one direct failure, the next file on the same origin goes straight to the proxy. A different origin is still tried directly.
  - Proxy response with `X-Sparktype-Proxy: error` and `{ error: 'Too many requests' }`: rejects with `The import service couldn't fetch this file: Too many requests`.
  - Proxy response without that header, or a proxy network failure: rejects with `The import service isn't available right now. Try again in a few minutes.`
- [ ] **Step 2: Run `npx vitest run src/core/services/import`.** Expected: FAIL, module not found.
- [ ] **Step 3: Implement.** Read the base URL from `import.meta.env.VITE_SPARKTYPE_PROXY_URL || 'https://proxy.sparktype.org'`. Blocked origins are remembered per fetcher, not globally.
- [ ] **Step 4: Run those tests and `npx vitest run src/core/services/sync`.** Expected: PASS.
- [ ] **Step 5: Commit** as `feat(import): fetch sites directly and fall back to the proxy`.

### Task 5: Rebuild site URL import on the new fetcher

**Files:**
- Create: `src/core/services/import/importFromUrl.ts`
- Modify: `src/core/services/remoteImport.service.ts` (move URL import out and re-export it; remove `REMOTE_IMPORT_PROXY_PATH`), `src/pages/HomePageDashboard.tsx`, `vite.config.ts`, `README.md`
- Delete: `netlify/functions/remote-import.mjs`, `src/dev/remoteImportProxyPlugin.ts`
- Test: `src/core/services/__tests__/remoteImport.service.test.ts`

**Interfaces:**
- Consumes: `createRemoteFetcher`, `forEachWithConcurrency` (Task 4).
- Produces: `importSiteFromUrl(siteUrl, authenticate?)` with its current parameters, returning `ImportResult`, which gains `missingImages?: string[]`.

- [ ] **Step 1: Update and add failing tests.** Keep the existing cases, with the fetch mock updated for direct requests. Add:
  - `www.example.com/site` with no scheme is fetched as `https://www.example.com/site/`.
  - The manifest URL returns `<!doctype html>` with status 200: rejects with `Failed to import site from URL: This address isn't a Sparktype site. Check the address and try again.`
  - `secrets.json` is never requested, and `result.secrets` equals `{}` even when the remote has one.
  - A listed image that returns 404: the import succeeds and `missingImages` equals `['assets/originals/photo.jpg']`.
  - With 20 content files, no more than 6 requests are in flight at once, and more than 1 is.
- [ ] **Step 2: Run the test file.** Expected: the new cases FAIL.
- [ ] **Step 3: Implement.** Fetch content, theme files, layouts and images with a concurrency of 6. Keep the required and optional rules and the existing error text. Both GitHub and site imports go through `processSiteZip`, so make it always return `secrets: {}` and update its test.
- [ ] **Step 4: Report missing images.** After a successful import, show a warning toast: `1 image couldn't be found on the site and wasn't imported.` or `{n} images couldn't be found on the site and weren't imported.`
- [ ] **Step 5: Remove the old proxy code** from `vite.config.ts` and the deleted files. In the README, replace the "remote import is unavailable" sentence with a pointer to the `proxy` repo, and document `VITE_SPARKTYPE_PROXY_URL`.
- [ ] **Step 6: Run `npm test`, then `grep -rn "netlify/functions/remote-import" src vite.config.ts README.md`.** Expected: PASS, then no matches.
- [ ] **Step 7: Check it for real.** Run `npm run dev` and import `www.sparktype.org`. Expected: home, about and post-1 open in the editor, with 3 images and a warning about 1 missing image. The site's logo SVG isn't published, so that warning is correct.
- [ ] **Step 8: Commit** as `fix(import): import live sites through the new proxy`.

### Task 6: Import backups from a URL, and allow direct reads of published sites

**Files:**
- Modify: `src/core/services/import/importFromUrl.ts`, `src/core/components/ImportModal.tsx`, `src/core/services/siteBuilder.service.ts`, `src/core/services/seo/redirects.ts:4`
- Create: `src/core/services/builder/headers.builder.ts`
- Test: `src/core/services/__tests__/remoteImport.service.test.ts`, `src/core/services/builder/__tests__/headers.builder.test.ts`, `src/core/services/seo/__tests__/redirects.test.ts`

**Interfaces:**
- Consumes: `importSiteFromZip(zipFile: File)` from `siteBackup.service`.
- Produces: `generateHeadersFile(bundle: SiteBundle): void`

- [ ] **Step 1: Write failing tests.**
  - `https://example.com/backups/site.ZIP?x=1` imports through `importSiteFromZip`, keeps the query string, and makes one request.
  - A backup URL containing `secrets.json` with a token returns `secrets: {}`.
  - A `.zip` URL that returns HTML rejects with `Failed to import site from URL: This file isn't a Sparktype backup. Check the address and try again.`
  - `generateHeadersFile` sets `bundle['_headers']` to exactly `/_site/*\n  Access-Control-Allow-Origin: *\n`.
  - `_headers` is a reserved redirect output.
- [ ] **Step 2: Run the three files.** Expected: FAIL.
- [ ] **Step 3: Implement.** Check for `.zip` on the parsed pathname before normalising the site URL. Call `generateHeadersFile` beside `generateRedirectFiles`. Update any existing tests that list every file in the bundle.
- [ ] **Step 4: Update the import dialog.** Description: `Enter the address of a published Sparktype site, or a link to a backup .zip file.` Label: `Site or backup URL`. Placeholder: `https://example.com`.
- [ ] **Step 5: Run `npm test`.** Expected: PASS.
- [ ] **Step 6: Commit** as `feat(import): import backups from a URL`.

### Task 7: Import from GitHub without a proxy

**Files:**
- Create: `src/core/services/import/importFromGitHub.ts`
- Modify: `src/core/services/remoteImport.service.ts` (move GitHub import out and re-export it; delete `downloadData` and the archive code), `src/core/components/ImportModal.tsx`
- Test: `src/core/services/import/__tests__/importFromGitHub.test.ts`

**Interfaces:**
- Consumes: `forEachWithConcurrency`, `processSiteZip`, `parseGitHubUrl`, and `isSafeRelativePath` from `backupFormat`.
- Produces: `importSiteFromGitHub(repoUrl: string, branch?: string): Promise<ImportResult>` (signature unchanged)

**Requests, in order** (GitHub allows 60 unauthenticated API requests an hour per IP, and this uses 3):
1. `GET https://api.github.com/repos/{owner}/{repo}/commits/{branch or HEAD}` for the commit SHA and root tree SHA
2. `GET .../git/trees/{root tree SHA}` to find the `_site` folder
3. `GET .../git/trees/{_site tree SHA}?recursive=1` for its files
4. `GET https://raw.githubusercontent.com/{owner}/{repo}/{commit SHA}/_site/{path}` for each file

- [ ] **Step 1: Write failing tests.**
  - Imports text and binary files with bytes unchanged, all from the same commit SHA.
  - No branch given: requests `HEAD`. `feature/x` is encoded as one path segment in request 1.
  - `secrets.json` is never downloaded.
  - Errors, each after the `Failed to import site from GitHub: ` prefix:
    - No `_site` folder: `No _site folder found in this repository. Make sure it contains a published Sparktype site.`
    - 404: `Repository or branch not found. Private repositories can't be imported.`
    - 403 or 429: `GitHub's hourly limit has been reached. Try again later.`
    - `truncated: true`: `This site has too many files to import from GitHub. Import it from its web address instead.`
- [ ] **Step 2: Run the file.** Expected: FAIL.
- [ ] **Step 3: Implement** with a download concurrency of 6. A failed download fails the import.
- [ ] **Step 4: Update the branch help text** to `Leave empty to use the repository's default branch.`
- [ ] **Step 5: Run `npm test`,** then import a public repo that contains a `_site` folder using `npm run dev`. Expected: PASS, and the site opens with its images.
- [ ] **Step 6: Commit** as `feat(import): read GitHub repositories directly`.

---

## Part D: Netlify publishing

### Task 8: Publish straight to Netlify

**Files:**
- Create: `src/core/services/publishing/netlify/netlifyApiClient.ts`, `src/core/services/publishing/netlify/netlifyDeployment.ts`
- Modify: `src/core/services/publishing/netlify.service.ts`
- Test: `src/core/services/publishing/netlify/__tests__/netlifyApiClient.test.ts`, `src/core/services/publishing/netlify/__tests__/netlifyDeployment.test.ts`, `src/core/services/publishing/__tests__/netlify.service.test.ts`

**Interfaces:**
- Consumes: `forEachWithConcurrency` (Task 4). If Part D ships first, do that extraction here.
- Produces:

```ts
interface NetlifyDeploy { id: string; state: string; required: string[]; url?: string; errorMessage?: string }

class NetlifyApiClient {
  constructor(apiToken: string)
  verifyToken(): Promise<void>                                                   // GET /user
  createSite(name?: string): Promise<{ id: string; name: string }>               // POST /sites
  createDeploy(siteId: string, files: Record<string, string>): Promise<NetlifyDeploy>  // async: true
  getDeploy(siteId: string, deployId: string): Promise<NetlifyDeploy>
  uploadFile(deployId: string, path: string, body: string | Uint8Array): Promise<void>
}

deployFiles(
  client: NetlifyApiClient,
  siteId: string,
  files: Map<string, string | Uint8Array>,
  onUploaded?: () => void,
): Promise<{ deployId: string; url?: string }>
```

- [ ] **Step 1: Write failing client tests.**
  - Every request goes to `https://api.netlify.com/api/v1` with the bearer token. Uploads use `PUT` and `application/octet-stream`, and `blog/my post.html` is sent as `blog/my%20post.html`.
  - 429 waits for `Retry-After` and retries. 500 and `TypeError` retry with increasing delays. All stop after 5 attempts. Use fake timers.
  - `createSite` and `createDeploy` are not retried after a `TypeError` or 500, because the first attempt may have worked.
  - 401 is not retried and rejects with `Netlify didn't accept this API token. Check it in Publishing settings.`
  - Site names are cleaned with the same rules as `sanitizeSiteName` in the old function: `My Blog!` becomes `my-blog`.
- [ ] **Step 2: Write failing deployment tests.**
  - The digest maps `/index.html` to the correct SHA-1, for both strings and bytes.
  - Only files in `required` are uploaded. Two paths with the same hash cause one upload.
  - `preparing` is polled until the required list is available. After uploading, it polls until `ready`.
  - Nothing required and `ready`: succeeds with no uploads.
  - State `error`: rejects with Netlify's `error_message`. One upload that keeps failing: rejects.
  - A path containing `#` or `?` rejects before any request and names the file.
  - A 10MB file is uploaded, not skipped.
  - Upload starts are at least 130ms apart.
- [ ] **Step 3: Run `npx vitest run src/core/services/publishing/netlify`.** Expected: FAIL.
- [ ] **Step 4: Implement both modules.** Use `crypto.subtle.digest('SHA-1', …)`, 6 uploads at once, polls every 2 seconds, and a 10-minute limit for each polling stage. The timeout message is `Netlify is taking longer than expected. Check the deploy in your Netlify dashboard.` The URL is `deploy_ssl_url`, then `deploy_url`, as now.
- [ ] **Step 5: Update the provider tests.** Replace the proxy stubs with API stubs. Keep the current step event order, with `upload:completed` sent from `onUploaded` and `finalise` covering the wait for `ready`. Test that a new site's ID and name are saved to the manifest **before** the upload starts, so a failed first publish doesn't create a second site next time.
- [ ] **Step 6: Implement the provider changes.** `deploy` builds files, creates a site if needed, then calls `deployFiles`. `validateConfig` calls `verifyToken`. Delete the zip, base64 and proxy code, including `createOptimizedZip`, which silently leaves out files over 2MB.
- [ ] **Step 7: Run `npm test`.** Expected: PASS.
- [ ] **Step 8: Test a real publish. Needs Matt's Netlify token,** entered by Matt in the app. On a throwaway Netlify site:
  1. Publish a site with more than 10MB of images, including one over 2MB. All pages and images load.
  2. Change one page and publish again. The network panel shows only changed files uploading.
  3. Run `curl -sI <site>/_site/manifest.json`. It includes `access-control-allow-origin: *` (needs Task 6).
- [ ] **Step 9: Commit** as `feat(publishing): publish to Netlify directly from the browser`.

### Task 9: Remove the publishing proxy

**Files:**
- Delete: `proxy-server/`, `src/core/services/publishing/netlifyProxy.service.ts`
- Modify: `src/pages/sites/settings/publishing/providerConfig.ts`, `src/pages/sites/settings/publishing/ProviderFields.tsx`, `src/pages/sites/settings/PublishingPage.tsx`, `src/core/services/siteSecrets.service.ts`, `src/core/services/publishing/connectionTest.ts`
- Test: `src/pages/sites/settings/publishing/__tests__/providerConfig.test.ts`, `src/pages/sites/settings/__tests__/PublishingPage.test.tsx`

- [ ] **Step 1: Write failing tests.**
  - `buildPublishingSecrets` for Netlify with token `tok` returns `{ publishing: { netlify: { apiToken: 'tok' } } }`, and drops any saved `proxySettings`.
  - Netlify with no token returns `null`.
  - The Netlify settings show no "Proxy URL" field.
- [ ] **Step 2: Run both files.** Expected: FAIL.
- [ ] **Step 3: Remove** `DEFAULT_PROXY_URL`, `customProxyUrl`, `proxySettings`, the Proxy Settings section, and the unused `siteId` argument to `validateConfig`.
- [ ] **Step 4: Run `npm test`, then `grep -rniE "proxyUrl|proxySettings|sparktype-proxy" src`.** Expected: PASS, then no matches.
- [ ] **Step 5: Commit** as `refactor(publishing): remove the Netlify publishing proxy`.

---

## After release (Matt)

- Delete the `sparktype-proxy` site on Netlify once the Part D release has been live for a week, so open tabs running the old version keep working.
- Take down any old backup that is online, and replace the tokens inside it.
- Republish `www.sparktype.org` after Part C so it can be imported without the proxy.
