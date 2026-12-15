import type Stripe from 'stripe';
import type { Order } from './orders.js';
import { linkedPaymentStatus } from './checkout-order.js';
import { inspectSandboxRefund, type OperationState } from './order-operations.js';

type CustomerSession = Parameters<typeof linkedPaymentStatus>[0] & Pick<Stripe.Checkout.Session, 'payment_intent'>;

export async function customerPayment(
  session: CustomerSession,
  order: Order,
  getProgress: () => Promise<OperationState | null>,
  listRefunds: Parameters<typeof inspectSandboxRefund>[1]['listRefunds'],
) {
  const payment = linkedPaymentStatus(session, order);
  if (!payment.paid || order.status === 'pending_payment') return { ...payment, orderProgress: null };

  // Checkout remains paid after a refund. Verify the expanded charge and every
  // refund before showing fulfilment or a refund total. Keep evidence private.
  const review = { ...payment, orderProgress: 'payment_review' };
  if (order.status !== 'paid_awaiting_source') return review;
  try {
    const [{ summary }, progress] = await Promise.all([
      inspectSandboxRefund(order, { retrieveSession: async () => session, listRefunds }),
      getProgress(),
    ]);
    if (summary.complete) return { ...payment, orderProgress: 'refunded', refundedPence: summary.succeededPence };
    if (progress === 'refunded' || summary.needsAttention) return review;
    if (summary.pending) return { ...payment, orderProgress: 'refund_pending' };
    if (summary.succeededPence > 0) return { ...payment, orderProgress: 'partial_refund', refundedPence: summary.succeededPence };
    return { ...payment, orderProgress: progress };
  } catch {
    // A dispute, inconsistent evidence or provider outage must never appear as
    // a completed refund or an active shipment. The original payment is valid.
    return review;
  }
}
