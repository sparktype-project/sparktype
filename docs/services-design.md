# Sparktype Services: design spec (draft)

Status: draft for review. No code has been written. This will move into the `sparktype-services` repo once it exists.

## 1. Goal

Sparktype stays a browser-based static site generator. A separate, optional services backend adds:

- Persistent storage of site content, so a site can be opened in any browser.
- Server-side deploy from that storage to Netlify or GitHub, replacing the current CORS proxy.
- A newsletter with subscribers owned by the service.
- Later: ActivityPub (and Bluesky via Bridgy Fed).

It is not a host. Sites are still published to Netlify or GitHub. It is offered hosted, and can be self-deployed.

## 2. Decisions

| Area | Decision |
| --- | --- |
| Repo | Separate repo, `sparktype-services`. Shared payload and signing types stay small. |
| Auth | Better Auth, magic link (sent via Resend) plus passkeys. |
| Database | Neon Postgres hosted, Postgres in Docker for self-host. One SQL dialect. |
| Compute | Hono. Cloudflare Workers hosted, Node in Docker for self-host. |
| Queue | Cloudflare Queues hosted, Postgres-backed or in-process queue for self-host. Behind one interface. |
| File storage | R2 hosted, S3-compatible (MinIO or disk) for self-host. Behind one interface. |
| Store model | Content-addressed files plus versioned manifests. Keep the last N manifests. Stale pushes are rejected. |
| Uploads | Browser uploads directly to R2 with presigned URLs. Workers never handle file bodies. |
| Deploy | Server-side, chunked through the queue. GitHub via a GitHub App, Netlify via OAuth. |
| Newsletter | Service owns subscribers. Pluggable sender, Resend first. For now each user connects their own Resend account with a verified custom domain. |
| Newsletter trigger | On deploy, for posts flagged "send as email". Per-post toggle with a site default. Idempotency key per issue. |
| Build order | 1. Core. 2. Newsletter. 3. ActivityPub and Bluesky. |

## 3. Open decisions

- Value of N for retained manifests.
- Whether self-host offers a personal-access-token fallback for GitHub and Netlify.
- Testing approach (proposal: unit tests plus a local integration suite run against both runtimes).
- Better Auth on Workers: Spike A says GO with Docker Postgres (magic link, passkeys, Node parity). The Neon serverless driver also passed on workerd (magic link, passkeys, 500-entry manifest) against a throwaway Neon project, since deleted; auth requests took roughly 200 to 650 ms each from here, so measure latency from a deployed Worker. Deployed CPU measurement (2026-12-07): auth requests took roughly 10 to 70 ms CPU, so the 10 ms free-tier limit does not hold for auth routes. Plan for Workers Paid, or test Neon HTTP mode or Hyperdrive to cut CPU. Still open: the cross-origin strategy (bearer tokens are the proven option; cookies need `SameSite=None; Secure`). Postgres client must be created per request on workers; Hyperdrive was suggested for pooling but not verified here.
- Resend connection method: OAuth or API key. Resend does offer OAuth (see 7.5). Needs a spike before choosing: does `emails:send` cover `POST /emails/batch`, can a `full_access` token create webhooks, and how is a client registered and approved.
- Neon free-plan suspension behavior when compute hours run out. Sources disagreed.

## 4. Architecture

```
Browser (Sparktype)
  |  session cookie (Better Auth)
  v
Hono app (Workers or Node)
  |-- Postgres (Neon / Docker): accounts, sites, manifest pointers, subscribers, issues, deliveries
  |-- Object store (R2 / S3): content blobs, manifests, built output
  |-- Queue (Cloudflare Queues / local): deploy chunks, email batches
  |-- External: GitHub App, Netlify OAuth, Resend
```

Rules:

- Every table that holds tenant data carries `site_id`, and every query is scoped by it. Postgres row-level security is a second layer.
- Workers do routing and metadata only. File bodies go browser to R2 directly.
- Anything that talks to Netlify or GitHub, or sends email, runs as chunked queue jobs, not inside a request.
- Runtime differences live in two adapters: queue and object storage. Keep both thin from the start.

## 5. Free-tier fit (as of this research)

| Service | Free allowance | Our usage |
| --- | --- | --- |
| Workers | 100k requests/day, 10 ms CPU, 50 subrequests per request | Routing and JSON only. Chunk deploys. |
| Queues | 10k operations/day, 24 h retention | Newsletter of 10k subscribers is roughly 100 messages. |
| R2 | 10 GB, 1M writes/month, 10M reads/month, free egress | Content-addressed, so syncs upload changed files only. |
| Neon | 1 GB per project, 100 CU-hours/month | Metadata only. Manifests live in R2, Postgres holds pointers. |

Self-deployers each get their own allowance and fit comfortably. A shared hosted service should plan to move to paid plans once it has real users. Re-verify these figures before relying on them.

## 6. Core

### 6.1 Accounts and sites

- Better Auth with magic link and passkeys. No passwords.
- A user owns one or more sites. A site has an ID, name, status, and per-module settings.

### 6.2 The store

- Files are stored by content hash. Duplicates cost nothing.
- A manifest lists `path -> hash` for a site, plus a revision number and parent revision.
- Push flow:
  1. Client hashes files and sends the manifest it wants to push, with its base revision.
  2. Service returns the hashes it lacks and presigned upload URLs.
  3. Client uploads the missing blobs directly to the object store.
  4. Client commits. If the base revision is stale, the commit is rejected and the client must pull and resolve.
- Keep the last N manifests per site. Unreferenced blobs are garbage-collected only when no retained manifest points at them.
- Restoring a previous version creates a new manifest pointing at old hashes.
- Sync happens on explicit save or a debounce, not per keystroke.

### 6.3 Deploy

- Deploy takes a manifest revision and a target (Netlify or GitHub).
- It runs as queued chunks because of the per-request subrequest limit.
- GitHub: GitHub App. The user installs it on chosen repos. The service mints short-lived installation tokens on demand, so only the installation ID is stored per user, plus one app private key.
- Netlify: OAuth. A per-user token is stored encrypted at rest. Netlify's OAuth details are not yet verified.
- Disconnecting deletes stored tokens.
- Deploy detects newly published posts by diffing against the previous deployed manifest. That diff is what triggers the newsletter (and later ActivityPub).

### 6.4 Secrets we hold

- GitHub App private key (one, platform-level).
- Netlify per-user tokens, and per-site Resend credentials (OAuth refresh token, or API key if we fall back to that). Encrypted with an envelope key kept in a platform secret. Never returned by any API. Deleted on disconnect.
- Resend webhook signing secret per site. Unavoidable even with OAuth, but it can only verify inbound webhooks.

## 7. Newsletter

### 7.1 Model

- `subscribers`: site, email, status (pending, active, unsubscribed, suppressed), token, timestamps, source.
- `issues`: site, post, state, sent-at.
- `deliveries`: issue, subscriber, status, provider message ID.
- `suppressions`: site, email, reason (bounce, complaint, unsubscribe).

### 7.2 Endpoints

- `POST /v1/subscribe`: CORS limited to the site's domain. Turnstile or honeypot. Sends a confirmation email.
- `GET /v1/confirm`.
- `GET` and `POST /v1/unsubscribe`: with `List-Unsubscribe` and `List-Unsubscribe-Post` for one-click.
- Resend webhook endpoint: verifies the Svix signature against the raw body, then marks bounces and complaints.
- Admin: subscriber list, export, delete.

### 7.3 Sending

- Sender interface: `sendBatch(messages, idempotencyKey)`.
- Resend adapter: batches of up to 100 per request. Validation is all-or-nothing per request (one invalid email fails the request), so addresses are validated first. Delivery is otherwise independent per email, and response entry `i` maps to request email `i`. Resend's default limit is 10 requests/second per team. One message per recipient so each carries its own unsubscribe token.
- Idempotency key: `issue/<issueId>/batch/<n>`.
- Failed jobs retry within the 24-hour queue retention window.
- Bounced, complained and unsubscribed addresses are skipped.
- HTML is rendered in the browser at build time from the Handlebars theme. The service does not re-render content.

### 7.4 Trigger

- Each post has a "send as email" flag, defaulting from a site setting.
- On deploy, an issue is created only for a flagged post that has no issue yet. That prevents resends on republish, edits, imports and test posts.

### 7.5 Sending identity: user's own Resend account

For now each user connects their own Resend account and verifies their own custom domain. This isolates reputation and limits to the user and removes the shared-pool abuse problem.

Setup flow:

1. User connects Resend. Preferred: OAuth (below). Fallback: paste an API key (stored encrypted).
2. Service lists their domains and shows verification status. The Resend API exposes domain status and per-record SPF and DKIM status, but not DMARC (dashboard only), so DMARC needs our own DNS lookup or a user confirmation (Spike B findings).
3. User picks the From address on the verified domain.
4. Service sends a test email.
5. Service registers the webhook (by API if the credential allows it, otherwise the user adds it and pastes the signing secret).

Resend OAuth (from Resend's "Building a Resend OAuth client" guide; the token, register and revoke API reference pages were not read):

- Authorization code with PKCE required. Endpoints under `https://api.resend.com`: `/oauth/authorize`, `/oauth/token`, `/oauth/revoke`, `/oauth/register`. Consent screen is hosted by Resend.
- Client identity: pre-registered, Client ID Metadata Document (an HTTPS URL we host, which Resend recommends), or dynamic registration. The guide says registration is currently manual and does not describe approval. Confirm with Resend.
- Scopes: `emails:send` (send routes only) and `full_access` (everything else). No per-domain scope for OAuth. Domain-restricted `sending_access` exists only for API keys.
- Access tokens last about 15 minutes. Refresh tokens rotate on every refresh and expire after 60 days without use.
- Replaying an old refresh token revokes the whole grant. Refreshes must be serialized per grant (Postgres row lock) and the new token persisted atomically, or the user must reconnect.
- Quiet sites need a scheduled refresh so grants don't lapse after 60 days.

Trade-off: OAuth avoids a pasted secret and is revocable from Resend, but our listed need (batch send, domain status, webhook creation) probably requires `full_access`, which is broader than a domain-scoped API key. Decide after the spike.

Consequences:

- The user's Resend plan limits apply. Resend's free plan caps daily sends and domains, so larger lists need a paid plan. Verify current figures.
- Rate limits are per their team, so no cross-tenant throttling is needed yet.
- The sender interface stays pluggable. A shared Sparktype sending domain with caps and auto-pause can be added later without changing the model.
- Compliance footer (physical address) and double opt-in are required regardless.

## 8. Later: ActivityPub and Bluesky

Sketch only, not designed in detail.

- Fedify for inbox, signatures and delivery. WebFinger can be a static file on the site's domain. Actor and inbox can live on the service domain.
- Triggered by the same deploy diff as the newsletter.
- Bluesky through Bridgy Fed, including its domain-handle step.
- Actor identity is permanent once published.

## 9. Task list for Core (ordered)

1. Create `sparktype-services` repo: Hono, TypeScript, lint, CI, Docker image, wrangler config.
2. Postgres schema and migrations for accounts, sites, manifests.
3. Prototype Better Auth on Workers with Neon (magic link and passkeys). Go or no-go gate.
4. Queue and object-storage adapters with a Workers implementation and a Node implementation.
5. Store: push, pull, presigned upload, retained manifests, garbage collection.
6. Sparktype client: sign-in, connect site, push and pull.
7. Deploy: GitHub App flow, then Netlify OAuth flow, chunked jobs.
8. Settings UI in Sparktype for service connection and deploy targets.

Newsletter tasks follow once Core passes its integration tests.
