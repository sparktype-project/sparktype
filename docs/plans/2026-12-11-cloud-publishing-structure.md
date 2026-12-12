# Publishing structure: pages, sites and Sparktype Cloud

Status: structure agreed with Matt on 2026-12-11. Not built. Strings go through `ux-writing` before any screen is final.

## Why

The big Publish button in the editor header opens the old local publishing dialog (ZIP, Netlify, GitHub) on every site, including cloud sites, and sits where a person expects "publish this page". Three different ideas share the word "publish":

- A page being published or a draft (`published` frontmatter).
- A site being deployed somewhere (export, Netlify, GitHub).
- A cloud site being online.

Today cloud sites also go live automatically: the sync engine builds the public tree on every sync and the service moves `live_revision` on every commit with a built tree. There is no way to hold a site back or take it down.

## Decisions (Matt, 2026-12-11)

1. Edits to a published page on a **cloud site** are held in the editor and are not saved or synced until the author presses **Update**. Closing the window loses them and the page reverts to the last published version. Drafts autosave as usual. Site-wide changes (menus, theme, settings, collection settings) still go live automatically. Local sites are unchanged: published pages keep autosaving, because nothing goes live from a local autosave. Update is one click with no review step.
2. New cloud sites start **Offline**.
3. Pages and collection items have one primary action, **Publish**. There is no Save as draft button: autosave is the save and the header reads "Draft • Saved" (Ghost's model). Nothing is published on create; new content is a draft until the author publishes it.
3a. Publish opens a full-screen flow: step 1 always shows the main page details (title, description, address, tags, feature image) pre-filled for review, step 2 is the final review (when, and whether to take the site online too), then a done screen. Gaps from the pre-publish checks become fields; only a missing title blocks.
3b. Taking a site online uses the same flow shell: step 1 fixes site-wide gaps (draft homepage blocks, pages without a description are skippable), step 2 is the review.
4. A published item can be unpublished later with the Published toggle.
5. Cloud sites have an Online/Offline state so the owner can make the site public when ready, or take it down to work on it.

## Object model

| Object | State | Set by | Meaning |
|---|---|---|---|
| Page or collection item | Draft or Published | Author, per item | Included in the public tree or not |
| Cloud site | Online or Offline | Owner | Whether the public tree is served |
| Cloud site | Suspended | Billing (system) | Offline, not reversible by the owner; shown differently |
| Local site | none | n/a | Export or deploy is an action, not a state |

Public visibility of a cloud page = site Online AND page Published. The editor shows both, because the cause of "why can't I see it" is always one of them.

## Task statements

- **Author** arrives from the editor to **finish a page**, and is done when **the page is public (or left as a draft)**. Primary action: Publish.
- **Owner** arrives from the editor or sites list to **take the whole site down while redesigning**, and is done when **visitors see the offline page and editing is unaffected**. Primary action: Take offline.
- **Owner** arrives from a new cloud site to **launch it**, and is done when **the address serves the site**. Primary action: Take it online.
- **Local-site owner** arrives to **export or deploy**, and is done when **the zip or deploy finishes**. Primary action: Publish site (site menu, not the page header).

## Screen hierarchy

### Editor header (content page or collection item)

Left to right: back, page title area with status text, then on the right sync state, Preview, the page actions, and the site-status control.

- **Primary:** `Publish` when the item is a draft. After publishing it becomes a quiet `Published` state (not a button). Re-publish is not needed: edits sync automatically.
- **Published item, edited:** the status reads "Unsaved changes" and a green `Update` appears beside Unpublish. Leaving with unsaved edits asks "Leave without updating?" (Discard changes / Keep editing), on in-app navigation and on closing the tab. In-app navigation needs a custom guard: the app uses `HashRouter`, which has no `useBlocker`. Edits in the page settings panel are held with the content.
- **Published item:** `Unpublish` replaces Publish, as a quiet outline button. The Published switch in page settings does the same, so the two never disagree. Unpublishing the homepage of an Online site shows a warning first.
- **Status text** (existing `EditorStatus`): `Draft` or `Published`, then the save state.
- **Site status control (cloud only):** small pill `Online` / `Offline` with the address in its popover. It is tertiary in weight, sits apart from the page actions, and opens the take-online / take-offline step. It is never the loud button.
- **Local sites:** no site control in the header. `Publish site` (export, Netlify, GitHub) moves into the site menu and the sites page row menu.

The old big Publish button is removed from the page header. Nothing on the header changes the whole site except the pill.

### Sites page (row)

Status column shows `Online`, `Offline` (the owner's choice), `Publishing`, `Suspended`. A new site shows `Offline` with the row action `Take online`. Local rows keep `On this device`.

### Taking a cloud site online

First time or any time: one step.

1. Pill (or row action) > `Take online`.
2. Pre-publish checks run (existing `runPrePublishChecks`). A draft or missing homepage is a blocking finding, because a draft homepage cannot build.
3. Findings shown; the person can go online when there are none blocking.
4. State becomes Online; address shown with Copy and Open.

### Taking a cloud site offline

Pill > `Take offline`. One confirmation that says visitors will see an offline page and the owner can bring it back any time. Reversible, so a confirmation sentence, not a modal maze. Editing and sync continue.

## Flows

1. **New cloud site:** create (Offline) > write pages (drafts) > Publish a page > Take online > live.
2. **Edit a published page:** edit > autosync > live within seconds. No extra step.
3. **Unpublish one page:** toggle Published off; the page leaves the public tree on the next sync.
4. **Redesign:** Take offline > edit freely > Take online.
5. **Local site:** write > publish pages (draft/published as above) > Publish site from the site menu.
6. **Failure paths:** go-online blocked by a finding (stay Offline, point at the item); sync failed while taking offline (state stays as the service reports it; show retry); suspended site (pill reads Suspended and links to billing).

## States to design

- Draft item, published item, scheduled item (`publishAt`, keeps its current wording).
- Site Offline with no published pages; Offline with published pages; Online; Online but a page you are viewing is a draft (the page shows "Draft, not public").
- Taking online: checking, blocked, working, done, failed.
- Taking offline: confirm, working, done, failed.
- Suspended (billing) distinct from Offline.
- Offline visitor page (what the public sees).

## Service changes

- Add `sites.online boolean not null default false` (migration). Existing sites become Offline; the only existing cloud sites are test sites.
- `PUT /v1/sites/:id/online { online: boolean }` (owner only, gated by suspension). Setting online requires a live revision (`has_built`).
- Registry record derivation: a site is served only when `online` and not suspended; otherwise state `unpublished` (the Worker already serves a "not published" page for that state; change its copy to the offline wording).
- The live pointer keeps moving on commit (cheap, and Online picks up the latest at once); only the registry decides what is served.
- Expose `online` in the site list and `GET /v1/sites/:id`.
- Tests: toggling, suspension wins over online, new sites default Offline, registry record per state, Worker response for unpublished.

## Editor changes

- New pages and collection items default to `published: false`. (This also applies to local sites. Existing items are untouched.)
- Page header: Publish (Unpublish when published); no Save as draft; remove the old big Publish button; `EditorStatus` reads "Draft • Saved".
- Publish flow screens (details, review, done) and the site flow (check site, review) replace the old dialogs; they map pre-publish findings to inline fields.
- `PublishDialog` and its setup are reached only from `Publish site` for local sites.
- Site pill (cloud) with the take-online and take-offline steps; `serviceClient.setOnline`; `siteRows` gets an `online` field and the Offline status.
- Sites page: Offline status, `Take online` row action.
- Creation: a new cloud site is Offline; the create dialog's done state says so and offers `Take online`.
- Collection items: the list's publish toggle stays; the editor for an item gets the same Publish button and flow.
- Pre-publish findings reused for the go-online step.
- Manual-check doc updated (Online/Offline steps replace "Publishing then Live").

## Edge cases

- A draft homepage cannot build. Taking online is blocked with a finding; new sites seed a published homepage so a site is not stuck, while other new pages start as drafts.
- Publishing a page on an Offline site: the page is Published and the pill says the site is Offline. Do not auto-prompt.
- Schedule: a scheduled item stays held back until its time; unchanged.
- Offline is the owner's choice; Suspended comes from billing and wins.

## Order of work

1. Service: `online` flag, endpoint, registry derivation, Worker copy, tests, docs.
2. Editor core: default `published: false`, page header actions, remove the page-level site Publish.
3. Editor cloud: pill, take online/offline, sites page status and actions, client method.
4. Axo boards for the new header, pill popover, go-online checks and offline states (before step 2 and 3 are finalised).
5. Update manual checks; live run.

## Open items

- Copy for every new string (to `ux-writing`).
- What the offline page says and whether it shows the site name.
- Whether the seeded homepage on a brand-new site should be a draft with a block on going online (current proposal: seed it published).
