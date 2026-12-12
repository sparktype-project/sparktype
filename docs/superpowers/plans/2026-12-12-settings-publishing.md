# Settings stage 4: Publishing and Sparktype Cloud in one page; retire Sync

**Goal:** One "Publishing" page that serves local and cloud sites, and no Sync page.

**Spec:** `docs/superpowers/specs/2026-12-11-settings-rebuild-design.md` (Publishing). Security is unchanged.

## Decisions

- The page asks `useSiteOnlineState(siteId).kind`. `local` (or still loading) shows the providers form and a quiet "Move to Sparktype Cloud" offer. `cloud` shows the Sparktype Cloud section and no providers form.
- The spec said the cloud half stays hidden until the service exists. The service client, sync engine and move-to-cloud dialog are in the app now, so the cloud half shows for a site that is on Sparktype Cloud.
- Cloud section: address (visit link) and online state, account, sync status, Sync now, last synced, skipped files and waiting updates (all moved from the Sync page), Download a local copy, Remove from Sparktype Cloud (confirmed).
- Remove from Sparktype Cloud deletes the remote site, then clears sync state. The local site and its content stay.
- Custom domain: not in `serviceClient`, so there is no domain control yet. Add it when the service has it.
- The development token field is not shown to people. `setDevToken` stays in `engineInstance` for tests and scripts.
- `/settings/sync` redirects to `/settings/publishing`. Links to it (account menu, sync indicator, sites page Settings) go straight to Publishing.

## Tasks

1. **Retire Sync routes and links.** Remove the sidebar entry; redirect the route; update `AccountMenu`, `ServicesSyncIndicator`, `HomePageDashboard`.
   - Tests: sidebar list, link targets, redirect.
2. **`CloudPublishing` section** (`publishing/CloudPublishing.tsx`), built from `SyncPage`: account, status, Sync now, details, skipped files; plus address, Download a local copy, Remove from Sparktype Cloud with confirmation.
   - Tests: ported Sync tests, address shown, local copy, remove confirms then deletes and disconnects, a failed remove says so.
3. **`PublishingPage` switch.** Cloud shows `CloudPublishing`; local shows providers and the move offer (opens `MoveToCloudDialog`).
   - Tests: each kind.
4. **Delete `SyncPage` and its test.**
5. **Deferred from Stage 3:** invalid colour disables Save with a message; contrast warning for text on background; builder writes theme image files as bytes.
6. **Verify and commit.**
