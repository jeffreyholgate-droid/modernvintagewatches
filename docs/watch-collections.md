# Pre-owned and New collections

The home page and `/#/pre-owned` keep the existing pre-owned portfolio and reviewed photo workflow. The `/#/used` shortcut redirects to Pre-owned. Check each seller's stated condition when reviewing a future listing. An eBay source alone is insufficient to establish condition.

`/#/new` is a text-only collection in the protected studio preview. It supports up to 100 selections. Filter by brand or search by model, reference and details such as dial colour. The URL preserves the filters and sort order. Photos from shops have not been copied. The two sections use separate data paths. New records have no cart item IDs, order buttons or checkout support.

## Choosing new watches

1. Open **Admin → New watch offers**. Recheck old sources and select **Meets target**.
2. Check the exact model, reference and UK price on the source. Use **Select for preview** on an eligible watch. Write a short original note using verified facts. Do not include retailer names, costs, external links or promises about stock, packaging or warranty.
3. Confirm the details and choose **Save preview**. Use **View New watches** to inspect the result. **Edit preview**, **Review again** and **Remove** are available from the selection panel. Removing a preview keeps its sourcing record.
4. The estimate includes the current margin and UK delivery allowance. Inbound costs, supply, warranty, photography rights and a retail checkout process still need review before launch.

The current selection is saved separately under `storefront-preview:new-watches:v1` with a revision check. Each selection is tied to an offer and its checked prices, title, reference, merchant and MVW estimate. An unconfirmed offer, an RRP conflict, a changed price or evidence at least 24 hours old hides the entry on the next read. A fresh check with matching details can restore it. Changed facts require renewed approval.

The preview flag requires both a Vercel preview and the existing cream storefront switch. Outside this environment the new collection endpoint returns no entries and writes are rejected. The customer response includes only the selected brand, model, reference, note and indicative MVW price.

## Rechecking selected product pages

Open **Admin → New watch offers**. Choose **Selected product pages** for a manual check or leave the page open for the normal 12-hour cycle. Checks run from the authenticated offers page. There is no background scheduler. Expand **Review selection** to see which watches are hidden.

The preview checks up to 25 selected imports per supported retailer per pass, oldest evidence first. It accepts only recognised UK watch product paths on F.Hinds, Chapelle, WATCHO and the Rubicon Rotary Lumen pages. It uses the existing robots checks, request limits and redirect restrictions. On successful checks only the timestamp changes. A failed check hides the affected offer. Correct changed facts by reimporting the verified offer and reviewing the new pricing. A new unrelated import cannot clear a failed check.

Other imports, including Ernest Jones, still require manual verification. A sale page's previous price alone cannot establish RRP. Check the specific manufacturer reference and UK list price, keep the evidence with the offer and confirm stock and condition. Include any date limitations on historical price evidence. Recheck before a commercial release.

When rolling back to a version with a smaller selection limit, remove excess selections through the current preview admin before switching versions. This keeps the saved release readable by the older preview.

## Model checks for the first preview

- [Seiko Astron SSH151J1](https://www.seikowatches.com/uk-en/products/astron/ssh151j1) and [UK product listing](https://www.watcho.co.uk/watches/seiko-astron-night-black-chronograph-watch-titanium-43-3mm-gps-solar-black/)
- [Citizen Sport Automatic NJ0170-83Z](https://www.watcho.co.uk/Watches/Citizen/Citizen-Sport-Watch-43mm-Automatic-Yellow.html)
- [Citizen Automatic Sports Diver NH8380-66E](https://www.fhinds.co.uk/Citizen-NH838066E-Automatic-Sports-Diver-Watch-With-Interchangeable-Strap-W38158)
