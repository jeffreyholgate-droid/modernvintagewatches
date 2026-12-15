# MVW customer information and launch checks

Last reviewed on 15 December 2026. This is the internal implementation record for the private preview. Live sales remain closed.

## What the preview does

| Route | Purpose |
| --- | --- |
| `/#/ordering` | Explains when watches would be sourced, how original and stock photos differ and what can change before dispatch. |
| `/#/ordering?topic=returns` | Describes general UK cancellation, refund and faulty goods rights. No real returns are accepted in the test storefront. |
| `/#/ordering?topic=privacy` | Describes saved bag and checkout state, payment processing and third party requests in this build. |
| `/#/ordering?topic=help` | Offers checkout recovery and contact guidance. |
| `/#/bag`, `/#/checkout/cancel`, `/#/checkout/success` | Distinguish test checkout from an actual order. A successful test shows only the last eight characters of the session reference. |

The contact route can display one verified customer-facing mailbox from the build variable `VITE_MVW_SUPPORT_EMAIL`. It is optional in preview. Until set, testers are directed back to the person who provided the preview. Never place a credential in a Vite variable. This setting is embedded into the frontend bundle. Rebuild and verify the recipient after any change. This link opens the user’s email application and does not send anything automatically.

## Required information and decisions before taking orders

| Area | Confirm and implement |
| --- | --- |
| Seller identity | Confirm the legal seller, trading name, operating address, monitored support and privacy channels, complaints process, returns address and any registration disclosures. Publish the applicable details before checkout. [GOV.UK distance selling](https://www.gov.uk/online-and-distance-selling-for-businesses) |
| Contract and availability | Decide when MVW accepts an order, how any authorisation or payment works, how to correct an error, how to cancel and how to respond to seller withdrawal or a failed inspection. Preserve the exact listing, price, disclosed flaws, included items and terms accepted at purchase. Ensure the promised refund process also works if only some items have been sourced. [GOV.UK online selling](https://www.gov.uk/online-and-distance-selling-for-businesses/online-selling) |
| Delivery | Confirm service area, delivery timeframe including sourcing and inspection, transit cover for the full watch value and handover procedure. Validate the UK delivery allowance on real quotations. Test a lost, delayed or damaged parcel. A country selector alone does not establish service eligibility. |
| Withdrawal and faults | Establish who pays return postage when customers change their mind, the safe return method, inspection records, the refund timetable and the separate faulty goods remedy process. Include the prescribed cancellation form populated with verified trader details. Accept other clear notices of cancellation too. [Trading Standards guidance and model form](https://www.businesscompanion.info/en/quick-guides/distance-sales/consumer-contracts-distance-sales) · [Goods remedies](https://www.businesscompanion.info/en/quick-guides/goods/the-sale-and-supply-of-goods) · [GOV.UK refunds](https://www.gov.uk/accepting-returns-and-giving-refunds) |
| Confirmation | Give the buyer an accessible, reproducible copy of the terms, order details, cancellation form and contact instructions. Test durable delivery, including duplicate events and failed delivery. A temporary status page or card receipt alone cannot carry all those details. [GOV.UK online selling](https://www.gov.uk/online-and-distance-selling-for-businesses/online-selling) |
| Personal information | Confirm the controller, lawful basis for each use, recipients, transfer safeguards, retention, rights and request handling. Review hosting, database, payments, delivery, external fonts and image providers against the actual build and account settings. Replace the preview explanation with a complete notice. [ICO privacy guidance](https://ico.org.uk/for-organisations/uk-gdpr-guidance-and-resources/individual-rights/the-right-to-be-informed/what-privacy-information-should-we-provide/) |
| Browser storage | A saved bag uses local storage for watch identifiers and titles. Session storage associates checkout attempts with the original basket. Check the deployed site for additional technologies before launch, including embedded third parties. Assess any analytics or marketing additions separately. [ICO storage guidance](https://ico.org.uk/for-organisations/direct-marketing-and-privacy-and-electronic-communications/guidance-on-the-use-of-storage-and-access-technologies/what-are-the-exceptions/) |

## Release rehearsal

1. Test the private preview at mobile and desktop sizes. Follow all four information links, including browser Back and keyboard-only navigation. Check that unrelated URL parameters cannot change the contact mailbox.
2. Review an original pre-owned image and a new stock photograph. Check whether the public description accurately reflects what is known about that specific watch.
3. Open a test bag. Confirm there is no editable quantity for a unique item, and that the total and applicable delivery region remain clear when prices change. Pay only using [Stripe test data](https://docs.stripe.com/testing) in an authorised sandbox rehearsal.
4. Reopen the original test checkout in the same tab. Check pending, expired, unavailable, successful and refund states. No test should trigger a real acquisition, dispatch or customer email.
5. Before any separately authorised live change, revisit all preview labels, sandbox guards and the public terms together. Verify actual support and fulfilment arrangements, especially for withdrawal after source purchase or a failed inspection. Keep the private preview isolated.
