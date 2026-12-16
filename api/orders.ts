import { json, methodNotAllowed, readJson } from './_lib/respond.js';
import { requireAdmin } from './_lib/auth.js';
import { sandboxOrdersAllowed } from './_lib/checkout.js';
import { getOrderById, listRecentOrders, OrderError } from './_lib/orders.js';
import { getOperations, inspectSandboxRefund, paymentReview, verifyFulfilmentPayment, recordOperation, refundReasons } from './_lib/order-operations.js';
import { EbayClient } from '../server/ebay.js';
import { getItemById, getSettings } from './_lib/db.js';
import { Category } from '../types.js';
import { reviewOffer, sourcingCheck } from './_lib/sourcing-review.js';

async function sourceEvidence() {
  const ebay = new EbayClient();
  return { policy: await getSettings(), snapshot: getItemById, live: (id: string) => ebay.getSourceItem(id, Category.WATCH) };
}

const operatorActions = ['purchase_in_progress', 'awaiting_source', 'sourced', 'inspected',
  'dispatched', 'refund_requested'] as const;

export default async function handler(req: any, res: any) {
  if (req.method !== 'GET' && req.method !== 'POST') return methodNotAllowed(res, ['GET', 'POST']);
  if (!await requireAdmin(req, res)) return;
  try {
    if (req.method === 'POST') {
      if (!sandboxOrdersAllowed()) return json(res, 503, { error: 'ORDERS_UNAVAILABLE' });
      return await manageOrder(req, res);
    }
    const orders = await listRecentOrders(50);
    const operations = await getOperations(orders.map(order => order.id));
    // Omit checkout retry keys, raw events and customer information.
    return json(res, 200, { orders: orders.map(order => ({
      id: order.id,
      status: order.status,
      totalPence: order.totalPence,
      currency: order.currency,
      createdAt: order.createdAt,
      stripeSessionId: order.stripeSessionId,
      operation: operations.get(order.id) ?? null,
      lines: order.lines,
    })) });
  } catch (error) {
    if (error instanceof OrderError) {
      if (['OPERATION_CHANGED', 'OPERATION_NOT_ALLOWED', 'REFUND_EVIDENCE_INVALID', 'PAYMENT_ALREADY_REFUNDING',
        'PAYMENT_DISPUTED', 'PAYMENT_REVIEW_REQUIRED'].includes(error.code)) {
        return json(res, 409, { error: error.code });
      }
      if (error.code === 'INVALID_ORDER') return json(res, 400, { error: 'INVALID_ORDER' });
    }
    return json(res, 503, { error: 'ORDERS_UNAVAILABLE' });
  }
}

async function manageOrder(req: any, res: any) {
  let body: any;
  try { body = await readJson(req); }
  catch { return json(res, 400, { error: 'INVALID_JSON' }); }

  const { orderId, action, revision, itemId, reason } = body ?? {};
  if (typeof orderId !== 'string' ||
      (!operatorActions.includes(action) && action !== 'check_source' && action !== 'check_refund') ||
      (action !== 'check_source' && (!Number.isInteger(revision) || revision < 0 || revision >= 2147483647)) ||
      (action === 'refund_requested' && !refundReasons.includes(reason))) {
    return json(res, 400, { error: 'INVALID_OPERATION' });
  }
  const order = await getOrderById(orderId);
  if (!order) return json(res, 404, { error: 'ORDER_NOT_FOUND' });
  if (order.status !== 'paid_awaiting_source') throw new OrderError('OPERATION_NOT_ALLOWED');

  const current = (await getOperations([orderId])).get(orderId);
  if (action === 'check_source') {
    if (current && !['awaiting_source', 'purchase_in_progress'].includes(current.state)) {
      throw new OrderError('OPERATION_NOT_ALLOWED');
    }
    const line = order.lines.find(value => value.itemId === itemId);
    if (!line) return json(res, 404, { error: 'ORDER_LINE_NOT_FOUND' });
    const source = await reviewOffer(line, await sourceEvidence());
    return json(res, 200, { source });
  }

  if (revision !== (current?.revision ?? 0)) throw new OrderError('OPERATION_CHANGED');
  if (action === 'check_refund' || action === 'purchase_in_progress' || action === 'dispatched') {
    const state = current?.state ?? 'awaiting_source';
    if ((action === 'purchase_in_progress' && state !== 'awaiting_source') ||
        (action === 'dispatched' && state !== 'inspected') ||
        (action === 'check_refund' && !['awaiting_source', 'purchase_in_progress', 'inspected', 'refund_requested'].includes(state))) {
      throw new OrderError('OPERATION_NOT_ALLOWED');
    }
    const key = process.env.STRIPE_SECRET_KEY?.trim();
    if (!key || !/^(?:sk|rk)_test_/.test(key)) return json(res, 503, { error: 'STRIPE_SANDBOX_UNAVAILABLE' });
    const Stripe = (await import('stripe')).default;
    const stripe = new Stripe(key, { timeout: 10000, maxNetworkRetries: 0 });
    const inspection = await inspectSandboxRefund(order, {
      retrieveSession: id => stripe.checkout.sessions.retrieve(id, { expand: ['payment_intent.latest_charge'] }),
      listRefunds: id => stripe.refunds.list({ payment_intent: id, limit: 100 }),
    });
    if (action === 'check_refund') {
      const refund = inspection.summary;
      const operation = refund.complete && state === 'refund_requested'
        ? await recordOperation(orderId, revision, 'refunded', null) : current;
      const review = state === 'refund_requested' ? null : paymentReview(inspection, revision);
      return json(res, 200, { refund, operation, review });
    }
    verifyFulfilmentPayment(inspection, revision, action, body.receipt, body.acknowledged);
    if (action === 'purchase_in_progress') {
      // Even an earlier green check cannot authorise a changed watch. This records
      // a sourcing hold only. There is no call to a supplier payment endpoint.
      const issue = await sourcingCheck(order.lines, await sourceEvidence());
      if (issue) return json(res, 409, { error: issue });
    }
  }

  return json(res, 200, {
    operation: await recordOperation(orderId, revision, action, action === 'refund_requested' ? reason : null),
  });
}
