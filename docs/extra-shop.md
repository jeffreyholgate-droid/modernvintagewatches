# Additional UK watch catalogue checks

These checks run only through the existing bounded retailer reader. A blocked request is never retried via an alternate identity, credential, host or proxy. All results are partial. Each scan starts with the first UK collection page and counts distinct product links there. The number of detail requests is reported separately.

| Retailer | What the adapter can establish |
| --- | --- |
| [Francis & Gaye](https://www.francisandgaye.co.uk/collections/sale-watches) | A confirmed offer requires matching variant, positive stock, inventory policy, price, explicit RRP, selected product and official UK stockist and warranty evidence. |
| [WatchNation](https://www.watchnation.com/collections/sale) | A confirmed offer requires a matching UK watch and variant, a named RRP field in its specification data, stock, new supply and warranty signals, SKU and matching MPN or GTIN. |
| [Berry’s](https://www.berrysjewellers.co.uk/collections/sale-watches-up-to-30) | The site displays regular and sale prices. Results with matching detail stock, brand new condition, code and prices go only to the private review list for independent RRP verification. |
| [David M Robinson](https://dmr.co.uk/collections/all-watches) and [Boodles](https://www.boodles.com/collections/patek-philippe-new-watch-models) | Collection monitors. They count links and flag possible markdown labels for the operator. Neither establishes a confirmed discount. Enquiry prices are excluded. |
| [Robert Gatward](https://www.robertgatwardjewellers.co.uk/collections/sale-watches) and [Hugh Rice](https://www.hughrice.co.uk/sale.html) | Both denied the initial direct check. A future permitted page can only yield a private candidate when the selected product identifies new condition, GBP price and stock and agrees with the sale panel. The fallback has fixture coverage only. Approved feeds or manual evidence are still needed while access is restricted. |

The first three check up to twelve details in descending order of apparent reduction. The two restricted sources are capped at ten details if their catalogue becomes available. A nominal reduction against the regular price can select a product for review. It cannot meet the acquisition rule without explicit RRP. A verified offer is still subject to the existing 15% and 40% thresholds, margin, freshness and separate publication review. No consumer image, description or prices are published by the adapter.

Fixture coverage lives in `tests/extra-shop.test.ts`. Use the existing test runner. Repeat a permitted live check before relying on any retailer's current coverage.
