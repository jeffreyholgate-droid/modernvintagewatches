# MVW customer information and launch checks

Last reviewed on 15 December 2026. This is the internal implementation record for the private preview. Live sales remain closed.

## What the preview does

| Route | Purpose |
| --- | --- |
| `/#/ordering` | Explains when watches would be sourced, how original and stock photos differ and what can change before dispatch. |
| `/#/ordering?topic=returns` | Describes cancellation, refunds and faulty goods. Includes a downloadable and printable sample cancellation notice. No real returns are accepted in the test storefront. |
| `/#/ordering?topic=privacy` | Describes saved bag and checkout state, payment processing and third party requests in this build. |
| `/#/ordering?topic=help` | Offers checkout recovery and contact guidance. |
| `/#/bag`, `/#/checkout/cancel`, `/#/checkout/success` | Distinguish test checkout from an actual order. A successful test shows only the last eight characters of the session reference. |

## Owner decisions for launch

- MVW operates as a sole trader. Confirm monitoring and two-way delivery for each public mailbox and verify the recipient in the built site. The legal name, operating address and return address are still outstanding.
- For pre-owned watches, check availability before checkout and again before sourcing after the order. The owner personally inspects each watch before dispatch. Record the reference, condition and included items. The private preview makes no real purchases.
- The estimated 7–10 days run from order to delivery, including sourcing and inspection. This guide interprets days as calendar days. Confirm the estimate against actual supplier and dispatch performance. For eligible watches and destinations, use [Royal Mail Special Delivery](https://www.royalmail.com/sending/uk/special-delivery-guaranteed-1pm) for the final journey only. Check acceptance times, collection arrangements and postcodes. No insurance arrangement has been confirmed.
- MVW pays for tracked returns, including changes of mind. Confirm the safe return method and costs before launch. MVW offers no additional voluntary warranty. Statutory rights remain in place.

## Public seller profile

Only enter verified information approved for public display. **Every Vite value below is public in a built site**, even when the page hides an incomplete profile. Never enter passwords, private logins, payment credentials, identity documents or an address that has not been cleared for publication.

| Build variable | What to provide |
| --- | --- |
| `VITE_MVW_SUPPORT_EMAIL` | Primary monitored mailbox for enquiries and complaints, also used for any roles left blank. No URL or email headers. |
| `VITE_MVW_PRIVACY_EMAIL` | Optional separate privacy mailbox. Leave empty to use the support mailbox. |
| `VITE_MVW_ORDERS_EMAIL` | Optional order questions mailbox on Help in the trading build only. |
| `VITE_MVW_RETURNS_EMAIL` | Optional mailbox for returns and cancellation notices in the trading build only. A complete seller profile is required. The postal address on notices remains the business address. |
| `VITE_MVW_EMAIL_PROVIDERS` | Optional comma-separated public names of the confirmed email forwarder and mailbox provider. Use plain names only, up to six names of 80 characters each and 240 characters overall. |
| `VITE_MVW_SELLER_TYPE` | `sole-trader` or `limited-company`. Other structures need a separate review before configuration. |
| `VITE_MVW_SELLER_NAME` | Full legal name of the person or company trading as Modern Vintage Watches. |
| `VITE_MVW_BUSINESS_ADDRESS` | Single-line public operating address with UK postcode. |
| `VITE_MVW_RETURNS_ADDRESS` | Single-line confirmed returns address with UK postcode. Enter it explicitly even when it matches the operating address. |
| `VITE_MVW_COMPANY_NUMBER` | Limited company only. Eight digits or two uppercase letters and six digits. Include any leading zeros. |
| `VITE_MVW_REGISTERED_IN` | Limited company only. Use `England and Wales`, `Wales`, `Scotland` or `Northern Ireland`. |
| `VITE_MVW_REGISTERED_OFFICE` | Limited company only. Single-line public registered office with UK postcode. |

Use Node 24 to run `node scripts/check-business-profile.mjs` with the same public environment variables as the intended build. For a local rehearsal with a dedicated, ignored file containing only the public settings above, use `node --env-file=.env.profile.local scripts/check-business-profile.mjs`. This script reads its process environment. It does not load Vite files automatically or change the deployment. Exit code 1 identifies missing or malformed variable names without logging their values. Exit code 0 means the fields passed format checks. Confirm the actual seller, locations, mailbox delivery and access before launch.

All settings are optional during preview. With no valid support mailbox, testers are directed to the person who shared the preview. A valid support mailbox can stand alone while the remaining details are gathered. Once the profile is complete, the footer and Help page show seller details and the Returns page shows the confirmed returns location. Rebuild after changes. Check Help, Privacy and Returns from a mobile browser and verify each email recipient. These links open an email application and send nothing automatically. A complete profile keeps the preview closed for real orders.

Email settings only change visible contacts and privacy wording. Set up the addresses separately, test delivery from an independent account and verify the reply sender before enabling an address. Never put the forwarding destination in the provider list. When support uses a custom domain, specify the actual mail providers, including any forwarding service. The enquiry notice retains its Google disclosure for direct Gmail support when the provider list is empty. Check the full privacy notice against the actual processing arrangements.

## Cancellation form rehearsal

Use **Download sample (.txt)** or **Print sample** on Returns. The preview always marks both copies for testing. An incomplete profile produces a sample with no recipient. A complete profile supplies the legal seller, business address for notices and the returns email or its support fallback. The parcel return address may be different. Check that the business address accepts notices and the mailbox is monitored. There are no personal data fields on the website, no submission endpoint and no automatic email.

The watch-only wording follows the fields in [Schedule 3, Part B on page 26](https://www.legislation.gov.uk/uksi/2013/3134/pdfs/uksi_20133134_en.pdf#page=26). A buyer can also make a clear cancellation statement in their own words under [Regulation 32](https://www.legislation.gov.uk/uksi/2013/3134/regulation/32). Review the [GOV.UK distance selling guidance](https://www.gov.uk/online-and-distance-selling-for-businesses/distance-selling) before opening orders.

For an approved commercial build, review the exact form and contact details, including a fax number if used. The prepared `cancellationNotice` function returns no copy when the profile is incomplete. Use the reviewed copy in the storefront and durable order confirmation, then test download, printing and receipt of notices. Switching to a complete profile alone does not remove the preview warning or activate sales.

## Required information and decisions before taking orders

| Area | Confirm and implement |
| --- | --- |
| Seller identity | Configure the sole trader’s verified full legal name, operating and returns addresses. Confirm the privacy and complaints process and check the monitored support mailbox. Publish the applicable details before checkout. [GOV.UK distance selling](https://www.gov.uk/online-and-distance-selling-for-businesses) |
| Contract and availability | Decide when MVW accepts an order, how any authorisation or payment works, how to correct an error, how to cancel and how to respond to seller withdrawal or a failed inspection. Preserve the exact listing, price, disclosed flaws, included items and terms accepted at purchase. Ensure the promised refund process also works if only some items have been sourced. [GOV.UK online selling](https://www.gov.uk/online-and-distance-selling-for-businesses/online-selling) |
| Delivery | Check service area, transit cover for watches at their full value in both directions and handover procedure. Validate delivery and tracked return costs against real quotations. Test a lost, delayed or damaged parcel. A country selector alone does not establish service eligibility. |
| Withdrawal | Test MVW-funded tracked returns, proof of posting, refund timing and separate handling of the notice and parcel. Complete the cancellation rehearsal above and accept other clear notices too. [GOV.UK refunds](https://www.gov.uk/accepting-returns-and-giving-refunds) · [Consumer Contracts Regulations 30–35](https://www.legislation.gov.uk/uksi/2013/3134/part/3) |
| Faults | Keep separate inspection and remedy records for faults, misleading descriptions and returns after attempted repair. Rehearse the refund timetable for a valid rejection. [Consumer Rights Act section 20](https://www.legislation.gov.uk/ukpga/2015/15/section/20) · [Short-term rejection](https://www.legislation.gov.uk/ukpga/2015/15/section/22?view=plain) · [Price reduction and final rejection](https://www.legislation.gov.uk/ukpga/2015/15/section/24) |
| Confirmation | Give the buyer an accessible, reproducible copy of the terms, order details, cancellation form and contact instructions. Test durable delivery, including duplicate events and failed delivery. A temporary status page or card receipt alone cannot carry all those details. [GOV.UK online selling](https://www.gov.uk/online-and-distance-selling-for-businesses/online-selling) |
| Personal information | Confirm the controller, lawful basis for each use, recipients, transfer safeguards, retention, rights and request handling. Review hosting, database, payments, delivery, external fonts and image providers against the actual build and account settings. Replace the preview explanation with a complete notice. [ICO privacy guidance](https://ico.org.uk/for-organisations/uk-gdpr-guidance-and-resources/individual-rights/the-right-to-be-informed/what-privacy-information-should-we-provide/) |
| Browser storage | A saved bag uses local storage for watch identifiers and titles. Session storage associates checkout attempts with the original basket. Check the deployed site for additional technologies before launch, including embedded third parties. Assess any analytics or marketing additions separately. [ICO storage guidance](https://ico.org.uk/for-organisations/direct-marketing-and-privacy-and-electronic-communications/guidance-on-the-use-of-storage-and-access-technologies/what-are-the-exceptions/) |

## Release rehearsal

1. Test the private preview at mobile and desktop sizes. Follow all four information links, including browser Back and keyboard-only navigation. Check that unrelated URL parameters cannot change the contact mailbox.
2. Review an original pre-owned image and a new stock photograph. Check whether the public description accurately reflects what is known about that specific watch.
3. Open a test bag. Confirm there is no editable quantity for a unique item, and that the total and applicable delivery region remain clear when prices change. Pay only using [Stripe test data](https://docs.stripe.com/testing) in an authorised sandbox rehearsal.
4. Reopen the original test checkout in the same tab. Check pending, expired, unavailable, successful and refund states. No test should trigger a real acquisition, dispatch or customer email.
5. Before any separately authorised live change, revisit all preview labels, sandbox guards and the public terms together. Verify actual support and fulfilment arrangements, especially for withdrawal after source purchase or a failed inspection. Keep the private preview isolated.
