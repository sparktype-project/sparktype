# Services Go/No-Go Spikes Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Answer the two go/no-go questions that gate the services backend before any core code is written: (A) does Better Auth with magic link and passkeys work on Hono under Cloudflare Workers with Postgres, and (B) which Resend OAuth scopes cover what the newsletter module needs.

**Architecture:** Two independent, throwaway spikes in `spikes/better-auth/` and `spikes/resend-oauth/`, each with its own `package.json`. Each ends in a findings document under `docs/spikes/` with a GO / GO-WITH-CAVEATS / NO-GO verdict per criterion and command output as evidence. Spike code is not carried into core; findings are.

**Tech Stack:** Node 26, pnpm, TypeScript (strict), Hono, wrangler (workerd), Better Auth, Postgres (docker compose), vitest.

**Spec:** `docs/services-design.md` (sections 3, 6.1, 7.5). Resend OAuth guide: https://resend.com/docs/guides/building-a-resend-oauth-client

## Global Constraints

- Spike code lives only under `spikes/<name>/`. Findings live only in `docs/spikes/<name>-findings.md`. Touch nothing else.
- No secrets committed. Config via `.env` (gitignored) with a committed `.env.example`.
- Never create cloud resources, deploy, register OAuth clients, create domains, or send email to real addresses. If a step needs live credentials, stop that step, write it into the findings as a human step, and continue with what can be done offline.
- Verify every library API against current official docs (context7 or the library's docs site), not memory. Record the version used.
- Evidence rule: every verdict cites the exact command and the relevant output.
- Commit on your own branch only. Do not push.

## Review Focus

1. Magic link reuse and expiry: a link used twice, or after expiry, must be rejected (Task A1).
2. Cross-origin browser calls: the Sparktype web app and the API are different origins, so credentialed CORS and cookie `SameSite` behavior must work, or the bearer-token alternative must be shown to work (Task A2).
3. Passkey registration for a brand-new email versus an existing account behaves sanely and does not allow account takeover (Task A2).
4. Concurrent refresh of one OAuth grant must not replay an old refresh token, because replay revokes the whole grant (Task B2).
5. A 500-entry manifest JSON body parses and responds under workerd without errors, with timing recorded (Task A3).

---

## Spike A: Better Auth on Workers and Postgres

### Task A1: Hono app with Better Auth magic link on workerd

**Files:**
- Create: `spikes/better-auth/package.json`, `wrangler.toml`, `docker-compose.yml`, `.env.example`, `src/auth.ts`, `src/db.ts`, `src/app.ts`, `src/worker.ts`, `test/magic-link.test.ts`

**Interfaces:**
- Produces: `createAuth(env: Env): ReturnType<typeof betterAuth>` in `src/auth.ts`; `createApp(env: Env): Hono` in `src/app.ts` mounting Better Auth at `/api/auth/*`; `Env = { DATABASE_URL: string; BETTER_AUTH_SECRET: string; BASE_URL: string }`.

- [ ] **Step 1:** Write failing test `magic link signs a user in`: request a link for `a@example.test`, capture the URL from a stubbed `sendMagicLink` (an in-memory outbox, no real email), GET it, assert a session cookie is set and `GET /api/auth/get-session` returns that email.
- [ ] **Step 2:** Run `pnpm test` and confirm it fails because the app does not exist.
- [ ] **Step 3:** Implement `createAuth`, `createApp` and `src/worker.ts` (default export `{ fetch }`). Postgres via Better Auth's supported Postgres adapter. Local Postgres from `docker-compose.yml`.
- [ ] **Step 4:** Add tests `magic link cannot be used twice` and `expired magic link is rejected` (expiry set to 1 second in test config). Run `pnpm test`; all three pass.
- [ ] **Step 5:** Run the same app under workerd with `pnpm wrangler dev` and repeat the sign-in with `curl`. Record command and output. If a Node-only dependency blocks workerd, record the exact error and the workaround.
- [ ] **Step 6:** If `NEON_DATABASE_URL` is present in `.env`, repeat Step 5 with the Neon serverless driver; otherwise note "not run, no credentials" in the findings. Commit.

### Task A2: Passkeys and cross-origin session

**Files:**
- Modify: `spikes/better-auth/src/auth.ts`, `src/app.ts`
- Create: `spikes/better-auth/test/passkey.test.ts`, `test/cross-origin.test.ts`, `test/e2e/passkey.spec.ts`

**Interfaces:**
- Consumes: `createAuth`, `createApp` from Task A1.
- Produces: passkey plugin enabled in `createAuth`; CORS middleware in `createApp` allowing a configured `ALLOWED_ORIGIN` with credentials.

- [ ] **Step 1:** Write failing e2e `passkey registers and signs in` using Playwright with a CDP virtual WebAuthn authenticator: sign in by magic link, register a passkey, sign out, sign in with the passkey, assert session email.
- [ ] **Step 2:** Enable the passkey plugin per current docs. Run the e2e against `wrangler dev`; it passes.
- [ ] **Step 3:** Write `passkey cannot be registered without a session` asserting the register endpoint returns 401 when unauthenticated (account-takeover check).
- [ ] **Step 4:** Write `credentialed request from another origin works`: page served from origin A calls the API on origin B with `credentials: 'include'`; assert the session is read. Record which cookie attributes were needed (`SameSite`, `Secure`).
- [ ] **Step 5:** If cookie auth fails cross-site on realistic deployments (different registrable domains), implement and test Better Auth's bearer-token approach instead, and record which one to use.
- [ ] **Step 6:** Commit.

### Task A3: Node parity, load shape and findings

**Files:**
- Create: `spikes/better-auth/src/node.ts`, `test/manifest-body.test.ts`, `docs/spikes/better-auth-findings.md`

**Interfaces:**
- Consumes: `createApp` from Task A1.
- Produces: `src/node.ts` serving the same app via `@hono/node-server`.

- [ ] **Step 1:** Run the full test suite against the Node entry; same results as workerd.
- [ ] **Step 2:** Write `500-entry manifest body is accepted` posting a generated JSON manifest (500 path-to-hash entries) to an authenticated echo route; assert 200 and record wall time under `wrangler dev`. State plainly that the 10 ms free-tier CPU limit cannot be measured locally and needs a deployed run by the user.
- [ ] **Step 3:** Write `docs/spikes/better-auth-findings.md`: a table of criteria (magic link works on workerd, passkey works on workerd, Postgres driver works, Neon driver works or not run, cross-origin session, Node parity, body handling) with verdict, evidence and versions; then gotchas and a one-paragraph recommendation. Commit.

---

## Spike B: Resend OAuth scope coverage

### Task B1: Read the API reference and record exact contracts

**Files:**
- Create: `docs/spikes/resend-oauth-findings.md` (draft)

- [ ] **Step 1:** Fetch and read, from resend.com/docs: the OAuth guide, and the API reference pages for authorize, token, register, revoke and list/revoke grants; Create Webhook; Send Batch Emails; List Domains; the multi-tenant knowledge-base page. Record exact URLs read.
- [ ] **Step 2:** In the findings, fill a table of capabilities against scopes: single send, batch send, list domains, get domain DNS status, create webhook, list webhooks, delete webhook. Columns: `emails:send`, `full_access`, source URL, "documented" or "unconfirmed".
- [ ] **Step 3:** Record the registration process for each client type (pre-registered, Client ID Metadata Document, dynamic) and anything that implies approval or manual contact with Resend.
- [ ] **Step 4:** Commit.

### Task B2: Harness with a mock server

**Files:**
- Create: `spikes/resend-oauth/package.json`, `src/pkce.ts`, `src/client.ts`, `src/refresh.ts`, `src/mock-server.ts`, `src/live.ts`, `test/pkce.test.ts`, `test/refresh.test.ts`, `.env.example`

**Interfaces:**
- Produces: `pkcePair(): { verifier: string; challenge: string }` (S256); `exchangeCode(cfg, code, verifier): Promise<TokenSet>`; `type TokenSet = { accessToken: string; refreshToken: string; expiresAt: number }`; `refreshGrant(store: GrantStore, grantId: string): Promise<TokenSet>` which serializes refreshes per grant and persists the new refresh token before returning; `interface GrantStore { lock(grantId: string, fn: () => Promise<T>): Promise<T>; get(id): Promise<TokenSet>; put(id, t: TokenSet): Promise<void> }`.

- [ ] **Step 1:** Write failing `pkce.test.ts`: `challenge` equals base64url(SHA-256(`verifier`)), verifier length is within RFC 7636 limits.
- [ ] **Step 2:** Write failing `refresh.test.ts` against the mock server (which rotates refresh tokens and revokes the grant on replay): `two concurrent refreshes of one grant produce one network refresh` and `the stored token after both is the newest one` and `a replayed old token is detected as a revoked grant`.
- [ ] **Step 3:** Implement `src/pkce.ts`, `src/client.ts`, `src/refresh.ts` (in-memory `GrantStore` with a per-key mutex for the spike; note that production uses a Postgres row lock) and `src/mock-server.ts`. Run `pnpm test`; all pass.
- [ ] **Step 4:** Implement `src/live.ts`, a CLI that, given `.env` values, runs the real flow (loopback redirect, PKCE) and then probes each capability in the Task B1 table, printing HTTP status per probe and per scope. It must send only to `delivered@resend.dev` and must never run without explicit env credentials.
- [ ] **Step 5:** Commit.

### Task B3: Runbook and findings

**Files:**
- Modify: `docs/spikes/resend-oauth-findings.md`
- Create: `spikes/resend-oauth/RUNBOOK.md`

- [ ] **Step 1:** Write `RUNBOOK.md`: exact human steps to register a test client with Resend, set `.env`, run `pnpm live`, and what output to send back.
- [ ] **Step 2:** Finish the findings: verdict per criterion (batch covered by `emails:send`? webhook creation by `full_access`? registration path?), what is documented versus what only the live run can confirm, and a recommendation (OAuth, API key fallback, or both).
- [ ] **Step 3:** Commit.
