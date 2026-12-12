# Sites page: design brief

For the Axo "Sparktype Cloud" page. Source of truth for the product model is `docs/services-cloud-design.md` (sections 3 and 9); this brief covers only the sites page and the flows that start from it.

## Purpose

The sites page is the home screen of `app.sparktype.org`. It answers one question: "which of my sites do I want to work on?" It also holds the two ways to start something new: create a site, or sign in to see cloud sites.

One primary action per state:

- Signed out: **Create a site**. Signing in is secondary and always visible.
- Signed in: **Create a site**.
- Past due or suspended: **Fix billing**, above the list.

## Two kinds of site

Both kinds are edited from a copy stored in this browser. Cloud adds sync and hosting on top of that copy.

| | Local | Cloud |
| --- | --- | --- |
| Where you edit | This browser | This browser, kept in sync with Sparktype Cloud |
| Other devices | Not available | Sign in and the site is there |
| Hosting | None until you publish elsewhere | `name.sparktype.site`, optional custom domain. Online or offline, the owner's choice |
| Cost | Free | Paid, no free tier |
| Needs an account | No | Yes, plus a subscription |
| Editing later at `yoursite/admin` | No | Yes |

Say this once, plainly, in the create flow. Do not repeat it on the page.

## Account: sign up and sign in

- There is one flow. Enter an email, receive a link, click it, you are signed in. A first-time email creates the account. Do not ask people to "register" separately.
- Signed out, the page still shows local sites. Signing in is not required to use Sparktype.
- Signed out, the cloud area shows a short line and one button: "Sign in to see your cloud sites".
- Signing in happens in a small dialog or panel, not a separate page. It has three states: enter email, "Check your email" (with resend and change email), and signed in.
- After the link is clicked, the person returns to the sites page, now showing cloud sites. If they came from "Create a cloud site", they continue that flow.
- Signed in, show the email and a menu with Account, Billing and Sign out. Account and Billing are separate screens, not part of this brief.

## Layout

- Header: logo, signed-in menu or "Sign in", and the primary "Create a site" button.
- A banner area under the header, used only for billing problems (see states).
- One list of every site, newest activity first, with filter chips (All, Cloud, On this device) and a search field. A cloud icon beside the name marks a cloud site. A local site shows "On this device" and its size under the name.
- If a filter has no sites, show a one-line empty state with its own action, not a blank gap.
- Each site is a row or card. Rows scale better; the site count limit is about 10.

### Cloud site row

- Name.
- Address, as a link ("Visit site").
- Status: Online, Going online, Offline, Suspended (see "Site status" below). A new cloud site is Offline.
- Sync state: Synced, Syncing, Not synced (with a reason). This is separate from the site status.
- Last updated time, in plain words ("2 hours ago"). The service has no separate publish time, so this is when the cloud copy last changed.
- Open (primary), and a menu with Settings, Visit the address, Download a local copy, and Take site online or Take site offline depending on the status.
- If the site has a custom domain, show that as the address and the `sparktype.site` one in the menu.

### Local site row

- Name, last edited, size if useful.
- Open (primary), and a menu with Move to Sparktype Cloud, Export, Delete.

### Site status

A cloud site is Online or Offline. This is the owner's choice (`docs/plans/2026-12-11-cloud-publishing-structure.md`); a page being published or a draft is a separate thing, set per page.

| Status | Meaning | Row | Action |
| --- | --- | --- | --- |
| Offline | The owner has not taken the site online, or has taken it down. Visitors see an offline page. Editing and sync carry on. | Grey dot, "Offline" | Take site online |
| Going online | The owner took it online in the last 90 seconds. The address can show a 404 for about a minute while it warms up. | Amber dot, "Going online", note "This can take a minute" | None |
| Online | The address serves the site. | Green dot, "Online" | Take site offline |
| Suspended | Billing has taken the site offline. The owner cannot change it. Wins over Online and Offline. | Red dot, "Suspended", note "Offline. Open to read only" | Fix billing |

- A new cloud site is Offline, including one just moved from this browser. It stays Offline until the owner takes it online.
- Taking a site online runs the pre-publish checks first. A draft or missing homepage blocks it.
- Taking a site offline asks once: visitors will see an offline page and the owner can bring the site back any time.
- Local sites have no status. Export or deploy is an action, not a state.

## Creating a site

One dialog, two steps.

1. **Where should it live?** Two choices side by side:
   - **On this device.** Free. Stays in this browser.
   - **On Sparktype Cloud.** Price, sync across devices, your own address, optional custom domain.
2. Then the details:
   - Local: site name, then create and open it.
   - Cloud: site name and address (`name.sparktype.site`), with live availability as they type.

Cloud rules:

- Not signed in: after choosing Cloud, ask them to sign in first, then return to the same step.
- Signed in with no subscription: go to checkout (Stripe) before the site is created. On return, create the site and open it (Offline). If they cancel at checkout, return to step 2 with their entries kept.
- Signed in with an active subscription: create and open it. The new site is Offline; the done state says so and offers Take site online.
- The address field is the only place slug problems appear: taken, reserved, too short, invalid characters. Messages say what is wrong and offer a fix ("`blog` is taken, try `blog-2`").

## Moving a site

- **Move to Sparktype Cloud** (local row menu): same requirements as creating a Cloud site. The site stays in this browser and starts syncing; a progress state shows while the first version uploads, then the new address. The site arrives Offline: the done state offers Edit site and Take site online. The row gains the cloud icon. Nothing is removed from the browser.
- **Download a local copy** (cloud row menu): makes a separate local site in this browser that is not synced. It is for leaving the cloud or keeping a snapshot. The cloud site is untouched. Removing the cloud site is a separate, confirmed action in site settings.
- **A cloud site that is not on this device yet** (signed in on a new browser): the row shows it with an "Open" action that downloads it into this browser first, with a progress state, then opens it.

## States to design

| State | What the page does |
| --- | --- |
| Signed out, no local sites | Welcome: Create a site, Sign in. |
| Signed out, local sites | Local list, plus the "Sign in to see your cloud sites" line. |
| Signed in, none yet | One empty state with Create a site. |
| Signed in, sites | Cloud list, then local list. |
| Loading cloud sites | Skeleton rows in the cloud section only. Local sites show at once. |
| Cloud list failed | "Couldn't load your cloud sites" with Retry. Local sites unaffected. |
| Past due (payment failed, within 14 days) | Banner: "Your last payment failed. Update your card by <date> to keep your sites online." Everything still works. |
| Suspended or canceled | Banner: "Your sites are offline." Cloud rows show Suspended. Opening a site is read-only; download is always available. Action: Fix billing. |
| Hit a limit (sites, storage, domains) | Message at the point of action, never a generic error. Say which limit and what to do. |
| Session expired | Cloud sites already in this browser stay listed and editable. The row shows "Sign in to sync" and changes are kept and sent after sign-in. Cloud sites not on this device are hidden until sign-in. |
| Signed out, cloud site in this browser | Same as session expired: listed, editable, with "Sign in to sync". |
| Sync problem | Row shows "Not synced" with the reason in plain words (offline, signed out, payment needed). Editing is never blocked by it. |

## Copy rules

- Write about the person's things: "your sites", "your address".
- Sentence case. Buttons are a verb and an outcome: "Create a site", "Move to Sparktype Cloud", "Fix billing".
- Never show a raw error code. Refusals from the service (402 payment needed, 403 limit or suspended) map to the messages above.

## Not in this brief

Account screen, billing screen, site settings (address, custom domain wizard, danger zone), the lapsed-state editor screens, and the future `/admin` entry. They follow once this page is agreed.

## Decisions for you

1. **Account and local-first:** may someone use only local sites and never sign in, with Cloud as an upsell in the create dialog? This brief assumes yes.
2. **Price display:** show the price in the create dialog, or only at checkout? This brief assumes in the dialog.
3. **Order of sections:** decided. One mixed list with a cloud icon and filters.
4. **Slug:** is the Cloud address chosen at creation, or derived from the site name and editable later? This brief assumes chosen at creation.
5. **Site status:** decided (2026-12-12). Online and Offline, the owner's choice, replacing the earlier Live, Publishing, Not published yet, Unpublished and Couldn't publish. Suspended stays as the billing state.

## Design notes (Axo boards in the Sparktype file)

Boards: Sites - signed in, Sites - cloud row menu, Sites - local row menu, Create site (where should it live, local details, cloud details, address taken), Delete site - confirm.

- **Row status and sync.** Status (Online, Going online, Offline, Suspended) is always shown. A sync line appears only when something is wrong ("Not synced, you're offline"), so a healthy row stays quiet. Going online says "This can take a minute" for 90 seconds after the site is taken online, then becomes Online. The row does not check that the address responds.
- **Cloud row menu.** Settings, Take site online (when Offline) or Take site offline (when Online or Going online), Visit <address>, Download a local copy. A custom domain lists both addresses, the custom one first. No Delete: removing a cloud site is a confirmed action in Settings.
- **Local row menu.** Move to Sparktype Cloud, Export, then Delete in red below a divider. Move keeps the site in this browser; the row gains the cloud icon.
- **Create dialog.** Step 1 shows two cards, On this device (Free) and On Sparktype Cloud (price, sync, own address, own domain), with the cloud card selected by default. This is the one place the two kinds are explained. The price shown ($8 a month) is a placeholder until it is set.
- **Local details.** Site name only. Create site.
- **Cloud details.** Site name, then an address field with a fixed `.sparktype.site` suffix and live availability underneath ("harbour-cafe.sparktype.site is available"). With no subscription the button reads "Continue to payment" instead of "Create site". Not signed in: sign in first, then return to this step.
- **Address problems** show only under the address field, say what is wrong and offer a fix: "blog is taken. Try blog-2" (the suggestion fills the field). Create site is disabled until the address is valid. The other cases (reserved, too short, invalid characters) use the same line.
- **Delete site.** Local sites only. Says what is removed and from where ("This removes the site from this browser. It can't be undone."). An "Export site" button sits on the left, apart from Cancel and the red Delete site button, so the person can keep a copy first. There is no claim about whether the site has been exported.
- **Sign in.** A dialog with two steps. Enter email: one field and "Email me a link", with a line saying you don't need an account to use Sparktype on this device. Check your email: shows the address, "Send it again" (with a 30 second wait), "Use a different email", and a spam hint. Coming from "Create a cloud site" or "Move to Sparktype Cloud", the person returns to that step once the link is opened.
- **Account menu.** Email and "4 of 10 cloud sites", then Account, Billing, Sign out.
- **Signed out.** No sites: "Make a site" with Create a site (primary) and Sign in. With local sites: the list, plus a quiet strip "Sign in to see your cloud sites."
- **Past due.** An amber banner under the header: "Your last payment failed. Update your card by <date> to keep your sites online." with Fix billing. Everything still works.
- **Suspended.** A red banner: "Your sites are offline." and what still works (open to read, download). Cloud rows show Suspended and "Offline. Open to read only", with Fix billing in place of Take site online. Local sites are unaffected.
- **Empty and loading.** Signed in with no sites: one empty state with Create a site. While cloud sites load, skeleton rows for them only; local sites show at once. If loading fails: an inline strip "Couldn't load your cloud sites." with Try again; local sites stay listed.
- **Session expired.** Cloud sites already in this browser stay listed and editable with "Sign in to sync"; a strip says changes are kept and sync after sign-in. Cloud sites not on this device are hidden.
- **No matches.** The search term is shown in the message, with Clear search.
- **Payment.** With no subscription the cloud details button reads "Continue to payment", with a line "$8 a month. You'll pay on the next screen, and you can cancel any time." If they cancel at checkout they return to step 1 with their entries kept.
- **Site limit.** Shown at the point of action, in the create dialog: the Cloud card is disabled and says "All 10 cloud sites used. Delete a cloud site you no longer need to make room for a new one." The person can still create on this device.
- **Move to cloud.** Choose an address (prefilled from the name, same availability line), then an uploading state with progress ("12 of 20 files", keep this tab open), then a done state: "<name> is on Sparktype Cloud", the new address, and Edit site and Take site online. The site is Offline until taken online.
- **Open a cloud site that is not on this device.** Progress dialog "Getting <name> ready", with Cancel, and a line that this only happens the first time.
- **Sign in, other states.** Invalid email ("That doesn't look like an email address. Try name@example.com."), couldn't send (an error strip and Try again), link expired (email prefilled, "Email me a new link"), and arriving from Create or Move (title "Sign in to create a cloud site", and they return to that step).
- **Address, other states.** While checking: a spinner line "Checking <address>" and Create site disabled. Too short: "Use at least 3 characters." The same line, in the same place, covers the other refusals: reserved ("<name> is reserved. Try <name>-2"), invalid characters ("Use letters, numbers and hyphens only."), and taken.
- **Payment cancelled.** Back on step 2 with entries kept and a neutral strip: "Payment cancelled. You weren't charged."
- **Upload failed.** "Couldn't move <name>": says how far it got, that the site is still on this device and nothing was lost, and offers Try again.
- **Row statuses.** Offline (grey dot), Going online (amber), Online (green), Suspended (red). Sync lines: "Not synced, you're offline", "Not synced, payment needed", "Sign in to sync". Every status has a word as well as a dot.
- **Overflow.** Long site names, addresses and emails truncate with an ellipsis; the full text is available on hover and to screen readers.
- **Download a local copy.** A toast: "A local copy of <name> is on this device." with Open. The copy is named "<name> (copy)".
- **Steps.** The create dialog shows "Step 1 of 2" and "Step 2 of 2". Sign-in and payment sit between them when needed but are not counted.

### Requirements the boards can't show

- Every icon-only control has an accessible name: "Actions for <site>" on each row menu, "Close" on dialogs, and "Cloud site" on the cloud icon.
- Icon controls have a hit area of at least 24 by 24 pixels, even where the icon is smaller.
- On the Cloud filter, signed out, the list is replaced by the sign-in prompt.
- A banner is announced to screen readers when it appears (role alert for Suspended).
- "4 of 10 cloud sites" needs a singular form for a limit of 1.
- Sign-in links: do not say "open it on this device" unless the link only works in the browser that asked for it.

- **Still open.** Real limits (sites, storage, domains) and the wording for storage and domain limits; the checkout page itself; the account and billing screens.
