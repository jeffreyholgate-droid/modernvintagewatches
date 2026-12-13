# New watches from UK retailers

Open **Admin → New watch offers** at `/#/admin/retail`. When this signed-in page opens or returns to the foreground it automatically checks connected retailers whose last check was at least 12 hours ago. It checks for overdue sources every 15 minutes while open. A closed page cannot start a scan. No paid job or subscription is used.

Choose **Check connected sources** to refresh all configured sources immediately or **Scan retailer** for an individual check. **Stop after this check** keeps completed results. Reload queue reads stored results. Empty, blocked and incomplete responses have separate coverage messages.

## What the queue covers

* The Watch Source checks its in-stock sale catalogue and brand-new warranty statement. Stock is based on sale cards. Check delivery terms on the individual product before relying on them.
* Jura Watches compares the sale card with the item page, stock and structured price. A different RRP on a price-match form puts that offer under **Verify RRP**. Check the exact reference with the manufacturer.
* F.Hinds checks up to 12 products on its first sale page against their product pages. Coverage remains partial.
* CW Sellors checks up to four pages each of the luxury and designer collections, then up to 16 product pages. It verifies that the shop's UK price template labels the comparison price as RRP. No retailer script is executed.
* Chapelle, WATCHO and WatchShop check the first sale or watch catalogue page, then verify up to 18 products in descending discount order. WatchShop requires the UK ticket price field to be labelled RRP. Banks Lyon checks the first clearance page and excludes ex-display and unworn offers.
* Source coverage includes direct links and searches for other retailers. These are discovery links. The retailer directory is expandable and does not imply a feed agreement. A search result or previous selling price alone cannot establish RRP.
* Use [approved feeds](approved-retail-feed.md) where authorised, **Add an offer** for a single checked product or **Import CSV** for up to 3,000 rows. The template is in the dialog. Check the retailer's supply and reuse terms before using a feed or listing.

## Decision rules

Only in-stock new watches in GBP with an explicit RRP and retailer price at or below 85% of that RRP qualify. The server compares integer pence before rounding. This is the acquisition test. A price tagged “Was” alone is insufficient. For manual imports the operator confirms condition, current availability, watch category, price and evidence.

**40%+ first** puts current offers at or below 60% of RRP first. Within each group, the existing MVW price check and RRP warnings take precedence, followed by the supplier discount. Use **40%+ only** to hide lower discounts, then filter for **Meets target** or **Verify RRP**. A stale offer cannot be priority.

**Meets target** uses a second check. MVW's estimated price must still be 15% or more below RRP after applying the existing watch pricing policy. The estimate assumes zero inbound freight. Confirm that cost, current prices, availability, warranty, resale eligibility and permission for imagery before moving to a listing. A retailer's discount alone does not indicate a profit.

A complete scan replaces that source's snapshot. Partial scans retain missing previous offers as stale. Manual uploads merge by product URL. Offers older than 24 hours require another check. Reload the queue to refresh the age calculation. A source with no confirmed response is never reported as a complete catalogue.

The private API uses the existing authenticated ingestion route with `channel=retail`. Snapshots live under `retail-watch:v1:` in the service-side settings table. Writes check the previous revision. The customer catalogue, eBay refresh and checkout do not read these snapshots. There is no automatic purchasing, copying of retailer photos, publication, or direct retailer checkout path.

## Adding sources

Add the retailer and its verified URL in `server/retailers/directory.ts`. New sites start in import mode. For website integrations, only request fixed retailer paths, respect access restrictions, fail closed on missing evidence and report any incomplete coverage. Add parser fixtures to tests and register the adapter in `api/_lib/retail.ts`. Run `pnpm typecheck`, `pnpm build` and `node scripts/test.mjs`.
