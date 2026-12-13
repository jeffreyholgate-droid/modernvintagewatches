# Choosing watches by photograph quality

## Daily workflow

Open **Admin → Inventory**. For new arrivals, use **Active candidates → Needs review**. To see every previous decision, including any published watch on hold, choose **All watches** first.

1. Open **Review source photos** and **Check eBay listing**. This is a read-only check against the current listing. If it has changed, refresh the inventory and inspect the new information. An unknown result means availability is unconfirmed.
2. Compare the full-resolution photographs. Choose a clear near-front view with legible dial printing and date, the whole case and crown, natural reflections, enough separation around the edges, and visible wear. Reject distracting glare, blur, clipped highlights and cropping that conceals condition. Extra detail shots remain valuable evidence.
3. Use **Hold for photos** with a specific request if no photograph meets the standard. A hold takes the watch off the shop and blocks new checkout, without erasing the listing or its approvals. Reopen the same review to change the decision.
4. On a suitable photograph, complete the visual checks and use **Mark suitable**. This unlocks drafting. An already published watch or preview can return immediately if the chosen image matches the current cover. A different choice can hide it until the matching cover is ready.
5. Review the actual studio result against the exact original, including the print, crown, link gaps, contact shadows, scratches and wear. Obtain the necessary photo permissions before use. The source selection does not approve an edit, release a proof, publish a draft or allow a draft purchase.

## How the decision is applied

- Each admin-only decision is stored as a separate service-side settings row keyed by `photo-selection:<item id>`. Pricing reads only the default row. There is no table migration.
- A selection is bound to the listing ID, eBay ID and ordered seller photo URLs. A change to that list requires review again. A price-only refresh retains the selection. An unchanged URL cannot establish whether the underlying file has been replaced. Studio proof review separately verifies file hashes.
- Concurrent decisions use version checks. A stale review must be reopened. Holds require a reason. Public catalogue and product responses strip internal notes and versions.
- All environments require a decision. The preview may display a released cream or espresso cover on a draft. The normal catalogue still requires an active published listing and the matching selected cover. Existing legacy listings retain their original cover path only when the selected source matches.
- A new checkout checks the current gallery and seller through eBay, then rechecks sale eligibility before requesting the reservation. Existing orders continue through the existing reconciliation flow. The decision and reservation are separate database operations.
- Old signed preview links can remain valid for their original lifetime of up to four hours. A hold prevents new links from being issued by the shop.

## Before promoting a deployment

Verify decisions **in the target environment** and count the eligible published watches. A database without suitable decisions gives an empty catalogue. Check the actual cover in both collection and product views as the preview covers do not transfer to production. Test a hold, a stale basket, a gallery change, a Stripe sandbox checkout and a refund before launch. Production release and real payments require separate approval.
