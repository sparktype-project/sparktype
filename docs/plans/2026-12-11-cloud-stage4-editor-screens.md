# Cloud Stage 4: sites page, sign in and create site

Design: Axo page "Sign in and create site" (37 boards). Brief: `docs/cloud-sites-page-brief.md`. Product model: `docs/services-cloud-design.md`. Sync: `docs/services-sync.md`.

## What already exists (surveyed 2026-12-11)

- Home page `src/pages/HomePageDashboard.tsx` ("My sites"): rows with View and a menu, `CreateSiteModal`, import dropdown, "Open from Sparktype Services" button, `BackupReminderBanner`. No status, no filters, no account area.
- Services client `src/core/services/sync/serviceClient.ts`: `me`, `listSites`, `createSite(name)`, `deleteSite`, push calls. Maps only 409, 413, 401, 404, 422 and 5xx; **402 and 403 become a generic `invalid`**.
- Sync engine `syncEngine.ts`: `connect(siteId)` (creates the remote site, pushes revision 1), `openRemote(remoteSiteId)` (pulls onto a new device), `disconnect`, `syncNow`. Per-site status in `useServicesSyncStore` and `servicesSyncState` (IndexedDB), statuses synced, syncing, offline, conflict, signed-out, disconnected, error.
- Sign in: `SignInDialog.tsx` (magic link, cookie session). `AccountMenu.tsx` exists in the editor header only. **No sign-out function and no account store.**
- UI kit: `src/core/components/ui/` (shadcn: dialog, alert-dialog, button, input, dropdown-menu, badge, table, tooltip), toasts via sonner. **No banner component.**
- Services (checked): `POST /v1/sites` takes only `name` and the server picks the slug. `GET /v1/billing` returns `enforced`, `state`, `limits`, `usage`, `graceUntil`. `POST /v1/billing/checkout` and `/portal` exist. Refusals: 402 `site_limit_reached` and the gate's payment and suspended refusals.

## Gaps the design needs

1. Chosen address with live availability and "Try blog-2": services has neither a slug on create nor an availability check.
2. "Download a local copy" of a site already on this device (a separate, unsynced copy): no such function. `openRemote` only covers a site not on the device.
3. Sign out, and an account/billing store.
4. Friendly mapping of 402 and 403.

## Tasks

Services repo first (small), then editor.

**S1. Slug on create and an availability check (services).**
`POST /v1/sites` accepts an optional `slug` (validated, reserved list, taken -> 409 `slug_taken` with a suggested free slug, invalid -> 422 `slug_invalid`). New `GET /v1/slugs/:slug` returns `{ available, reason?, suggestion? }`, session-required and rate limited. Tests first. Deploy with the next push.

**E1. Service client.**
New error codes `payment_required`, `site_limit_reached`, `suspended`, `slug_taken`, `slug_invalid`; new methods `getBilling`, `startCheckout`, `openPortal`, `checkSlug`, `signOut`, `createSite(name, slug?)`. Update `fakeServiceClient`. Unit tests for every mapping.

**E2. Account store.**
zustand store: `status` (unknown, signed-out, signed-in), email, billing summary (state, enforced, usage, limits, graceUntil). Loads on app start and window focus; `signOut()` calls the service and clears sync tokens. `useAccount()` selectors. Tests.

**E3. Sites list model (pure).**
`buildSiteRows(localSites, syncStates, remoteSites, account)` returns rows with kind (local, cloud, cloud-not-on-device), address, status (live, publishing, not published yet, unpublished, couldn't publish, suspended), sync label, updated text, available actions. Pure, table-tested against every row state in the design (statuses, offline, signed-out, payment needed, long names).

**E4. Home page rebuild.**
Header with Sign in or account menu and "Create a site"; billing banner component (past due, suspended); filters All, Cloud, On this device and search; rows from E3; row menus (cloud: Settings, Visit, Download a local copy; local: Move to Sparktype Cloud, Export, Delete); loading, load-failed, empty, none-yet, signed-out and no-match states. The existing import and "Open from Sparktype Services" actions move into the create menu or a secondary menu (decision below). Tests with the store mocked, as the current page tests do.

**E5. Sign-in dialog.**
New copy and states from the design (enter email, check email with resend after 30 seconds, invalid email, couldn't send, link expired). Remember the intent (for example "create a cloud site") in session storage and resume it after the magic-link return. Tests.

**E6. Create site dialog.**
Two steps. Local path unchanged. Cloud path: name, address with debounced availability check, sign-in gate, billing gate. When `enforced` is false the payment step is skipped. Checkout return handling (success creates the site, cancel returns with entries kept). Disabled Cloud option with reason for site limit and for lapsed accounts. Price comes from one constant `CLOUD_PRICE_LABEL` marked as a placeholder. Tests.

**E7. Move to Sparktype Cloud and local copy.**
Move dialog (address, progress, done, failed) calling `connect` with the chosen slug; progress taken from the sync engine's file counts if exposed, otherwise a stepped state. "Download a local copy": new `duplicateSiteAsLocal` that clones site data under a new id, disconnected, with "(copy)" in the name. "Open" on a cloud site not on this device runs `openRemote` with the progress dialog. Tests.

**E8. Delete confirm and toasts.**
Delete (local only) confirm with Export; "local copy ready" toast with Open.

**E9. Real run.**
Against `api.sparktype.org` with billing off, then with billing on in a test account: sign in, create local, create cloud, move to cloud, open on a second browser profile, download a copy, sign out. Checklist in `docs/manual-checks.md`.

## Order and review

S1, then E1 and E2 in parallel, E3, E4 and E5 in parallel, E6, E7, E8, E9. One worker per task in its own worktree, as in Stages 1 to 3. I review each, merge to local `main`, and run `npm test`, `npm run lint` and `npm run build` after each. After E8, a fresh whole-branch review by a separate reviewer, then fixes. No push without your approval.

## Decisions needed

1. **Services change first:** slug on create and the availability check (S1). The design depends on it.
2. **Import and "Open from Sparktype Services":** the design has neither. Proposal: a secondary "More" menu next to Create a site holds Import; "Open from Sparktype Services" is removed because cloud sites now appear in the list.
3. **Download a local copy:** confirm it should create a separate, unsynced site in this browser (new function E7).
4. **Placeholders kept in the UI:** price ("$8 a month") and the 10-site limit come from one constant and from `GET /v1/billing` limits respectively.
