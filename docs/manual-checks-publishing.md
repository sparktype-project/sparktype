# Manual checks: publishing, online state and held edits

Run these once against the real service after deploying the online-state change. Automated tests cover each screen with fakes; this list covers what only the live service and a real browser show. Run it on `https://app.sparktype.org`, not `localhost` (the session cookie is same-site only).

Setup:

- Services deployed with migration `0010_site_online` (every existing cloud site becomes Offline) and the Worker deployed with the offline page.
- The editor deployed from the same release.
- A signed-in profile with a cloud site, and a local site.

Mark each line pass or fail, and note what you saw.

## 1. New sites and pages start private

- [ ] Create a cloud site. It opens the Pages list with one "Create your first page" button, with no warning toast and no take-online dialog. The sites page shows it as Offline with "Take site online". Visiting `slug.sparktype.site` shows "This site is offline".
- [ ] Open the site: the site header shows an Offline badge. The starter homepage is published; any page you add starts as a Draft (header reads "Draft", then "Saved").
- [ ] A new collection item also starts as a Draft.

## 2. Publish a page (site Offline)

- [ ] On a draft page, press Publish. A full-screen flow opens: "Check your page details" with title, description, address and tags filled in.
- [ ] Empty the description: the field is highlighted and says search results show a guess. You can continue.
- [ ] Empty the title: Continue shows "Add a title to publish" and does not move on.
- [ ] Review step: "Ready to publish {title}?" with "Right now" and, because the site is offline, "Take site online too" switched on.
- [ ] Switch it off and Publish. You return to the Pages list, the row says Published, and a toast says the site is offline with "Take site online".
- [ ] Choose "Schedule for later" on another page: the toast says it is scheduled and the page stays out of the public site until then.

## 3. Take the site online

- [ ] From the toast, the site badge popover or the sites page row, start "Take site online". "Check your site" appears. Make the homepage a draft first to see the block: the choice to publish it or pick another page.
- [ ] Add descriptions to two pages inline; they are saved when you go online.
- [ ] Review step shows the address and "{n} pages are published. {m} drafts stay private." Take site online: you return to Pages, the toast says "Your site is online" with "View site".
- [ ] The badge shows Online, the sites page shows Going online for a minute and then Online. The address serves the site and only published pages appear.
- [ ] Publish a page with "Take site online too" on: one flow publishes the page and takes the site online.

## 4. Take the site offline

- [ ] Badge popover > "Take site offline": confirmation "Take your site offline?", then the toast "Your site is offline". The address shows the offline page within about a minute. Editing and sync carry on.
- [ ] Take it online again; the site returns.
- [ ] Unpublish the homepage of an Online site: the warning "Unpublish your homepage?" appears with "Choose another homepage".

## 5. Held edits on a published page (cloud site)

- [ ] Open a published page. The header reads "Published" with Preview and Unpublish only.
- [ ] Type a change. The status reads "Unsaved changes" and a green Update appears. Reload another tab of the public page: it has not changed.
- [ ] Press Update: the toast "{title} is updated", status returns to "Published Saved", the public page updates within seconds.
- [ ] Edit, then press the browser back button, click a sidebar link and click a header link: each shows "Leave without updating?". "Keep editing" stays; "Discard changes" leaves and the page is back to the live version.
- [ ] Edit, then reload or close the tab: the browser asks before leaving.
- [ ] Change the title or tags in the page settings panel on a published page: the change is held until Update.
- [ ] Try moving a held page under another parent: it is refused with "Update or discard your changes before moving this page".
- [ ] Unpublish a page that has held edits: it becomes a draft and keeps the edits.
- [ ] Draft pages autosave as before: edits survive a reload.

## 6. Local sites

- [ ] In a browser that refuses persistent storage (Safari), saving a local site shows no toast. A slim strip under the header reads "Your browser may clear data stored on this device. Back up your local sites." with "Back up site" (or a menu when you have several) and an "x" that hides it for a day. It does not appear on cloud sites or when you only have cloud sites.
- [ ] Moving a local site to the cloud shows a progress bar, then "{name} is on Sparktype Cloud" with "Edit site" and "Take site online" only.

- [ ] A published page on a local site keeps autosaving (no Update button, no leave warning).
- [ ] The site header shows "Publish site" (not an online badge) and opens the export dialog.

## 7. Suspended

- [ ] With a suspended account, the badge reads Suspended with "Fix billing", visitors see the offline page, and taking the site online is refused.

## 8. Things to watch for

- A dialog or flow opening by itself after a reload.
- The editor header showing sync or online status (it should not).
- Any request returning 402 or 403 with a generic error instead of the plain messages above.
- The sync problem indicator: it is no longer in the editor header. Check where a failing sync shows up (sites page chip) and say if that is enough.
