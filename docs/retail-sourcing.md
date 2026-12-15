# New watches from UK retailers

Open **Admin → New watch offers** at `/#/admin/retail`. When this signed-in page opens or returns to the foreground it automatically checks connected retailers whose last check was at least 12 hours ago. It checks for overdue sources every 15 minutes while open. The [preview scheduler](retail-background.md) also checks due work independently of the browser. Individual requests are bounded and need no paid model.

Choose **Check connected sources** to refresh all configured sources immediately or **Scan retailer** for an individual check. **Stop after this check** keeps completed results. Reload queue reads stored results. Empty, blocked and incomplete responses have separate coverage messages.

## What the queue covers

* The Watch Source checks its in-stock sale catalogue and brand-new warranty statement. Stock is based on sale cards. Check delivery terms on the individual product before relying on them.
* Jura Watches compares the sale card with the item page, stock and structured price. A different RRP on a price-match form puts that offer under **Verify RRP**. Check the exact reference with the manufacturer.
* F.Hinds checks up to 12 products on its first sale page against their product pages. It removes conflicting duplicate SKUs and sub-15% discounts before ranking by discount, so offers at 40% or more receive the first checks. Coverage remains partial.
* CW Sellors checks up to four pages each of the luxury and designer collections, then up to 16 product pages. It verifies that the shop's UK price template labels the comparison price as RRP. No retailer script is executed.
* Chapelle, WATCHO and WatchShop check the first sale or watch catalogue page, then verify up to 18 products in descending discount order. WatchShop requires the UK ticket price field to be labelled RRP. Banks Lyon checks the first clearance page and excludes ex-display and unworn offers.
  Conflicting sale card amounts for one product URL trigger a hold. Chapelle's separate previous price is ignored only between an explicit current price and an explicit RRP. WATCHO checks for conflicting stock, price, market and reference details on both discovery and renewal.
* The [additional retailer checks](retail-background.md) run on the protected preview. The private review list keeps former prices separate from verified offers and expires after 24 hours. A previously higher selling price cannot qualify as RRP. The prefilled review form leaves RRP, evidence and confirmation blank.
* Source coverage includes direct links and searches for other retailers. These are discovery links. The retailer directory is expandable and does not imply a feed agreement. A search result or previous selling price alone cannot establish RRP.
* Use [approved feeds](approved-retail-feed.md) where authorised, **Add an offer** for a single checked product or **Import CSV** for up to 3,000 rows. The template is in the dialog. Check the retailer's supply and reuse terms before using a feed or listing.

## Decision rules

Only in-stock new watches in GBP with an explicit RRP and retailer price at or below 85% of that RRP qualify. The server compares integer pence before rounding. This is the acquisition test. A price tagged “Was” alone is insufficient. For manual imports the operator confirms condition, current availability, watch category, price and evidence.

**40%+ first** puts current offers at or below 60% of RRP first. Within each group, the existing MVW price check and RRP warnings take precedence, followed by the supplier discount. Use **40%+ only** to hide lower discounts, then filter for **Meets target** or **Verify RRP**. A stale offer cannot be priority.

**Meets target** uses a second check. MVW's estimated price must still be 15% or more below RRP after applying the existing watch pricing policy. The estimate assumes zero inbound freight. Confirm that cost, current prices, availability, warranty, resale eligibility and permission for imagery before moving to a listing. A retailer's discount alone does not indicate a profit.

A complete scan replaces that source's snapshot. Partial scans retain missing previous offers as stale. Manual uploads merge by product URL. Offers older than 24 hours require another check. Reload the queue to refresh the age calculation. A source with no confirmed response is never reported as a complete catalogue.

The private API uses the existing authenticated ingestion route with `channel=retail`. Snapshots live under `retail-watch:v1:` in the service-side settings table. Writes check the previous revision. Only the reviewed New preview can display a projection of these snapshots. The production catalogue, eBay refresh and checkout do not read them. There is no automatic purchasing, copying of retailer photos, publication, or direct retailer checkout path.

## Adding sources

Add the retailer and its verified URL in `server/retailers/directory.ts`. New sites start in import mode. For website integrations, only request fixed retailer paths, respect access restrictions, fail closed on missing evidence and report any incomplete coverage. Add parser fixtures to tests and register the adapter in `api/_lib/retail.ts`. Run `pnpm typecheck`, `pnpm build` and `node scripts/test.mjs`.

## Selected product page checks

In the protected preview, **Selected product pages** rechecks supported manual selections from F.Hinds, Chapelle, WATCHO, Rubicon Watches, Francis & Gaye and Watches of Switzerland. It does not crawl arbitrary imported links. Each site is limited to 25 selected products per pass. When time or the request limit runs out, outstanding links move to the front of the next pass. Access restrictions stop requests to that site. The coverage message separates failed checks, pending links and selections needing a manual check.

Francis & Gaye checks the reviewed Maurice Lacroix URL format, UK currency, stock display, variant quantity, product reference, sale price and explicit RRP. For the two reviewed Watches of Switzerland Astrons (SSJ013J1 and SSH177J1), the previous retail price alone is insufficient. The check also requires matching, in-date price evidence from the [SSJ013J1](https://www.seikoboutique.co.uk/product/astron-gps-solar-sapphire-blue-crystal-box-ssj013j1/) or [SSH177J1](https://www.seikoboutique.co.uk/product/astron-gps-solar-dual-time-chronograph-in-silvery-grey-ssh177/) manufacturer page.

An attempted check that cannot verify the offer hides that selection. A subsequent successful check restores an unchanged offer. Changes to prices, exact identity or approval details still require review. A CSV row with the same retailer, product URL and reference as an existing manual record now marks it stale when its stock, condition, discount or RRP evidence fails validation. Resolve conflicting rows in the file before importing again. Rechecking products does not confer commercial rights or activate ordering.
