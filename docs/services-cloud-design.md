# Sparktype Cloud: design spec (draft)

Status: draft for review. No code has been written. It extends `docs/services-design.md` and builds on the sync client (`docs/services-sync.md`).

## 1. Goal

When a person creates a site, they choose where it lives:

- **Local site.** Stored in the browser, deployed as today (Netlify, GitHub, download). Free. Unchanged.
- **Sparktype Cloud site.** Stored in Sparktype Services, synced across devices, and hosted by Sparktype. Paid. It gets a default subdomain and, optionally, a custom domain. The owner can edit it from any device, from `app.sparktype.org` or from the site's own address at `/admin`.

Sparktype Cloud is a subscription. There is no free cloud tier: the default subdomain is included in the price, and a custom domain is optional on top.

This reverses one line of `services-design.md`, which says the service "is not a host". Cloud sites are hosted by Sparktype. That document needs updating when this one is approved (section 13).

## 2. Decisions so far

| Area | Decision |
| --- | --- |
| Tiers | Local (free) and Cloud (paid). No free cloud tier. |
| Default address | `<slug>.<cloud domain>` on a separate registrable domain from `sparktype.org` (`sparktype.site`, decided 2026-12-09; to be registered). |
| Custom domains | Optional, supported from day one, for Cloud sites. |
| Editing | Sync client (built) plus `/admin` on the site's own address. |
| Drafts | Drafts sync as private source and are never served. Only the built tree is public. Already how the sync client works. |
| Publishing | Automatic: a revision's built tree goes live when it is committed. Page-level publishing (a page flagged published) decides what the built tree contains. |
| Scheduled pages | Out of scope for now. |
| Users | One owner per site now. Multi-user editing is later. |
| Management | A separate super-admin console, plus user-facing account and site screens. |

## 3. Product model

### 3.1 Site types

- A local site becomes a Cloud site by "Move to Sparktype Cloud": requires an active subscription, creates the remote site, pushes revision 1, and starts serving it.
- A Cloud site becomes local by "Download a local copy" (a full export into browser storage, disconnected) and may then be removed from the cloud. Nothing is ever deleted without an explicit, confirmed action.
- Creating a new site offers both choices up front. Choosing Cloud without a subscription goes to checkout first.

### 3.2 Subscription states

| State | Meaning | Site behaviour |
| --- | --- | --- |
| `active` | Paid up. | Everything works. |
| `past_due` | Payment failed, inside the grace window. | Everything works. Banner in the editor and an email. |
| `suspended` | Grace window expired, or suspended by an admin. | Public site serves a short notice page. Sync is read-only: pulls and downloads work, pushes are refused. `/admin` shows the billing prompt. |
| `canceled` | Subscription ended. | Same as `suspended`, then data retention clock starts. |
| `deleted` | Retention expired or the owner deleted the site. | Remote data removed. A local copy is untouched. |

Proposed numbers (to confirm): grace 14 days, retention 90 days after cancellation, with an email at 30, 7 and 1 days before deletion. The owner can always export.

### 3.3 Limits

Per account: total storage (replaces the current fixed 500 MB), site count, custom domains. Per file: 25 MB and 5000 files per push, as now. Bandwidth is served through Cloudflare and is not metered at first; abuse limits apply (section 10).

## 4. Architecture

```
Visitor -> site.sparktype.site or custom.example.com
   |
   v
Cloudflare Worker "serve"  (custom hostnames via Cloudflare for SaaS)
   |-- Workers KV: hostname -> { siteId, userId, builtManifestHash, state }
   |-- R2 binding: manifests and blobs
   |-- /admin/* -> editor bundle (static assets)
   |-- /admin/api/* -> proxy to api.sparktype.org with the site host attached

Editor -> api.sparktype.org (Hono on Render, as today)
   |-- Postgres (Neon): users, sites, revisions, subscriptions, domains, audit log
   |-- R2 via S3 API: same bucket the Worker reads
   |-- Stripe (billing), Cloudflare API (custom hostnames, KV writes)
```

### 4.1 Serving a site

1. The Worker reads the Host header and looks it up in KV. A miss falls back to the service API once, then caches the result.
2. The KV record names the site's live built manifest. The Worker fetches that manifest from R2 (cached in the Worker), maps the request path to a hash, reads the blob from R2 and returns it with the right content type and long cache headers for hashed assets.
3. Path rules: `/` and directory paths serve `index.html`; a missing path serves the site's `404.html` if the tree has one; `/admin` is reserved (section 5).
4. The Worker never sets cookies on public pages and forwards no credentials.

Going live: when a commit lands and `has_built` is true, the service updates `sites.live_revision` and writes the new manifest hash to KV in the same job. A restore creates a new revision and goes live the same way, which gives rollback for free. If KV or the Cloudflare API is down, the job retries from Postgres; the public site keeps serving the previous revision.

Publishing is atomic because the live pointer moves only after the manifest and its blobs are all verified.

### 4.2 Default subdomains

- A proxied wildcard DNS record `*.<cloud domain>` points at the Worker (proxied wildcard records are available on all plans). Workers Custom Domains do not support wildcards, so the Worker is attached with a route. The free Universal certificate covers the apex and one level of subdomain only, so slugs are single labels (`name.sparktype.site`), never nested (`blog.name.sparktype.site`). Slugs are 3 to 40 characters, lowercase letters, digits and hyphens, unique, with a reserved list (`www`, `admin`, `api`, `app`, `mail`, `console`, and so on).
- Slugs are chosen at creation, editable later. After a change the old slug is held for 30 days and redirects, then is released.

### 4.3 Custom domains

- Cloudflare for SaaS custom hostnames. The user adds a domain; the service creates the hostname through the Cloudflare API with TXT-based ownership validation and automatic certificates.
- States shown to the user: `pending_dns` (shows the records to add), `pending_validation`, `pending_certificate`, `active`, `failed` (with the reason and a retry).
- A subdomain such as `www.example.com` is a CNAME to the service's fallback origin. An apex domain (`example.com`) needs CNAME flattening or ALIAS at the user's DNS provider; the UI must say so and offer "use www and redirect the apex" as the easy path.
- One primary domain per site plus optional redirect aliases. The default subdomain keeps working unless the owner turns it off.
- Domain takeover protection: a hostname is never activated until validation passes, and removing a site or domain removes the hostname and the KV record in the same job.
- Cost (checked against Cloudflare's docs, 2026-12-09): 100 custom hostnames are included on Free, Pro and Business plans, then $0.10 per extra hostname, with a 50,000 maximum on those plans. A hostname counts until it is deleted, including while pending validation, so removing a site or domain must delete the hostname. Wildcard custom hostnames are Enterprise only, which does not matter here because each customer domain is its own hostname.
- Routing: the serving Worker is the fallback origin. A route `*/*` on the `sparktype.site` zone captures traffic from every custom hostname and from the zone's own subdomains, so no route is created per customer. The fallback origin is a proxied placeholder DNS record (for example AAAA `100::`). Once a Worker route matches, per-hostname origin settings are skipped, so routing is done in the Worker from the `Host` header (and optionally `request.cf.hostMetadata`).

### 4.4 Why a Worker: static alternatives considered (checked 2026-12-09)

Serving every site through one Worker is the chosen design. Options that avoid a per-request Worker were checked and rejected for now:

- **One Pages project or one Worker with static assets per site.** Static asset requests are free and unlimited, but each site is its own deployment. Pages is capped at 100 projects per account, and Workers at about 100 (Free) or 500 (Paid) per account. That caps the number of sites. Per-customer-domain routing would also need a route per hostname.
- **One public R2 bucket per site with a custom domain.** Needs the domain to be a zone in our account, so it works for `*.sparktype.site` but not for customer-owned domains. R2 public buckets also do not resolve `/about/` to `/about/index.html` or serve a site's own 404 page.
- **Workers for Platforms (per-site user Workers).** Adds a $25 a month plan and a dispatch layer for no benefit over one shared Worker. Unconfirmed whether static assets stay free in a dispatch namespace.
- **A third-party static host through its API** (Netlify, Bunny and similar). Adds a dependency, per-site cost and a reselling-terms question, and still needs our own layer for suspension, `/admin` and images.

Cost of the Worker design is low: a site with 3,000 page views a month at about 30 requests per view is 90,000 requests, so 1,000 such sites is about 90 million requests, roughly $24 a month on the Paid plan after the 10 million included. The Worker also gives us suspension notices, `/admin`, the host registry and image transformation in one place. If traffic ever makes request count the concern, the optimisation is a separate public, hash-named bucket for built-tree assets, so a page view costs one Worker request (the HTML) instead of about 30. Not needed at launch.

## 5. `/admin` on the site's own address

`site.com/admin` serves the same editor build as `app.sparktype.org`, started in "cloud admin" mode for that one site. It opens the site directly from Sparktype Services (`openRemote`) rather than from browser storage.

### 5.1 Sign-in

Cookies set for `sparktype.org` are not sent to other domains, and passkeys are bound to the domain they were registered on. Two options:

- **A. Hand-off (recommended).** `/admin` redirects to `app.sparktype.org` to sign in (magic link or passkey, once). It then returns to `site.com/admin` with a one-time code. The Worker exchanges the code through the proxy for a session cookie scoped to the site's host. The session authorises only that site. One login and one set of passkeys.
- **B. Direct.** Sign in on the site's own host through the proxy. Magic links work; passkeys would have to be registered per host. More friction, less coupling.

### 5.2 Same-origin risk (decision needed)

The owner's published pages and themes run JavaScript on `site.com`, the same origin as `/admin`. A malicious script on a page could call the admin API as the logged-in owner. Mitigations, in increasing cost:

- Session cookie `HttpOnly`, `Secure`, `SameSite=Strict`, path `/admin`.
- Admin API requires a custom header and a per-session CSRF token the editor holds in memory. Scripts on public pages cannot read it.
- Strict CSP on `/admin` pages.
- Optionally, a content policy for public pages (no third-party scripts by default).

The residual risk is a script already on the owner's own site, which is low with one owner and grows with imported themes or multi-user editing. Alternative if we cannot accept it: admin lives only on the Sparktype domain and `/admin` is a redirect. Decide before Stage E.

### 5.3 Local storage

IndexedDB is per origin. The cloud admin on `site.com` has its own empty storage and pulls the site on open; `app.sparktype.org` has another copy. Both converge through sync. Nothing is shared or leaked between origins.

## 6. Service data model (additions)

- `users`: `role` (`user`, `support`, `admin`, `superadmin`), `suspended_at`, `suspended_reason`. Better Auth's admin plugin is the likely base; to verify.
- `subscriptions`: `user_id`, `stripe_customer_id`, `stripe_subscription_id`, `status`, `plan`, `current_period_end`, `grace_until`, `canceled_at`.
- `sites` gains: `slug` (unique), `live_revision`, `status` (`active`, `suspended`, `deleted`), `suspended_reason`, `kind` (`cloud`).
- `domains`: `site_id`, `hostname` (unique), `cf_hostname_id`, `state`, `error`, `verified_at`, `is_primary`.
- `audit_log`: `actor_id`, `action`, `target_type`, `target_id`, `reason`, `meta`, `created_at`. Append-only; every console action writes here.
- `billing_events`: raw Stripe event ids processed (idempotency).
- `abuse_reports`: `site_id`, `reporter_email`, `category`, `details`, `status`, `resolved_by`, `resolved_at`.
- `comp_grants`: admin-granted free access with an expiry and a reason.

Entitlements are computed in one function `canUse(user, capability)`; sync push, site creation, domain add and go-live all call it.

## 7. Billing

- Stripe Checkout for sign-up, Customer Portal for card changes, invoices and cancellation. Sparktype never handles card data.
- Webhooks (signature-verified, idempotent by event id) update `subscriptions`. The `grace_until` clock and the suspension job run from Postgres.
- Plans are data, not code: a `plan` identifier maps to limits (storage, sites, custom domains). One plan at launch; the structure allows more.
- Custom domains as a separate add-on or part of the plan is a pricing decision (section 12).
- Test mode first; live keys only on a release decision. Taxes (VAT) and invoicing rules are a legal and Stripe setup task for Matt.

## 8. Super-admin and management console

A separate small web app, `console.sparktype.org`, in the services repo (`console/`), using the same service API under an `/v1/admin` prefix. Not part of the editor bundle, so it never ships to customers.

### 8.1 Access

- Same sign-in as the product, but only accounts with a console role. Passkey required (no magic-link-only access). Optional Cloudflare Access in front (IP and identity allowlist) as a second layer.
- Roles:

| Role | Can do |
| --- | --- |
| `support` | Read users, sites, domains, usage, reports. View a site's state. Cannot change anything. |
| `admin` | Everything `support` can, plus: suspend or restore sites and users, retry domains, resolve abuse reports, grant comps, trigger exports. |
| `superadmin` | Everything, plus: manage console roles, delete users or sites, change system settings and reserved slugs. |

- Every write requires a reason string and is recorded in `audit_log`. Destructive actions need a second confirmation typing the target name.
- No impersonation that acts as the user. Support gets a read-only "view as" of site metadata and revision history; never the user's content bodies unless a report requires it, and that access is logged.

### 8.2 Screens

- **Dashboard.** Active subscriptions, new sign-ups, failed payments, sites, storage used (R2), recent errors, job queue depth, domains in `failed`.
- **Users.** Search by email or id; detail: sites, subscription state with a Stripe link, devices and sessions, audit trail; actions: suspend, restore, grant comp, send sign-in link, delete.
- **Sites.** Search by slug, domain or owner; detail: revisions, size, live revision, domains, last push; actions: suspend (serves the notice page), restore, force go-live of a revision, delete.
- **Domains.** All hostnames with state; retry validation, detach, view Cloudflare status.
- **Subscriptions.** List by status; past-due list; comps with expiry.
- **Abuse.** Report queue (public report form on the notice page and in the footer of every cloud site), takedown with reason, repeat-offender view.
- **Jobs and system.** Queue depth, failed jobs with retry, storage and database health, feature flags and kill switches (pause go-live, pause sign-ups, maintenance banner).
- **Audit log.** Filterable by actor, target and date.
- **Settings (superadmin).** Console roles, reserved slugs, plan limits, grace and retention windows.

## 9. User-facing screens (in the editor)

New or changed screens, all in `app.sparktype.org` and reused in `/admin`:

- **Create site.** A first step: "On this device" or "On Sparktype Cloud". Cloud shows the price, a subdomain field with live availability, and goes to checkout if there is no subscription.
- **Home / site list.** Two sections: local sites and cloud sites, each cloud site showing its address, status and last published time. "Open from Sparktype Services" becomes "Sign in to see your cloud sites" when signed out.
- **Account.** Email, passkeys (add and remove), active sessions (sign out others), data export, delete account.
- **Billing.** Plan, status, next payment, invoices (link to Stripe Customer Portal), the `past_due` and `suspended` banners and what to do next.
- **Site settings > Cloud** (replaces the current Sync page for cloud sites):
  - Address: the subdomain (change slug) and the live URL with "Visit site".
  - Custom domain wizard: enter domain, show the DNS records to add with copy buttons, live status, failure reasons in plain language, remove.
  - Publishing: last published revision and time, "Unpublish site" (serves a notice), revision history with restore.
  - Storage: used versus plan limit, per-file skipped list (existing).
  - Danger zone: download a local copy, move back to local, delete the cloud site (typed confirmation).
- **Move to Cloud / Make local copy.** Two flows for existing sites, with progress and clear failure messages.
- **Lapsed states.** Suspended and past-due screens, with export always available.
- **Public pages.** The notice page for a suspended site and an abuse report form. Pricing and sign-up marketing pages are outside this spec.

## 10. Abuse and security

Hosting user content makes Sparktype responsible for what it serves.

- Public hosts set no cookies. Strict content types from the file extension and `X-Content-Type-Options: nosniff`. No directory listings.
- Reserved slugs and lookalike checks for the subdomain namespace.
- Report path on every cloud site, an abuse contact, and a takedown flow in the console. A terms of service, acceptable use policy and privacy policy are required before launch (a legal task for Matt).
- Rate limits on the Worker and the API (the service already has per-IP limits; `CLIENT_IP_HEADER` must be set on Render).
- The Worker reads R2 only; it has no write access and no secrets beyond its bindings.
- Stripe and Cloudflare API tokens live in Render secrets, scoped to the minimum (hostnames and KV for Cloudflare).
- Backups: R2 versioning is not enough on its own; a scheduled Postgres backup (Neon branch or dump) is required before taking payments.

## 11. Stages

Each stage is shippable and testable on its own. Stages 1 to 3 are in `sparktype-services` and the new `serve` Worker; 4 and 5 are editor work; 6 is the console; 7 is cleanup.

| Stage | Scope | How it is tested |
| --- | --- | --- |
| 0 | Decisions in section 12; register the cloud domain; Cloudflare, Stripe test accounts. | Matt. |
| 1 | Subscriptions, entitlements, Stripe webhooks, suspension jobs, admin role plumbing, audit log, `canUse` gates on push, create and go-live. | Service unit and integration tests with Stripe test events. |
| 2 | `serve` Worker, R2 reads, KV registry, `live_revision`, default subdomains, notice and 404 pages. | Miniflare and a real deployed preview on the cloud domain. |
| 3 | Custom domains through Cloudflare for SaaS: create, status polling, activation, removal. | Cloudflare sandbox hostname plus a real domain Matt owns. |
| 4 | Editor screens: create-site choice, cloud site list, Account, Billing, Site settings > Cloud, Move to Cloud and Make local copy. | Component tests plus a real end-to-end run in the browser. |
| 5 | `/admin`: Worker serving the editor bundle, `/admin/api` proxy, hand-off sign-in, host-scoped sessions and CSRF. | Integration tests and a real custom-domain run. |
| 6 | Management console: roles, all screens in 8.2, audit log. | Component and API tests; a security review of the role checks. |
| 7 | Remove local WebAuthn (Tauri is already removed); update `services-design.md`; docs. | Whole suite and build. |
| 8 (later) | Platform adapter for the builder and an optional server-side build (section 15.3), plus the Cloudflare media adapter (section 15.2). Only when scheduled pages, deploy-triggered newsletter or ActivityPub, or automatic gallery-theme rebuilds need it. | Build fixture sites in browser and Node, diff the trees. |

Dependencies: 2 needs 1's `canUse` for go-live; 3 needs 2; 4 needs 1 and 2; 5 needs 2 and 4; 6 needs 1 and can run alongside 3 to 5; 7 is independent and goes last.

Per-stage task plans are written, reviewed and approved one stage at a time. Build uses the same process as the sync client: a worker per task, my review of each, a fresh whole-branch review, then a fix pass.

## 12. Open decisions

1. ~~Cloud domain name.~~ Decided: `sparktype.site`. Still open: register it, ideally through Cloudflare so DNS and the wildcard record sit in one account.
2. Price, billing period (monthly, annual), and whether a custom domain is included or an add-on.
3. Lapse policy: the grace window, retention period and what a suspended site shows (section 3.2 proposes 14 days, 90 days, a notice page).
4. `/admin` sign-in: hand-off (A) or direct (B), and whether to accept the same-origin script risk (section 5.2).
5. Local-site deploy to Netlify and GitHub from the service (task 7 in `services-design.md`): keep, defer or drop now that Cloud hosting exists.
6. Newsletter and ActivityPub: attach to Cloud sites only (the hostname registry gives subscribe forms their CORS origin and ActivityPub a stable domain), or also to local sites.
7. Slug rename policy (hold the old one 30 days and redirect, as proposed, or not).
8. Support model at launch: who handles abuse reports and billing questions, and the response promise.
9. Legal: terms, acceptable use, privacy policy, VAT handling, and a data processing agreement if needed.
10. Console hosting: a separate app in the services repo (proposed) or part of the editor behind a role check.

## 13. Impact on existing docs

- `docs/services-design.md`: change "It is not a host" to describe Cloud hosting, reorder the build order (hosting before newsletter), and update item 7 (deploy) per decision 5.
- `docs/services-sync.md`: add the go-live behaviour once built, and note that retention and limits become plan-based.
- The editor's Sync settings page evolves into Site settings > Cloud for cloud sites; the sync client itself does not change.

## 15. Direction: Sparktype Cloud as a set of packaged adapters

Status: direction agreed in discussion, not yet designed in detail.

### 15.1 The idea

The Sparktype editor is a browser app that talks to services through adapters. Some already exist: image providers (local and Cloudinary), and publishing targets (Netlify and GitHub). Sparktype Cloud is the same set of adapters, packaged, pre-configured and sold as one service:

| Capability | Cloud provides | Other options |
| --- | --- | --- |
| Hosting | Worker plus R2 serving (sections 4 and 5) | Netlify, GitHub Pages, any static host |
| Sync and storage | Sparktype Services store | Local only; a self-hosted Services instance |
| Media | Cloudflare media adapter, the default for Cloud sites (15.2) | Local, Cloudinary |
| Email and newsletter | Sparktype sender (later) | The user's own Resend (current newsletter design), SES |
| ActivityPub and Bluesky | Cloud actor service (later) | Self-hosted Services instance |
| Auth | Sparktype account, passkeys | Self-hosted Services instance |

The value of Cloud is that one sign-in and one subscription connect every capability with no configuration. People can still run their own Services instance (the same Docker image) or choose other adapters per capability. The editor shows each capability as a slot with its current provider ("Sparktype Cloud", "Cloudinary", "None").

### 15.2 Cloudflare media adapter

A third image provider next to local and Cloudinary: originals live in R2, and Cloudflare Image Transformations produce resized variants at the edge, cached by URL. Trade-offs:

- Decision: Cloudflare is the default media adapter for Cloud (hosted) sites. Local sites keep the local provider as their default, and Cloudinary stays available.
- The built tree is not fully self-contained: pages point at transformation URLs instead of files in the tree. This is the same trade-off the existing Cloudinary adapter already makes, so it is not a new cost. Check how Cloudinary sites are exported today and reuse that path (a "bake images" step that generates local derivatives) for exporting a Cloud site.
- Cost (checked against Cloudflare's docs, 2026-12-09): 5,000 unique transformations a month are free. On the Free plan, new transformations past that fail (error 9422) rather than being charged. On a paid plan, 5,000 are included and extra ones cost $0.50 per 1,000. A transformation is unique per source image plus parameters; format and quality do not count. The image preset system uses a fixed set of presets per image, which bounds unique variants per site and makes cost predictable. Repeat requests are cached and not recounted.
- Mechanism: the docs do not say whether URL-based transformations work on Cloudflare for SaaS custom hostnames. Do not depend on that. Use the Images binding in the serving Worker: it takes image bytes up to 20 MB from any source (including an R2 object), transforms them (`input().transform().output()`), and returns a response with our own `Cache-Control`. That is independent of the visitor's hostname. `cf.image` on `fetch()` is the alternative and works on any zone hosting a Worker, but it fetches the original by URL. One tutorial says binding the Images API needs an Images paid subscription; confirm when setting up the account.
- Billing goes to the account that owns the Worker, so media cost is ours and part of the Cloud price. A Free Cloudflare plan cannot carry a production site (see 15.5).
- A fallback to build-time derivatives should exist if transformation is unavailable.
- The adapter reports `degraded` in its status if transformations fail, and the Worker serves the original image rather than a broken one.

### 15.3 Platform adapter and server-side build

The builder already runs in the browser, and a few parts depend on browser APIs (canvas image work, DOM-based HTML sanitising and parsing). The clean design is one shared builder with a small platform adapter for the parts that differ (image processing, HTML parsing and sanitising, file reads):

- Browser implementation: what exists today.
- Node implementation: a DOM stand-in and an image library such as `sharp`, used by a server job if we ever build on the server.
- Rendering stays static. Server-side rendering per request is rejected: it would lose the static model, and local sites need the browser builder anyway.
- Builds run on Render (Node), not in a Worker. Confirmed in Cloudflare's docs: Workers do not allow `eval()` or `new Function` (only during script startup, behind the `allow_eval_during_startup` flag, the default since 2025-06-01). Handlebars compiles user-supplied theme templates at run time, so it cannot run in a Worker.
- Risk: output parity. Test by building fixture sites both ways and comparing the trees.

### 15.4 Guardrails

- Define a formal adapter contract only where there are at least two real implementations today (media: local, Cloudinary, Cloudflare; publishing: Netlify, GitHub, Cloud). Contracts are public API once third parties build on them.
- For sync, auth and ActivityPub, the contract is the Sparktype Services HTTP API itself. Self-hosters run the open service rather than re-implement it.
- Every adapter reports its status in one shape (connected, degraded, disconnected, with a human message) so the editor's status UI stays uniform.

### 15.5 Cloudflare plan and cost notes (checked 2026-12-09)

Sources: Cloudflare's developer docs for Workers pricing and limits, Images pricing, Cloudflare for SaaS plans, wildcard DNS and Workers routes. Prices change; recheck before committing.

- The serving Worker needs the Workers Paid plan ($5 a month minimum). Free allows 100,000 requests a day, 10 ms CPU per invocation and 50 subrequests; each visitor request to a site, including every asset, is a Worker invocation. Paid includes 10 million requests a month, then $0.30 per million, and 30 million CPU milliseconds, then $0.02 per million.
- The Free plan is fine for development, testing and a private preview with a few sites. Upgrade to Paid before the first paying customer: the Free cap is a hard 100,000 requests a day for the whole account, so one busy site would take every customer's site offline until 00:00 UTC. At about 30 requests per page view (HTML plus assets), 100,000 requests is roughly 3,000 page views a day across all sites. The upgrade is a plan switch, not a code change.
- Each served request makes a handful of subrequests (KV, R2), well inside the Paid limit of 10,000.
- R2 pricing (storage and read operations) was not part of this check. Cache hot manifests and assets in the Worker to keep read operations down, and price R2 reads before setting the Cloud price.
- Docs disagreed on the maximum Worker script size (64 MiB in one version, 3 MB Free and 10 MB Paid in another). The serving Worker is small; the editor bundle is served as static assets, not inside the script.

## 16. Out of scope

Newsletter, ActivityPub and Bluesky (they attach later), multi-user editing and sharing, scheduled pages, a free tier, the theme gallery (separate work), marketing and pricing pages, mobile apps.
