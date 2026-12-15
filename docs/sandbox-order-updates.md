# Sandbox order communications

## Review a draft

1. Open **Admin → Orders** and choose **Refresh**. The view shows up to 50 recent orders. Match the full order ID, test amount and state to the record you intend to review.
2. Expand **Customer update · Sandbox draft**. Read the status and the separate operator check. This screen reflects the last saved order snapshot. It does not query the seller or Stripe again.
3. If you need a local copy for a test rehearsal, select **Download sandbox draft (.txt)**. Open the file and check its subject and amounts against the order. Keep the file private. Never send a sandbox draft to a customer.
4. Refresh after any status change. Reopen the draft and check the new subject before saving another file. Older downloads stay on your device and do not update.

The draft is generated entirely in the browser. It sends no email and never reserves an item, captures a payment, records fulfilment, creates a refund or calls a provider. It uses the first 12 hexadecimal characters of the order ID as a short display reference. Use the full internal ID for reconciliation. The display reference is neither an access credential nor proof of identity.

The file includes UK-local checkout creation time, any saved operation time, the current stage, one selling price per watch and the original GBP total. Only the confirmed refund stage includes a refunded amount. The file intentionally omits seller titles, item IDs, costs, margins, sources, payment identifiers, customer details and operator notes. Missing or inconsistent amounts, unsupported stages and sessions without a linked Stripe test identifier disable export.

## When to stop

| Situation | Operator response |
| --- | --- |
| Unconfirmed, expired or disputed payment | Pause sourcing and dispatch. Reconcile the original checkout, payment, event history and any active dispute. Keep receipts and document the outcome privately. [Stripe dispute handling](https://docs.stripe.com/disputes/how-disputes-work) |
| Seller withdraws or changes the item before purchase | Recheck the precise watch and availability. If nothing has been bought, follow the full test refund workflow from the launch handoff. Never substitute another watch. |
| Partial acquisition or missing accessories | Keep an item-by-item record of what was bought, what is missing and where each watch is. Do not mark a whole order purchased, inspected or dispatched based on one line. Escalate for manual resolution. |
| Failed inspection or authenticity concern | Isolate the watch. Keep the source evidence and inspection notes. Stop dispatch, resolve the source purchase separately and assess customer remedies. |
| Cancellation after purchase, return or reported fault | Record notice time, line items, reason if supplied and requested remedy. Keep cancellation and fault cases separate. Verify the return channel and safe carriage before giving instructions. Log receipt and reconcile the payment. Current whole-order stages cannot represent these cases. [UK returns guidance](https://www.gov.uk/accepting-returns-and-giving-refunds) |
| Pending, partial, failed or cancelled refund | Reconcile the original payment and each Stripe refund. Avoid issuing a duplicate while confirmation is outstanding. The request state is an internal hold. Only a verified full refund can close this workflow. [Stripe refunds](https://docs.stripe.com/refunds) |
| Dispatch delay or loss | Check carrier acceptance, tracking, insurance and delivery evidence. Do not infer receipt from the dispatch state. Keep the customer remedy and carrier claim separate. |

## Before any real correspondence

This rehearsal cannot serve as the legal order confirmation or a sales receipt. See [customer information and launch checks](customer-information.md) for the missing seller details, cancellation form, durable terms and privacy work. A production workflow also needs a verified recipient, exact item and condition snapshot, approved delivery commitments, traceable communications, idempotent delivery and failure monitoring. Review the actual payment and fulfilment state before sending any message. Live payments and sending are separate actions requiring authorisation.
