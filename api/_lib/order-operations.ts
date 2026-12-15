import { createHmac } from 'node:crypto';
import { OrderError, rpc, type Order, type OrderLine } from './orders.js';
import { CHECKOUT_MARKER } from './checkout.js';
import type Stripe from 'stripe';

const states = ['awaiting_source', 'purchase_in_progress', 'sourced', 'inspected',
  'dispatched', 'refund_requested', 'refunded'] as const;
export const refundReasons = ['source_unavailable', 'cost_changed', 'customer_cancelled', 'other'] as const;
export type RefundReason = typeof refundReasons[number];
export type OperationState = typeof states[number];
export type Operation = {
  state: OperationState;
  revision: number;
  refundReason: RefundReason | null;
  updatedAt: string;
};
export type SourceCheck =
  | { status: 'unavailable' | 'unknown'; checkedAt: string }
  | { status: 'available'; checkedAt: string; match?: 'matched' | 'listing_changed' | 'cost_changed' | 'unverified'; costPence: number; savedCostPence: number | null };

function operation(row: any): Operation {
  if (!states.includes(row?.state) || !Number.isSafeInteger(row.revision) || row.revision < 1 ||
      typeof row.created_at !== 'string' || !Number.isFinite(Date.parse(row.created_at)) ||
      (row.state === 'refund_requested' ? !refundReasons.includes(row.refund_reason) : row.refund_reason !== null)) {
    throw new OrderError('ORDER_STORAGE_UNAVAILABLE');
  }
  return { state: row.state, revision: row.revision, refundReason: row.refund_reason, updatedAt: row.created_at };
}

export async function getOperations(ids: string[]): Promise<Map<string, Operation>> {
  if (!ids.length) return new Map();
  const rows = await rpc('mvw_order_operations', { p_order_ids: ids });
  if (!Array.isArray(rows)) throw new OrderError('ORDER_STORAGE_UNAVAILABLE');
  return new Map(rows.map(row => [row.order_id, operation(row)]));
}

export async function recordOperation(id: string, revision: number, state: OperationState, reason: RefundReason | null) {
  return operation(await rpc('mvw_record_order_operation', {
    p_order_id: id, p_revision: revision, p_state: state, p_refund_reason: reason,
  }));
}

export async function checkSource(line: OrderLine, getOffer: (id: string) =>
  Promise<{ priceGbp: number; shippingGbp: number } | null>): Promise<SourceCheck> {
  try {
    const offer = await getOffer(line.ebayItemId);
    const checkedAt = new Date().toISOString();
    if (!offer) return { status: 'unavailable', checkedAt };
    const costPence = Math.round(offer.priceGbp * 100) + Math.round(offer.shippingGbp * 100);
    if (!Number.isSafeInteger(costPence) || costPence <= 0) throw new Error();
    const savedCostPence = line.pricing ? line.pricing.sourceItemPence + line.pricing.sourceShippingPence : null;
    return { status: 'available', checkedAt, costPence, savedCostPence };
  } catch {
    return { status: 'unknown', checkedAt: new Date().toISOString() };
  }
}

type SandboxStripe = {
  retrieveSession: (id: string) => Promise<Pick<Stripe.Checkout.Session, 'id' | 'livemode' | 'mode' | 'status' |
    'payment_status' | 'currency' | 'amount_total' | 'payment_intent' | 'metadata'>>;
  listRefunds: (intentId: string) => Promise<Stripe.ApiList<Stripe.Refund>>;
};

export async function inspectSandboxRefund(order: Order, stripe: SandboxStripe) {
  if (order.status !== 'paid_awaiting_source' || !order.stripeSessionId?.startsWith('cs_test_')) {
    throw new OrderError('OPERATION_NOT_ALLOWED');
  }
  const session = await stripe.retrieveSession(order.stripeSessionId);
  const intent = session.payment_intent;
  if (session.id !== order.stripeSessionId || session.livemode !== false || session.mode !== 'payment' ||
      session.status !== 'complete' || session.payment_status !== 'paid' || session.currency !== 'gbp' ||
      session.amount_total !== order.totalPence || session.metadata?.order_id !== order.id ||
      session.metadata.checkout_origin !== CHECKOUT_MARKER ||
      !intent || typeof intent === 'string' || typeof intent.id !== 'string' || !/^pi_[A-Za-z0-9]+$/.test(intent.id) ||
      intent.livemode !== false || intent.status !== 'succeeded' || intent.currency !== order.currency ||
      intent.amount !== order.totalPence || intent.amount_received !== order.totalPence) {
    throw new OrderError('REFUND_EVIDENCE_INVALID');
  }

  // Checkout can still say "paid" after a refund or a dispute. Inspect the linked charge.
  const charge = intent.latest_charge;
  if (!charge || typeof charge === 'string' || typeof charge.id !== 'string' || !/^ch_[A-Za-z0-9]+$/.test(charge.id) ||
      charge.payment_intent !== intent.id || charge.status !== 'succeeded' || charge.livemode !== false ||
      charge.currency !== order.currency || charge.paid !== true || charge.captured !== true ||
      charge.amount !== order.totalPence || charge.amount_captured !== order.totalPence ||
      !Number.isSafeInteger(charge.amount_refunded) || charge.amount_refunded < 0 ||
      charge.amount_refunded > order.totalPence || typeof charge.disputed !== 'boolean' ||
      typeof charge.refunded !== 'boolean' || (charge.refunded && charge.amount_refunded !== order.totalPence)) {
    throw new OrderError('REFUND_EVIDENCE_INVALID');
  }
  if (charge.disputed) throw new OrderError('PAYMENT_DISPUTED');
  const refunds = await stripe.listRefunds(intent.id);
  // A truncated list cannot establish the full amount refunded.
  if (refunds.has_more !== false || !Array.isArray(refunds.data)) throw new OrderError('REFUND_EVIDENCE_INVALID');
  const seen = new Set<string>();
  let succeededPence = 0;
  let pendingPence = 0;
  const exceptions: string[] = [];
  for (const refund of refunds.data) {
    if (refund?.object !== 'refund' || typeof refund.id !== 'string' ||
        refund.payment_intent !== intent.id || refund.charge !== charge.id ||
        refund.currency !== 'gbp' || !/^re_[A-Za-z0-9]+$/.test(refund.id) ||
        seen.has(refund.id) || !Number.isSafeInteger(refund.amount) || refund.amount <= 0 ||
        refund.amount > order.totalPence) throw new OrderError('REFUND_EVIDENCE_INVALID');
    seen.add(refund.id);
    if (refund.status === 'succeeded') succeededPence += refund.amount;
    else if (refund.status === 'pending' || refund.status === 'requires_action') pendingPence += refund.amount;
    else if (refund.status === 'failed' || refund.status === 'canceled') {
      exceptions.push([refund.id, refund.status, refund.amount].join('/'));
    } else throw new OrderError('REFUND_EVIDENCE_INVALID');
  }
  // The charge and refund reads can straddle a change. Pending refunds may
  // account for a gap, but cannot explain more than their combined value.
  const pending = pendingPence > 0;
  const requestedPence = succeededPence + pendingPence;
  if (requestedPence > order.totalPence || charge.amount_refunded < succeededPence ||
      charge.amount_refunded > requestedPence || (succeededPence === order.totalPence && !charge.refunded)) {
    throw new OrderError('REFUND_EVIDENCE_INVALID');
  }
  const summary = { succeededPence, pending, needsAttention: exceptions.length > 0,
    complete: succeededPence === order.totalPence && !pending };
  // Only summary and a short-lived receipt may leave the server. Bind the receipt
  // to the exact set of unsuccessful attempts so a later attempt forces a new review.
  const evidence = JSON.stringify([order.id, order.totalPence, intent.id, charge.id, exceptions.sort()]);
  return { summary, evidence };
}

type Inspection = Awaited<ReturnType<typeof inspectSandboxRefund>>;
const validityMs = 10 * 60_000;

function receiptFor(inspection: Inspection, revision: number, at: number) {
  const secret = process.env.ADMIN_JWT_SECRET;
  if (!secret) throw new OrderError('ORDER_STORAGE_UNAVAILABLE');
  const digest = createHmac('sha256', secret)
    .update(JSON.stringify(['mvw-payment-review-v1', revision, at, inspection.evidence])).digest('hex');
  return at + '.' + digest;
}

export function paymentReview(inspection: Inspection, revision: number, now = Date.now()) {
  const { pending, succeededPence } = inspection.summary;
  if (pending || succeededPence > 0) return null;
  return { receipt: receiptFor(inspection, revision, now), expiresAt: now + validityMs };
}

export function verifyFulfilmentPayment(inspection: Inspection, revision: number,
  action: 'purchase_in_progress' | 'dispatched', receipt: unknown, acknowledged: unknown, now = Date.now()) {
  const { pending, succeededPence, needsAttention } = inspection.summary;
  if (pending || succeededPence > 0) throw new OrderError('PAYMENT_ALREADY_REFUNDING');
  if (action === 'purchase_in_progress' && !needsAttention) return;
  const at = typeof receipt === 'string' ? Number(receipt.split('.')[0]) : NaN;
  if (!Number.isSafeInteger(at) || now < at || now - at >= validityMs ||
      receipt !== receiptFor(inspection, revision, at) || (needsAttention && acknowledged !== true)) {
    throw new OrderError('PAYMENT_REVIEW_REQUIRED');
  }
}
