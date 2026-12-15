import { json, methodNotAllowed, readJson } from './_lib/respond.js';
import { getSettings } from './_lib/db.js';
import { saleItem } from './_lib/studio/preview-collection.js';
import { EbayClient } from '../server/ebay.js';
import { Category } from '../types.js';
import { attachCheckoutSession, getOrderByCheckoutKey, getOrderById, reserveOrder } from './_lib/orders.js';
import { getOperations } from './_lib/order-operations.js';
import { startOrderCheckout } from './_lib/checkout-order.js';
import { customerPayment } from './_lib/customer-payment.js';
import {
  authoritativeLines, CHECKOUT_MARKER, checkoutConfiguration,
  CheckoutError, parseCheckoutKey, parseCheckoutLines, sandboxOrdersAllowed,
} from './_lib/checkout.js';

export default async function handler(req: any, res: any) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST' && req.method !== 'GET') return methodNotAllowed(res, ['POST', 'GET']);

  try {
    // Existing sandbox payments remain verifiable when new checkout is disabled.
    if (req.method === 'GET') {
      if (!sandboxOrdersAllowed()) return json(res, 503, { error: 'CHECKOUT_UNAVAILABLE' });
      const sessionId = new URL(req.url || '/', 'https://local.invalid').searchParams.get('session_id');
      if (!sessionId || !/^cs_test_[A-Za-z0-9]+$/.test(sessionId) || sessionId.length > 256) {
        return json(res, 400, { error: 'INVALID_SESSION' });
      }
      if (!process.env.STRIPE_SECRET_KEY || !/^(?:sk|rk)_test_/.test(process.env.STRIPE_SECRET_KEY)) return json(res, 503, { error: 'CHECKOUT_UNAVAILABLE' });
      const Stripe = (await import('stripe')).default;
      const stripe = new Stripe(process.env.STRIPE_SECRET_KEY);
      const session = await stripe.checkout.sessions.retrieve(sessionId, { expand: ['payment_intent.latest_charge'] });
      if (session.id !== sessionId || session.livemode !== false || session.metadata?.checkout_origin !== CHECKOUT_MARKER || !session.metadata?.order_id) {
        return json(res, 404, { error: 'SESSION_NOT_FOUND' });
      }
      const order = await getOrderById(session.metadata.order_id);
      if (!order) return json(res, 404, { error: 'SESSION_NOT_FOUND' });
      const payment = await customerPayment(session, order,
        async () => (await getOperations([order.id])).get(order.id)?.state ?? null,
        intentId => stripe.refunds.list({ payment_intent: intentId, limit: 100 }));
      return json(res, 200, payment);
    }

    const { stripeKey, origin } = checkoutConfiguration(process.env);
    let body: unknown;
    try { body = await readJson(req); }
    catch { return json(res, 400, { error: 'INVALID_JSON' }); }
    const lines = parseCheckoutLines(body);
    const checkoutKey = parseCheckoutKey(body);
    const ebay = new EbayClient();
    const Stripe = (await import('stripe')).default;
    const stripe = new Stripe(stripeKey);
    const testPortraits = new Map<string, string>();
    const checkout = await startOrderCheckout({ checkoutKey, origin, lines }, {
      getOrderByCheckoutKey,
      reserveOrder: async input => {
        // The source-offer lookup may span a change made in Inventory.
        const latest = await Promise.all(input.lines.map(line => saleItem(line.itemId)));
        if (latest.some(item => !item)) throw new CheckoutError('ITEM_UNAVAILABLE', 409);
        const match = latest[0]?.sandboxCoverHash;
        if (testPortraits.size || latest.some(item => item?.sandboxCoverHash)) {
          if (input.lines.length !== 1 || !match || testPortraits.get(input.lines[0].itemId) !== match) {
            throw new CheckoutError('ITEM_CHANGED', 409);
          }
          return reserveOrder(input, match);
        }
        return reserveOrder(input);
      },
      attachCheckoutSession,
      quote: async (requested) => {
        const quoted = await authoritativeLines(requested, {
          getItem: async id => {
            const item = await saleItem(id);
            if (item?.sandboxCoverHash) testPortraits.set(id, item.sandboxCoverHash);
            return item;
          },
          canTestDraft: id => requested.length === 1 && testPortraits.has(id),
          getSourceOffer: (id) => ebay.getSourceItem(id, Category.WATCH),
          getSettings,
        });
        return quoted.map((line) => ({
          itemId: line.price_data.product_data.metadata.item_id,
          amountPence: line.price_data.unit_amount,
          pricing: line.pricing,
        }));
      },
      createSession: (params, idempotencyKey) => stripe.checkout.sessions.create(params, { idempotencyKey }),
      retrieveSession: (id) => stripe.checkout.sessions.retrieve(id),
    });
    return json(res, 200, checkout);
  } catch (error: any) {
    if (error instanceof CheckoutError) return json(res, error.status, { error: error.code });
    if (req.method === 'GET' && error?.code === 'resource_missing') {
      return json(res, 404, { error: 'SESSION_NOT_FOUND' });
    }
    if (['ITEM_UNAVAILABLE', 'ITEM_CHANGED', 'PRICE_CHANGED', 'CHECKOUT_KEY_REUSED'].includes(error?.code)) {
      return json(res, 409, { error: error.code });
    }
    if (['SESSION_CONFLICT', 'ORDER_UNAVAILABLE'].includes(error?.code)) {
      return json(res, 409, { error: 'CHECKOUT_REVIEW_REQUIRED' });
    }
    // Provider errors may contain credentials or customer details. Never return them.
    return json(res, 503, { error: 'CHECKOUT_UNAVAILABLE' });
  }
}
