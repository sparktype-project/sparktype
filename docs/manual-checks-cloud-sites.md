# Manual checks: sites page, sign in and cloud sites

Run these once against the real service before shipping the Stage 4 screens. Automated tests cover each screen with a fake service; this list covers what only the live service and a real browser can show. Billing is off (`BILLING_ENFORCED` is not `true`) unless a step says otherwise.

Setup:

- Services deployed with the chosen-address change (`POST /v1/sites` accepts `slug`, `GET /v1/slugs/:slug` exists). Check: `curl -s -H "Authorization: Bearer $TOKEN" https://api.sparktype.org/v1/slugs/some-free-name` answers `{"available":true}`.
- The editor running against it: `VITE_SPARKTYPE_SERVICE_URL=https://api.sparktype.org npm run dev`, open the printed address. The service must allow that origin for cookies and for the magic-link callback (the editor origin in `TRUSTED_ORIGINS` or the equivalent on Render).
- Two browser profiles, A and B, for the second-device steps.
- Resend click tracking turned off, or the sign-in link will be wrapped and may not land back on the editor.

Mark each line pass or fail, and note what you saw.

## 1. Signed out

- [x] First visit with no sites shows "Welcome to Sparktype", one primary "Create a site" button and the text link "Sign in to see your cloud sites". No second Sign in button in the middle.
- [x] Create a local site (this device). It opens in the editor. Back on the sites page it appears with "On this device".
- [x] With a local site present, the page shows the quiet strip "Sign in to see your cloud sites." with a Sign in button, and no filters.

## 2. Sign in

- [x] Sign in from the header, a wrong email shape: the field shows "That doesn't look like an email address. Try name@example.com." and no request is sent.
- [x] A real email: "Check your email" appears; the resend button counts down from 30.
- [x] Open the link from the email in the same browser: you land on the sites page signed in; the header shows your email and "n of N cloud sites". - I clicked the link but it still said I needed to sign in. Reloading the browser to see if that changed the state gave a - **Storage needs attention**

  Operation failed: site-save warning
- [ ] Open the same link a second time: the "This link has expired" state appears with your email filled in.
- [ ] Sign out from the account menu with everything synced: toast "Signed out. Your cloud sites were removed from this device." Cloud sites are gone from the page; sites that were only on this device are still there. Sign back in: the cloud sites return as "Not on this device yet".
- [ ] Sign out while offline (browser dev tools, offline): toast "We couldn't sign you out..." and you stay signed in.

## 3. Create a cloud site

- [x] Create a site, choose "On Sparktype Cloud". The price shown is the placeholder; note that it still says a placeholder amount.
- [x] Type a site name: the address follows it. A free address shows "... is available" after a moment.
- [ ] Type an address that is already taken (create a second site with the same address from profile B, or use an existing one): the field shows "is taken. Try ..." with a working suggestion button, and Create site stays disabled.
- [ ] Type `ab`: "Use at least 3 characters." with no request.
- [ ] Create the site. The dialog closes and the Pages list opens with one "Create your first page" button, with no warning toast and no "take online" dialog. On the sites page the new row shows a cloud icon, its address and Offline. Add and publish a page, then take the site online (see `docs/manual-checks-publishing.md`): the row shows Going online, then Online within about a minute. Visit the address: the site loads.
- [ ] The counter in the account menu and the page title area increases by one without a reload.

## 4. Move a local site to the cloud

- [ ] From a local row menu choose "Move to Sparktype Cloud". The address is prefilled and checked.
- [ ] Move it. The progress bar fills as files upload; the done state shows the address and "It can take a minute".
- [ ] The row becomes a cloud row and starts Offline until it is taken online. The site is still editable on this device. Make an edit: the row syncs.
- [ ] Failure: start a move with the network set to offline partway (dev tools). The dialog shows "Couldn't move ..." with "nothing was lost"; Try again works once the network is back; the local site is untouched. Afterwards check the service for an orphan remote site (`GET /v1/sites`): there should be none, or one that is cleaned up on the next page load.

## 5. Second device

- [ ] In profile B sign in. The cloud sites appear with "Not on this device yet". Open one: the "Downloading ..." dialog runs, then the editor opens with the site. (The progress bar may jump to complete, because files arrive together.)
- [ ] Edit in B, then A: the change appears in A after the sync.
- [ ] From the cloud row menu choose "Download a local copy". A toast "A local copy of ... is on this device." with Open appears. The copy is a separate site named "(copy)", not synced, and editing it does not change the cloud site.

## 5b. Two accounts in one browser

One browser profile, two accounts (A and B), with a local-only site and a cloud site on A.

- [ ] Sign in as A, create or open a cloud site and let it sync (the header shows Synced). Keep a local-only site as well.
- [ ] Make an edit, then immediately sign out while offline (dev tools): the "Changes haven't synced" dialog lists the site and offers only "Discard changes and sign out" and "Cancel". Cancel; you stay signed in.
- [ ] Go back online and sign out again: the dialog offers "Sync now". Choose it: the site syncs and you are signed out. A failed sync keeps the dialog open with the site and the reason.
- [ ] Make another edit and choose "Discard changes and sign out": a second prompt appears; confirm and you are signed out.
- [ ] Sign in as B in the same browser. The sites page shows only the local-only site and B's own cloud sites. A's cloud sites are not listed, and opening `/#/sites/<A's site id>/pages` redirects to the sites page.
- [ ] Sign back in as A: A's cloud sites show "Not on this device yet" and download again on open. A's offline-only site is unchanged.
- [ ] Expired session: sign in as A, let the session expire (or clear the cookie), then sign in as B without signing out. A's cloud sites are gone after sign-in.

## 6. Limits and billing (needs `BILLING_ENFORCED=true` on a test account)

- [ ] A new account with no subscription: choosing Cloud then "Continue to payment" goes to Stripe checkout (test mode). Pay with a test card: back on the sites page the create dialog resumes at "Confirming your payment" and then creates the site.
- [ ] Cancel at Stripe instead: back on the page the dialog says "Payment cancelled. You weren't charged." and "Already paid? Check again" works after paying.
- [ ] The limit: with a low `maxSites` on the test plan, the Cloud card shows "All N cloud sites used" and "Manage cloud sites" filters to cloud sites.
- [ ] Past due (set the test account to `past_due` in the database or by failing a test payment): the banner "Your last payment failed. Update your card by ..." with "Fix billing" opens the Stripe portal.
- [ ] Suspended: the red banner "Your sites are offline." appears, cloud rows show Suspended, and the Cloud card in the create dialog shows "Payment needed" with "Fix billing".

## 7. Things to watch for

- A dialog opening by itself after a reload (a stale sign-in or payment intent). It should not happen.
- The browser address bar keeping `sparktype_signin` or `sparktype_checkout` after a return. It should be removed.
- Any request to the service that returns 402 or 403 and shows a generic error instead of the plain messages above.
