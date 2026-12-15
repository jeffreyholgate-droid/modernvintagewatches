import assert from 'node:assert/strict';
import test from 'node:test';
import type Stripe from 'stripe';
import { CHECKOUT_MARKER } from '../api/_lib/checkout.js';
import { customerPayment } from '../api/_lib/customer-payment.js';
import type { OperationState } from '../api/_lib/order-operations.js';
import type { Order } from '../api/_lib/orders.js';

const order: Order = {
  id: 'order', checkoutKey: 'key', checkoutOrigin: 'https://preview.example', status: 'paid_awaiting_source',
  totalPence: 12345, currency: 'gbp', stripeSessionId: 'cs_test_paid', createdAt: '2026-12-01', lines: [],
};
const charge = {
  id: 'ch_test', payment_intent: 'pi_test', livemode: false, status: 'succeeded', currency: 'gbp',
  captured: true, paid: true, amount: order.totalPence, amount_captured: order.totalPence, disputed: false,
};
const intent = {
  id: 'pi_test', livemode: false, status: 'succeeded', currency: 'gbp',
  amount: order.totalPence, amount_received: order.totalPence,
};
const session = {
  id: order.stripeSessionId, livemode: false, mode: 'payment', status: 'complete', payment_status: 'paid',
  currency: 'gbp', amount_total: order.totalPence, metadata: { order_id: order.id, checkout_origin: CHECKOUT_MARKER },
  payment_intent: null, url: null,
} satisfies Parameters<typeof customerPayment>[0];

function read(progress: OperationState | null, status?: string, amount = order.totalPence, overrides = {}) {
  const latest_charge = { ...charge, amount_refunded: status === 'succeeded' ? amount : 0,
    refunded: status === 'succeeded' && amount === order.totalPence, ...overrides };
  const payment_intent = { ...intent, latest_charge } as Stripe.PaymentIntent;
  const data = status ? [{ object: 'refund', id: 're_test', charge: 'ch_test', payment_intent: 'pi_test', amount, status, currency: 'gbp' } as Stripe.Refund] : [];
  return customerPayment({ ...session, payment_intent }, order, async () => progress,
    async () => ({ object: 'list', data, url: '/v1/refunds', has_more: false }));
}

test('full test refund is visible before reconciliation without leaking Stripe or admin evidence', async () => {
  assert.deepEqual(await read('refund_requested', 'succeeded'), {
    paid: true, status: 'complete', testMode: true, itemIds: [], orderStatus: order.status,
    orderProgress: 'refunded', refundedPence: 12345,
  });
});

test('paid, requested, pending and partial statuses stay distinct', async () => {
  assert.equal((await read('inspected')).orderProgress, 'inspected');
  assert.equal((await read('refund_requested')).orderProgress, 'refund_requested');
  assert.equal((await read(null, 'pending')).orderProgress, 'refund_pending');
  assert.equal((await read(null, 'succeeded', 400)).orderProgress, 'partial_refund');
});

test('conflicting, failed or disputed evidence cannot confirm a refund or fulfilment', async () => {
  for (const response of [
    await read('refunded'), await read('sourced', 'failed'),
    await read('dispatched', 'succeeded', 12345, { disputed: true }),
    await read('refunded', 'succeeded', 12345, { amount_refunded: 100 }),
    await read('refunded', 'succeeded', 12345, { refunded: false }),
    await read('dispatched', undefined, 0, { refunded: true }),
    await read('dispatched', 'pending', 100, { amount_refunded: 200 }),
    await read('refunded', 'succeeded', 12345, { payment_intent: 'pi_wrong' }),
  ]) {
    assert.equal(response.orderProgress, 'payment_review');
    assert.equal('refundedPence' in response, false);
  }
});

test('validate checkout linkage before consulting operations or refunds', async () => {
  let calls = 0;
  const forbidden = async (): Promise<never> => { calls++; throw new Error(); };
  for (const overrides of [{ id: 'cs_test_other' }, { amount_total: 500 }, { livemode: true }]) {
    await assert.rejects(customerPayment({ ...session, ...overrides }, order, forbidden, forbidden));
  }
  const unpaid = await customerPayment({ ...session, payment_status: 'unpaid' }, order, forbidden, forbidden);
  assert.equal(unpaid.orderProgress, null);
  const conflicting = await customerPayment(session, { ...order, status: 'expired' }, forbidden, forbidden);
  assert.equal(conflicting.orderProgress, 'payment_review');
  assert.equal(calls, 0);
});
