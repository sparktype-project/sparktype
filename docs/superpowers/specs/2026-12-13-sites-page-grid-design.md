# Sites page: sidebar filters, thumbnail grid and site thumbnails

Date: 2026-12-13. Status: draft for approval. Designs: Axo file "Sparktype", page "Sites page (grid)" (boards: All sites, Sparktype Cloud, On this device, Signed out · Cloud, No sites yet, Site card · Menus, Phone). Supersedes the table layout in `docs/cloud-sites-page-brief.md`; the status words, row menus, create and move flows in that brief still apply.

## Intent

The sites page should look and behave like the rest of the editor, and make clear which sites are on Sparktype Cloud and which are only on this device. Sites are recognised by what they look like, so each shows a thumbnail.

## Goals

- Use the editor's two-column shell: 220px sidebar, header, 1000px content column, 30px bold page title.
- Sidebar filters: All sites, Sparktype Cloud, On this device, each with a count. A cloud-sites meter ("3 of 5") sits at the foot of the sidebar.
- All sites is one mixed grid, not grouped. Each card carries an origin badge, top right of the thumbnail: a cloud icon for Sparktype Cloud sites, a laptop icon for sites on this device. The badge has an accessible name ("Sparktype Cloud" or "On this device"). Filtered views show the same cards and may omit the badge.
- A grid of cards: thumbnail, status pill on the thumbnail (cloud sites only, top left), origin badge, name, address and updated time (cloud) or page count (local), a row menu.
- Signed out, All sites shows a one-line "Sign in to see your cloud sites." row above the grid. The Cloud filter with no cloud sites shows an empty state with "Create cloud site".
- Real thumbnails captured by the app, with a neutral placeholder before the first capture.

## Non-goals and anti-goals

- No refresh button for thumbnails.
- No storage warning banner. The "your browser may clear data" message is not shown as a banner. It is one line of text on the On this device view, with a quiet "Back up sites" link under it. The card menu has "Back up site".
- Not a redesign of the create, move, open or sign-in dialogs. They keep their current designs.

## Layout and states

- **Header:** search, Open or import (outline), Create site (primary), avatar. Signed out: a Sign in button replaces the avatar.
- **Status pill** (on the thumbnail): Online, Offline, Going online, Suspended. Words as decided on 2026-12-12 (`docs/plans/2026-12-11-cloud-publishing-structure.md`). A suspended card is dimmed and a billing banner with Fix billing sits above the grid.
- **Signed out:** the Cloud filter shows "Sign in to see your cloud sites" with a Sign in button. The sidebar foot says "Sign in to sync sites across your devices."
- **No sites:** one empty state with Create a site and Open or import.
- **Phone (390):** one column; the filters move to the bottom bar as the editor's sidebar does.
- **Menus:** cloud card: Edit site, Visit site, Site settings, Take site offline (or online), Download a local copy, Delete site. Local card: Edit site, Site settings, Move to Sparktype Cloud, Export a backup, Delete site.
- Create site selects Sparktype Cloud by default (decided 2026-12-13). A signed-out person meets the sign-in prompt as soon as the dialog opens on Cloud (see gap B5 in `docs/sites-page-gap-check.md`).

## Review changes (2026-12-13, ux-writing and ux-structure)

- **Copy cut:** page subtitles on All sites and Cloud, the "3 of 5 sites" count in section headings (the sidebar meter and filter counts carry it), the "Sites" group heading in the sidebar, the signed-out feature line and the signed-out sidebar prompt.
- **Copy changed:** "Open or import" is now "Import" (opening a cloud site that is not on this device is the card's job); "Create a site" is now "Create site"; "Export a backup" is now "Back up site"; the local subtitle is "Your browser can delete these sites. Back up the ones you want to keep." The billing banner is templated: "{n, plural, one {{name} is} other {# sites are}} offline because your payment failed."
- **Filters are navigation:** links with `aria-current`, driven by a query parameter (`?show=cloud` or `?show=local`), so Back and a copied address work.
- **Card click target:** the whole card, led by the name as a link, opens the site (Edit). The row menu and Visit site are separate controls. The thumbnail is decorative (`alt=""`). Row menu target is 28px on desktop, 44px on touch.
- **Long names:** clamp to two lines; the full name is the title attribute.
- **Back up sites** is a button styled quietly. With more than one local site it opens a picker (not yet designed).
- **States now designed:** All sites signed out, All sites with no cloud sites, search with no results, cloud list loading (skeleton card), cloud list failed to load, a cloud card not on this device yet, a cloud card that needs attention, a long name.
- **Phone:** the icon-only Create site button needs an accessible name.

## Thumbnails

- **What:** a capture of the site's home page, rasterised from the same self-contained HTML the in-app preview renders (`render` with `forIframe`), in a hidden same-origin iframe at 1200 x 900, then downscaled to about 640 x 480 and stored as WebP (30 to 60 KB). 4:3, to match theme thumbnails (`docs/theme-thumbnails.md`); the cards become 4:3.
- **Rasteriser:** `html2canvas-pro`, already a dependency and unused.
- **Storage:** local database, keyed by site id, with the capture time. Not part of a site's export or backup; it can be rebuilt.
- **Triggers (no manual refresh):**
  1. On publish: when a publish to a provider succeeds, and when a site goes online on Sparktype Cloud.
  2. On leaving the editor for the Sites page, when the site changed since its last capture.
- **Before the first capture, and on any failure:** a neutral placeholder (grey tile with an image icon). Never an error message.
- **Cloud sites not on this device:** show the placeholder. Uploading the capture to the service so every device shows it is a second step and needs a thumbnail field in the cloud service.
- **Risk:** `html2canvas` does not render everything (some filters and blend modes, fonts that have not loaded, sticky positioning). First step is a spike on the two bundled themes. If it is not good enough, the fallback is the placeholder only, with the capture approach revisited.

## Approaches considered

- **Capture on publish only.** Simple, matches what went live. Rejected alone: most local sites never publish, so most would stay on the placeholder.
- **Capture on a timer or on save.** Always fresh, but captures while the person is mid-edit and costs most. Rejected.
- **Chosen: on publish and on leaving the editor.** Fresh where it matters, no button, no work during editing.

## Left to the builder

- Where the capture runs and how it waits for fonts and images before rasterising.
- How "changed since last capture" is detected (a content hash or the manifest's updated time).
- Skeleton and loading behaviour for the grid while cloud sites load.
- Removing the old `SitesTable`, `SitesToolbar` and storage banner on this page, and moving `BackupReminderBanner` and `StorageNoticeBanner` behaviour to the quiet text and link.

## Open items

- Account menu: drop Account until the screen exists? (gap A4)
- Cloud thumbnail upload: needs a service change; not in the first build.

## Spike result (2026-12-13)

Captured the home page of a Sparksite site and a Sparkdocs site with `html2canvas-pro` (1200 x 900 hidden same-origin iframe, `srcdoc`, `sandbox="allow-same-origin"`), against the in-app preview.

- **Matches the preview:** layout, colours, headings, lists, blockquote, footer, the Sparkdocs sidebar and header. Scripts in the captured page are blocked by the sandbox, which is wanted. Capture took 75 to 300 ms.
- **Differs:** word spacing collapses in the serif body font ("Thisis the first paragraphwith"). It looks like text measured before the web font applied. Turning off kerning and ligatures did not fix it. At the stored 640 x 480 size the effect is barely visible.
- **A site with no homepage** renders the 404 page; the capture must return nothing in that case, so the placeholder stays.
- **Verdict:** good enough for a card thumbnail. Proceed. If the text spacing bothers anyone at card size, revisit with a different font-loading wait.
