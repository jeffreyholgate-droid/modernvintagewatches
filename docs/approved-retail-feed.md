# Approved new-watch feeds

## Automatic downloads

Every directory entry can use a dedicated retailer feed on subsequent scans. Keep `MVW_RETAIL_CONNECTIONS` in the server's **preview** environment. Its value is a JSON object keyed by retailer ID as defined in `server/retailers/directory.ts`. Configure only feeds that the business may use for this purpose. A programme listing or ordinary affiliate membership alone does not establish that permission.

* Supply `commercialUseApproved` as the boolean true, `format` as `mvw` and `url` as the authorised HTTPS URL on the retailer's directory hostname, its bare domain or its feeds subdomain. The response must be a fresh single-merchant JSON snapshot using the contract below with a matching retailer name on every row.
* For a legacy Awin CSV, use `format` of `awin`, the authorised `merchantId` as a string, `commercialUseApproved` as true and the full **secret** download link from [Create-a-Feed](https://help.awin.com/developers/docs/downloading-feeds-using-create-a-feed) as `url`. Use one UK merchant per link on productdata.awin.com. Keep it out of Git, client code, reports and logs. These URLs contain a data feed key.
* Request UTF-8 CSV with commas, double quotes, no compression and UTC timestamps. Required columns are `merchant_id,merchant_product_id,merchant_deep_link,product_name,merchant_category,search_price,rrp_price,currency,condition,in_stock,last_updated`. Add model_number, product_type, stock_quantity, stock_status, pre_order, is_for_sale, valid_from and valid_to when available. Use a watch-specific feed under 4 MB and up to 10,000 rows. The original retailer URLs, explicit RRP, new condition and in-stock flags must be present. A missing price field cannot be replaced by an old sale price.
* Verified programme identifiers include [Beaverbrooks](https://ui.awin.com/merchant-profile/5856), [Chisholm Hunter](https://ui.awin.com/merchant-profile/16071), [Goldsmiths](https://ui.awin.com/merchant-profile/2174), [Mappin & Webb](https://ui.awin.com/merchant-profile/11017) and [The Jewel Hut](https://ui.awin.com/merchant-profile/4277). Programme availability and approved usage must be confirmed for MVW.

Deploy the preview, select the retailer in **New watch offers**, and check the count, evidence and timestamps with **Scan retailer**. A live feed takes precedence over a public scanner for that retailer. Remove the connection and redeploy to revert. Failed checks mark missing offers stale. Feed downloads reject redirects and never fetch product URLs supplied in the records.

## Existing snapshot imports

Use this import for a supplier's authorised comparison data. It reads a server-side snapshot, so a scan does not visit retailer sites, download images, sign in, place orders or publish products. Each accepted offer remains a private research candidate. An active offer does not establish permission to resell, copy photographs or represent MVW as a brand dealer.

## Configuration

Set `MVW_RETAIL_FEED_JSON` in the intended deployment environment only when the data owner has authorised the intended commercial use. Supply a complete, fresh JSON snapshot. The provider remains unconfigured if the variable is absent. Avoid client-facing environment prefixes. Never include account tokens, credentials, personal information or tracking links in the snapshot.

Use `BEAVERBROOKS_FEED_JSON` for an independently managed Beaverbrooks source. It uses the same structure but can omit the retailer field. It accepts only Beaverbrooks product links. Do not list the same article in both feeds. Beaverbrooks [terms](https://www.beaverbrooks.co.uk/info/terms-and-conditions) direct commercial buyers to customer service. Their [affiliate programme](https://www.beaverbrooks.co.uk/info/affiliates) advertises a data feed. An affiliate account by itself does not confirm that purchases for resale are approved.

## Snapshot contract

The following TypeScript notation describes the JSON fields. Supply actual verified amounts as whole numbers of pence. Do not send the type declarations.

```ts
type Snapshot = {
  commercialUseApproved: true
  checkedAt: string
  merchantDomains?: Record<string, string>
  offers: Array<{
    retailer: string
    category: "watch"
    condition: "new"
    inStock: boolean
    currency: "GBP"
    title: string
    reference?: string
    url: string
    pricePence: number
    rrpEvidence: string
    rrpPence?: number
    checkedAt?: string
  }>
}
```

- `commercialUseApproved` records the operator's confirmation. Obtain permission before setting it.
- `checkedAt` must reflect the supplier check, in UTC with seconds and a trailing `Z`. Three fractional digits are optional. Timestamps in the future or at least 24 hours old fail validation. When checks happened at different times, use the latest observation for the snapshot and specify each earlier observation on its row. The importer never refreshes the timestamp by rereading an old file.
- `retailer` must match the name in [the retailer directory](../server/retailers/directory.ts), including punctuation. For a separately authorised merchant outside that directory, set `merchantDomains` to a mapping of its exact name to a bare host, without a protocol or path. The mapping cannot override a listed retailer. Use confirmed UK or commercial merchant domains.
- `url` must be the canonical HTTPS product detail link at the corresponding retailer domain. Omit tracking, fragments, query parameters, credentials, nonstandard ports and checkout links. The optional `www.` prefix identifies the same merchant. Beaverbrooks requires `https://www.beaverbrooks.co.uk/<numeric article>/<product slug>/p`.
- Provide only new, orderable watches. Confirm the exact model and variant and use the actual selling price in `pricePence`. Rows explicitly marked `inStock: false` are counted and skipped. Exclude pre-owned, returned, open-box and ex-display items, accessories, bundles and pending releases upstream.
- `rrpEvidence` must contain the exact label and amount, such as `RRP £…` or `Recommended retail price £…`. The importer accepts an optional colon, correct thousands grouping and either whole pounds or two decimal places. It derives the amount in pence. Any provided `rrpPence` must agree. A crossed-out previous price, a “Was” price, a discount percentage or an estimated value is insufficient.
- The adapter accepts 1–1,000 rows and up to 500,000 JSON characters. Your hosting environment may impose a smaller limit. Include one entry per product link. One ambiguous, stale or malformed entry invalidates that snapshot. An incomplete scan returns no offers. Correct the source before trying again.
- The shared MVW pricing rule requires at least 15% off RRP using unrounded pence. A qualifying retail discount alone does not establish a profitable selling price. Check margin, delivery, actual stock, warranty status and permissions separately.

## Verification

After updating the server configuration, scan the source from the private retail queue. Compare checked and accepted counts with the snapshot. Review any source warning before relying on a previous entry. Keep the last verified supplier export separately for auditing and refresh the feed before its oldest check reaches 24 hours.
