# Sites page: gap check against the brief

Date: 2026-12-12. Brief (updated the same day for Online and Offline): `docs/cloud-sites-page-brief.md`. Method: three read-only audits (the list and its states; the create, move and open dialogs; sign-in and the account menu), each requirement checked against the code and its tests. The biggest findings were then checked by hand. The Axo boards were not compared pixel by pixel.

Nothing here is a broken flow. Every state in the brief's table exists in some form. The gaps are copy, a few missing details and a few places where the brief and the product have moved apart.

## A. Decisions (the brief and the code disagree, and one of them should change)

1. **Status words. Resolved 2026-12-12.** Online and Offline, the owner's choice. The brief now has a "Site status" section (Offline, Going online, Online, Suspended) and its rows, menus, create and move flows are updated to match. "Not published yet", "Unpublished by you" and "Couldn't publish" are removed.
2. **Default card in the create dialog. Resolved 2026-12-12:** Sparktype Cloud is selected by default, as the board and the brief's design notes have. The code still selects "On this device" and a test locks that in, so this is now a code change (batch 2, with B5: the sign-in gate must then fire when Cloud is the default and the person is signed out).
3. **Cancelled checkout. Resolved in the brief:** it now says step 2 with entries kept, as the design notes and the code do.
4. **Account menu.** The brief lists Account, Billing and Sign out. There is no Account item and no Account or Billing screen; Billing opens Stripe. The brief puts those screens out of scope. Decide whether the menu should show Account at all before the screen exists.
5. **Signed in, nothing yet. Resolved in the brief:** one empty state, as the design notes and the code have.

## B. Gaps to fix, most noticeable first

1. **Local rows show no "last edited" time or size.** `useSiteRows.ts` never passes `updatedAt` or `sizeBytes` (the model supports both). Local rows also sort as "age unknown". This needs a source for last-edited (the manifest stores none today).
2. **Empty filter.** A filter with no sites shows a bare table header, not a one-line empty state with an action. The signed-out Cloud filter is not replaced by the sign-in prompt either.
3. **Move done screen** shows "<name> is on Sparktype Cloud" with Edit site and Take site online. The brief wants the new address shown. "Open <name>" was probably replaced by Edit site; the address is the real gap.
4. **Address copy.** Reserved says "That address isn't available." and offers no fix; the brief says "<name> is reserved. Try <name>-2". Invalid characters says "Use lowercase letters, numbers and hyphens."; the brief says "Use letters, numbers and hyphens only." Tests lock the current text.
5. **Sign-in gate in the create dialog.** It fires at the step 2 button, not when Cloud is chosen. While signed out the address check is off and the button is enabled for an invalid address, so a person returns from sign-in to an unchecked address.
6. **"Sparktype Services"** is still user-visible in about 15 strings: the service error messages, the sign-in error, the conflict dialog, the sync indicator tooltip and "Open from Sparktype Services". The product is Sparktype Cloud. `OpenFromServicesDialog` may now be dead code (the sites page uses `OpenCloudSiteDialog`).
7. **Accessibility.**
   - The shared dialog close button is a 16 px icon with no padding. Below the 24 px minimum, on every dialog.
   - Row menus are named "More actions for X"; the brief says "Actions for X". The tests assert the wrong string.
8. **Smaller copy differences:**
   - "Send another link (30)" against "Send it again".
   - "cancel at any time" against "cancel any time".
   - Open dialog title "Downloading <name>" against "Getting <name> ready".
   - Session-expired strip says "Sign in to sync your changes." against "changes are kept and sent after sign-in".
   - Suspended note "Offline. Read only." against "Offline. Open to read only".
   - The cloud address is shown without the words "Visit site".
   - No `sparktype.site` entry in the menu when a custom domain is set.
   - Signed-out empty state is "Welcome to Sparktype" with a text link, not "Make a site" with a Sign in button.
   - Filter chip says "Cloud" (brief: "Cloud sites").
9. **Move progress** shows the file counts only to screen readers. The Open dialog shows them.
10. **Error text blames the connection** for server and other non-network failures in create, move and open. Codes with no specific message: `stale`, `missing_blobs`, `too_large`, `not_found`, `invalid`, `server`, `offline`, `not_ready`. Open also shows the connection message for a 402 or 403.
11. **Sync lines.** Synced and Syncing are never shown (acceptable: the brief wants a quiet healthy row). A sync error shows "Not synced" with no reason.
12. **Last published time** uses the remote `updatedAt`; there is no real publish timestamp.

## C. Missing tests

Hollow-dot "not published" row, 24 px hit areas, address and email hover titles, the singular "1 cloud site", the dialog's Close name, the signed-in state of the sign-in dialog, "Step 2 of 2", the "cancel at any time" payment line, an empty filter.

## D. Outside the sites page but found on the way

Title Case buttons and headings in the editor ("Save Changes", "Add Tag", "Create New Collection", "Try Again", "Reload Page", "Keep All Local", "Disable Protection", "Go Back"). Error boundaries show `error.message` raw.

## E. Things the code does that the brief does not mention

Take site online and offline (row and header), a Fix billing button inside a suspended row, "Needs your attention" for sync conflicts, a "Not on this device yet" subline, a Going online window of 90 seconds, "Check the spelling.", search hidden under 5 sites and chips hidden without a cloud row, a Back button on step 2, "Already paid? Check again", a "Manage cloud sites" link on the limit card, deleting the local site if cloud creation fails, a 15-minute expiry on the sign-in intent, a sign-out toast.

## Suggested order

1. Decide A4 (Account menu). A1, A3 and A5 are done in the brief; A2 is decided (Cloud) and needs the code change.
2. One batch for copy and accessibility: B4, B6, B7, B8, B10 and their tests.
3. One batch for rows and empty states: B1, B2, B3, B5, B9.
