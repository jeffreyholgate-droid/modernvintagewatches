import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
import type Stripe from 'stripe';
import type { Order } from '../api/_lib/orders.js';
import { CHECKOUT_MARKER } from '../api/_lib/checkout.js';
import { checkSource, inspectSandboxRefund, paymentReview, verifyFulfilmentPayment } from '../api/_lib/order-operations.js';

const order: Order = {
  id: '11111111-1111-4111-8111-111111111111', checkoutKey: '22222222-2222-4222-8222-222222222222',
  checkoutOrigin: 'https://mvw.example', status: 'paid_awaiting_source', totalPence: 300000, currency: 'gbp',
  stripeSessionId: 'cs_test_paid', createdAt: '2026-11-24T00:00:00Z', lines: [],
};
const unpaidId = '33333333-3333-4333-8333-333333333333';
const packingId = '44444444-4444-4444-8444-444444444444';
let db: PGlite;

before(async () => {
  db = new PGlite();
  await db.exec('create role anon; create role authenticated; create role service_role;');
  await db.exec((await readFile('db/schema.sql', 'utf8')).replace(/create extension if not exists pgcrypto;/i, ''));
  for (const file of ['20261122_orders', '20261122_retail_pricing', '20261124_order_operations']) {
    await db.exec(await readFile(`db/migrations/${file}.sql`, 'utf8'));
  }
  for (const [id, status] of [[order.id, order.status], [unpaidId, 'pending_payment'], [packingId, order.status]]) {
    await db.query("insert into public.orders (id, checkout_key, checkout_origin, status, total_pence) values ($1, gen_random_uuid(), $2, $3, $4)",
      [id, order.checkoutOrigin, status, order.totalPence]);
  }
});
after(async () => { await db.close(); });

function record(id: string, revision: number, state: string, reason: string | null = null) {
  return db.query<{ value: { revision: number; state: string } }>(
    'select public.mvw_record_order_operation($1::uuid,$2,$3,$4) as value', [id, revision, state, reason]);
}

test('only privileged operations can advance a paid order, and stale revisions cannot overwrite a refund decision', async () => {
  await db.exec('set role anon;');
  await assert.rejects(record(order.id, 0, 'purchase_in_progress'), /permission denied/);
  await db.exec('reset role; set role service_role;');
  try {
    await assert.rejects(record(unpaidId, 0, 'purchase_in_progress'), /OPERATION_NOT_ALLOWED/);
    await assert.rejects(db.query('select * from public.order_operations'), /permission denied/);
    await assert.rejects(record(order.id, 0, 'dispatched'), /OPERATION_NOT_ALLOWED/);
    await record(order.id, 0, 'refund_requested', 'source_unavailable');
    await assert.rejects(record(order.id, 0, 'purchase_in_progress'), /OPERATION_CHANGED/);
    await assert.rejects(record(order.id, 1, 'purchase_in_progress'), /OPERATION_NOT_ALLOWED/);
    const done = await record(order.id, 1, 'refunded');
    assert.equal(done.rows[0].value.state, 'refunded');
    const latest = await db.query('select revision,state from public.mvw_order_operations($1::uuid[])', [[order.id]]);
    assert.deepEqual(latest.rows, [{ revision: 2, state: 'refunded' }]);
  } finally { await db.exec('reset role;'); }
});

test('a sourcing hold blocks refunds and dispatch requires purchase and inspection records', async () => {
  await record(packingId, 0, 'purchase_in_progress');
  await assert.rejects(record(packingId, 1, 'refund_requested', 'customer_cancelled'), /OPERATION_NOT_ALLOWED/);
  await record(packingId, 1, 'awaiting_source');
  await record(packingId, 2, 'purchase_in_progress');
  await record(packingId, 3, 'sourced');
  await assert.rejects(record(packingId, 4, 'dispatched'), /OPERATION_NOT_ALLOWED/);
  await record(packingId, 4, 'inspected');
  await record(packingId, 5, 'dispatched');
  const audit = await db.query<{ state: string }>('select state from public.order_operations where order_id = $1 order by revision', [packingId]);
  assert.deepEqual(audit.rows.map(row => row.state), ['purchase_in_progress', 'awaiting_source', 'purchase_in_progress', 'sourced', 'inspected', 'dispatched']);
});

test('eBay lookup separates uncertain provider evidence and unavailable stock, preserving missing legacy costs', async () => {
  const line = { itemId: 'watch-a', title: 'Order line', amountPence: 300000, sourceUrl: '', ebayItemId: 'v1|100|0' };
  const offered = await checkSource(line, async id => {
    assert.equal(id, line.ebayItemId);
    return { priceGbp: 1500.02, shippingGbp: 15.95 };
  });
  assert.equal(offered.status, 'available');
  if (offered.status !== 'available') throw new Error();
  assert.equal(offered.costPence, 151597);
  assert.equal(offered.savedCostPence, null);
  assert.equal((await checkSource(line, async () => null)).status, 'unavailable');
  assert.equal((await checkSource(line, async () => { throw new Error('provider timeout'); })).status, 'unknown');
});

const charge = {
  id: 'ch_test', payment_intent: 'pi_test', livemode: false, paid: true, captured: true,
  currency: 'gbp', amount: order.totalPence, amount_captured: order.totalPence, status: 'succeeded',
  disputed: false, amount_refunded: 0, refunded: false,
} as Stripe.Charge;
const intent = {
  id: 'pi_test', livemode: false, status: 'succeeded', currency: 'gbp',
  amount: order.totalPence, amount_received: order.totalPence, latest_charge: charge,
} as Stripe.PaymentIntent;
const session = {
  id: 'cs_test_paid', livemode: false, mode: 'payment', status: 'complete',
  payment_status: 'paid', currency: 'gbp', amount_total: order.totalPence, payment_intent: intent,
  metadata: { order_id: order.id, checkout_origin: CHECKOUT_MARKER },
} satisfies Awaited<ReturnType<Parameters<typeof inspectSandboxRefund>[1]['retrieveSession']>>;
function refund(id: string, amount: number, status: string) {
  return { object: 'refund', id, amount, status, currency: 'gbp', payment_intent: 'pi_test', charge: 'ch_test' } as Stripe.Refund;
}

function inspect(data: Stripe.Refund[], options: {
  page?: boolean; charge?: Partial<Stripe.Charge>; intent?: Partial<Stripe.PaymentIntent>; live?: boolean
} = {}) {
  const settled = data.filter(r => r.status === 'succeeded').reduce((sum,r) => sum + r.amount, 0);
  const latest_charge = { ...charge, amount_refunded: settled, refunded: settled === order.totalPence, ...options.charge };
  return inspectSandboxRefund(order, {
    retrieveSession: async () => ({ ...session, livemode: options.live ?? false,
      payment_intent: { ...intent, latest_charge, ...options.intent } }),
    listRefunds: async id => {
      assert.equal(id, 'pi_test');
      return { data, has_more: options.page ?? false, object: 'list', url: '/v1/refunds' };
    },
  });
}

test('refund reconciliation only closes a complete, matched, settled refund', async () => {
  const a = refund('re_a', 100000, 'succeeded'), b = refund('re_b', 200000, 'succeeded');
  assert.deepEqual((await inspect([a, refund('re_b', 200000, 'pending')])).summary,
    { succeededPence: 100000, pending: true, needsAttention: false, complete: false });
  assert.equal((await inspect([refund('re_a', 300000, 'failed')])).summary.complete, false);
  assert.equal((await inspect([a, b])).summary.complete, true);
  assert.equal((await inspect([a, b, refund('re_c', 300000, 'failed')])).summary.complete, true);
  await assert.rejects(inspect([a,b], { page: true }), /REFUND_EVIDENCE_INVALID/);
  await assert.rejects(inspect([], { live: true }), /REFUND_EVIDENCE_INVALID/);
  await assert.rejects(inspect([{ ...a, payment_intent: 'pi_other' }]), /REFUND_EVIDENCE_INVALID/);
  await assert.rejects(inspect([{ ...a, charge: 'ch_other' }]), /REFUND_EVIDENCE_INVALID/);
  await assert.rejects(inspect([a, a]), /REFUND_EVIDENCE_INVALID/);
  await assert.rejects(inspect([refund('re_a', 300000, 'unknown')]), /REFUND_EVIDENCE_INVALID/);
  await assert.rejects(inspect([a], {charge: {amount_refunded: 0}}), /REFUND_EVIDENCE_INVALID/);
});

test('refund reconciliation refuses contradictory or missing full-refund evidence before sourcing or dispatch', async () => {
  const full = refund('re_full', order.totalPence, 'succeeded');
  await assert.rejects(inspect([], { charge: { refunded: true } }), /REFUND_EVIDENCE_INVALID/);
  await assert.rejects(inspect([], { charge: { refunded: undefined } }), /REFUND_EVIDENCE_INVALID/);
  await assert.rejects(inspect([full], { charge: { refunded: false } }), /REFUND_EVIDENCE_INVALID/);
  await assert.rejects(inspect([{ ...full, object: 'charge' } as any]), /REFUND_EVIDENCE_INVALID/);
  await assert.rejects(inspect([{ ...full, id: ['re_full'] } as any]), /REFUND_EVIDENCE_INVALID/);
});

test('pending refunds are bounded by the charge and never hide mismatched settled amounts', async () => {
  const settled = refund('re_settled', 100000, 'succeeded');
  const pending = refund('re_pending', 50000, 'pending');
  const action = refund('re_action', 150000, 'requires_action');
  for (const counted of [100000,150000,300000]) {
    const check = await inspect([settled,pending,action], {
      charge: { amount_refunded: counted, refunded: counted === order.totalPence },
    });
    assert.equal(check.summary.pending, true);
    assert.equal(check.summary.complete, false);
    assert.equal(paymentReview(check, 1), null);
  }
  for (const amount_refunded of [99999,150001]) {
    await assert.rejects(inspect([settled,pending], { charge: { amount_refunded } }), /REFUND_EVIDENCE_INVALID/);
  }
  await assert.rejects(inspect([settled,pending,action,refund('re_over',1,'pending')]), /REFUND_EVIDENCE_INVALID/);
  await assert.rejects(inspect([refund('re_full',order.totalPence,'succeeded'),pending]), /REFUND_EVIDENCE_INVALID/);
});

test('a disputed, uncaptured or mismatched payment cannot clear fulfilment', async () => {
  await assert.rejects(inspect([], { charge: { disputed: true } }), /PAYMENT_DISPUTED/);
  for (const badCharge of [{ payment_intent: 'pi_other' }, { paid: false }, { captured: false }, { amount_captured: 1 },
    { livemode: true }, { amount: 1 }, { amount_refunded: 1 }, { currency: 'usd' }]) {
    await assert.rejects(inspect([], { charge: badCharge }), /REFUND_EVIDENCE_INVALID/);
  }
  for (const badIntent of [{ amount_received: 1 }, { latest_charge: 'ch_only_id' }, { livemode: true },
    { latest_charge: null }, { currency: 'usd' }]) {
    await assert.rejects(inspect([], { intent: badIntent }), /REFUND_EVIDENCE_INVALID/);
  }
});

test('sourcing and dispatch recheck payment, including previously failed or cancelled attempts', async t => {
  const secret = process.env.ADMIN_JWT_SECRET;
  process.env.ADMIN_JWT_SECRET = 'fixture-only';
  t.after(() => {
    if (secret === undefined) delete process.env.ADMIN_JWT_SECRET;
    else process.env.ADMIN_JWT_SECRET = secret;
  });
  const now = 1_800_000_000_000;
  const clean = await inspect([]);
  const receipt = paymentReview(clean, 3, now)!.receipt;
  verifyFulfilmentPayment(clean, 0, 'purchase_in_progress', undefined, false);
  verifyFulfilmentPayment(clean, 3, 'dispatched', receipt, false, now + 500);
  for (const changed of [undefined, 'bad', receipt + '0']) {
    assert.throws(() => verifyFulfilmentPayment(clean, 3, 'dispatched', changed, true, now), /PAYMENT_REVIEW_REQUIRED/);
  }
  assert.throws(() => verifyFulfilmentPayment(clean, 4, 'dispatched', receipt, true, now), /PAYMENT_REVIEW_REQUIRED/);
  assert.throws(() => verifyFulfilmentPayment(clean, 3, 'dispatched', receipt, true, now + 600000), /PAYMENT_REVIEW_REQUIRED/);
  for (const action of ['purchase_in_progress', 'dispatched'] as const) {
    for (const status of ['pending', 'requires_action', 'succeeded']) {
      const blocked = await inspect([refund('re_a', 10000, status)]);
      assert.equal(paymentReview(blocked, 3), null);
      assert.throws(() => verifyFulfilmentPayment(blocked, 3, action, receipt, true, now), /PAYMENT_ALREADY_REFUNDING/);
    }
    for (const status of ['failed', 'canceled']) {
      const exception = await inspect([refund('re_a', 10000, status)]);
      const reviewed = paymentReview(exception, 3, now)!.receipt;
      assert.throws(() => verifyFulfilmentPayment(exception, 3, action, receipt, true, now), /PAYMENT_REVIEW_REQUIRED/);
      assert.throws(() => verifyFulfilmentPayment(exception, 3, action, reviewed, false, now), /PAYMENT_REVIEW_REQUIRED/);
      verifyFulfilmentPayment(exception, 3, action, reviewed, true, now);
    }
  }
});
