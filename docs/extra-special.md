# Specialist retailer coverage

The protected retail queue runs these six checks through the shared reader. An access check, a price drop awaiting review and a qualifying offer are different results. Only the last has both a verified RRP and affirmative evidence of new stock.

## Local public-page checks on 15 December 2026

| Directory entry | Observed access | Result |
| --- | --- | --- |
| [ROX](https://www.rox.co.uk/sale/watches) | Two sale pages, 24 cards | 12 private leads after detail checks. The earlier price was labelled “was”. |
| [Baker Brothers](https://www.bakerbrothersdiamonds.com/watches/special-offer-watches) | First sale page, 15 cards | 8 private leads. Regular price needs independent UK RRP evidence. |
| [Bucherer](https://www.bucherer.com/uk/en/rolex/watches) | UK Rolex range index, 18 collection links | The index disclaims availability. It is checked for changes and never treated as inventory. |
| [T.H. Baker](https://www.thbaker.co.uk/last-chance-to-buy-watches/) | UK catalogue denied access | A future permitted response can be checked for compatible Magento sale cards and product evidence. No live parser match verified. |
| [The Jewel Hut](https://www.thejewelhut.co.uk/watches-sale/) | Robots request denied access | No catalogue request was made. A permitted feed or verified manual import is needed while this continues. |
| [Laings](https://www.laingsuk.com/sale/watches) | UK catalogue denied access | No live parser match verified. Ex-display watches remain excluded. |

These figures summarise the development check, using the same reader and reusing pages during parser tests. The hosted environment can have different access and freshness. Zero automatic offers met all the criteria in this sample. Never rely on the candidate list for stock or a customer price.

## How the checks work

- The scanner only uses directory origins and recognised product paths. ROX page two is only fetched when linked. Other retailers use their first page. At most 16 product pages are checked per source, ranked by unrounded apparent discount. At most 12 leads are returned. All six checks report partial coverage.
- Sale and product pages must match in product ID, title, price, previous price, GBP and product URL. Inconsistent cards, suspicious stock, ex-display items and conflicting reference tokens are withheld. The minimum apparent drop for research is 15%. The separate offer gate requires both pages to explicitly label RRP, confirmation of a new watch, and a 15% or greater reduction against that RRP. The normal offer policy and margin tests still apply.
- ROX requires a single product with matching GBP stock and condition data, visible availability and a watch reference. For Baker Brothers the customer-facing stock message, UK delivery, watch collection, supplier code and structured amount must agree. Without an explicit new condition and RRP, a research lead is the furthest this can progress.
- Denied access propagates to the shared scanner and ends that attempt. Do not bypass restrictions. Obtain an approved feed or use an independently verified import. If the Bucherer UK site changes its stock policy, review its public sale sources independently before adding any listing.

## Operator review

Confirm the exact variant and manufacturer price with current UK evidence before entering an offer. Verify condition, stock, delivery, return rights and warranty. For example, a ROX TAG Heuer page showed WBP5183.BF0010 in the title and WBP5182.BF0010 in its specification. The scanner drops this kind of mismatch. A plausible product URL never overrides conflicting specifications.

Automated fixtures in [extra-special.test.ts](../tests/extra-special.test.ts) cover RRP labels, numeric boundaries, discount order, page limits, mismatched details, duplicate listings, access restrictions and the enquiry-only catalogue.
