type CheckoutRequestLine = { id: string; qty: number; expectedAmountPence?: number };
export type CheckoutAttemptStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
const RECENT_CHECKOUT = 'mvw.checkout.recent.v1';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function attemptStorageKey(lines: CheckoutRequestLine[]) {
  const basket = lines.map(({ id, qty }) => [id, qty] as const)
    .sort((a, b) => a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0);
  return `mvw.checkout.v2:${JSON.stringify(basket)}`;
}

export function checkoutAttemptKey(lines: CheckoutRequestLine[], storage: CheckoutAttemptStorage): string {
  const storageKey = attemptStorageKey(lines);
  const existing = storage.getItem(storageKey);
  if (existing && UUID.test(existing)) return existing;
  const key = globalThis.crypto.randomUUID();
  storage.setItem(storageKey, key);
  return key;
}

export function hasCheckoutAttempt(lines: CheckoutRequestLine[], storage?: CheckoutAttemptStorage): boolean {
  try {
    const key = (storage ?? globalThis.sessionStorage).getItem(attemptStorageKey(lines));
    return !!key && UUID.test(key);
  } catch { return false; }
}

const errors: Record<string, string> = {
  INVALID_LINES: 'Each watch is a unique item. Please choose one of each watch in your bag.',
  ITEM_UNAVAILABLE: 'A watch is no longer available. Please review your bag before trying again.',
  ITEM_CHANGED: 'A source listing has changed. Please contact us to confirm the current price and availability.',
  PRICE_CHANGED: 'The price has changed. Please review the updated total before starting checkout again.',
  CHECKOUT_KEY_REUSED: 'This checkout no longer matches your bag. Please contact us before starting another payment.',
  CHECKOUT_REVIEW_REQUIRED: 'This checkout needs to be checked. Please contact us before starting another payment.',
  CHECKOUT_EXPIRED: 'This checkout has expired. Please try again to start a new checkout.',
  CHECKOUT_UNAVAILABLE: 'Checkout is currently unavailable. Your bag has been saved; please try again later.',
};

export class CheckoutRequestError extends Error {
  constructor(public code: string) { super(errors[code] || errors.CHECKOUT_UNAVAILABLE); }
}

export function checkoutNeedsPriceRefresh(error: unknown): boolean {
  return error instanceof CheckoutRequestError && error.code === 'PRICE_CHANGED';
}

/** This action cannot create a browser retry key or submit a new-order price. */
export async function resumeExistingCheckout(
  lines: CheckoutRequestLine[], request: typeof fetch = fetch, storage?: CheckoutAttemptStorage,
): Promise<string> {
  let attempts: CheckoutAttemptStorage;
  try { attempts = storage ?? globalThis.sessionStorage; }
  catch { throw new CheckoutRequestError('CHECKOUT_UNAVAILABLE'); }
  if (!hasCheckoutAttempt(lines, attempts)) throw new CheckoutRequestError('CHECKOUT_UNAVAILABLE');
  return requestCheckout(lines.map(({ id, qty }) => ({ id, qty })), request, attempts);
}

export async function requestCheckout(
  lines: CheckoutRequestLine[], request: typeof fetch = fetch, storage?: CheckoutAttemptStorage,
): Promise<string> {
  let attempts: CheckoutAttemptStorage;
  let checkoutKey: string;
  try {
    attempts = storage ?? globalThis.sessionStorage;
    checkoutKey = checkoutAttemptKey(lines, attempts);
  } catch {
    // Never send a new attempt if its retry key cannot be persisted first.
    throw new Error(errors.CHECKOUT_UNAVAILABLE);
  }
  const response = await request('/api/checkout', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ checkoutKey, lines: lines.map(({ id, qty, expectedAmountPence }) => ({ id, qty, expectedAmountPence })) }),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    if (response.status === 409 && data?.error === 'CHECKOUT_EXPIRED') {
      // Only a server-confirmed expired session permits a fresh key on a later user action.
      attempts.removeItem(attemptStorageKey(lines));
    }
    throw new CheckoutRequestError(data?.error);
  }
  if (typeof data?.id !== 'string' || !/^cs_test_[A-Za-z0-9]+$/.test(data.id) || data.id.length > 256) {
    throw new Error(errors.CHECKOUT_UNAVAILABLE);
  }
  if (data.status === 'complete') return `/#/checkout/success?session_id=${encodeURIComponent(data.id)}`;
  if (data.status !== 'open') throw new Error(errors.CHECKOUT_UNAVAILABLE);
  let url: URL;
  try { url = new URL(data?.url); }
  catch { throw new Error(errors.CHECKOUT_UNAVAILABLE); }
  // Stripe may add a query and a fragment, but the payment path must identify this test session.
  if (url.protocol !== 'https:' || url.hostname !== 'checkout.stripe.com' || url.port || url.username || url.password ||
      (url.pathname !== '/c/pay/' + data.id && url.pathname !== '/g/pay/' + data.id)) {
    throw new Error(errors.CHECKOUT_UNAVAILABLE);
  }
  // Keep the originating basket for Stripe's generic cancel URL, including Buy Now
  // orders and orders started while the bag contained unrelated products.
  try {
    attempts.setItem(RECENT_CHECKOUT, JSON.stringify(lines.map(({ id, qty }) => ({ id, qty }))));
  } catch { /* The retry key was already stored. Bag checkout can still be resumed. */ }
  return url.href;
}

export function recentCheckout(storage?: CheckoutAttemptStorage): CheckoutRequestLine[] | null {
  try {
    const attempts = storage ?? globalThis.sessionStorage;
    const lines: unknown = JSON.parse(attempts.getItem(RECENT_CHECKOUT) || 'null');
    if (!Array.isArray(lines) || !lines.length || lines.length > 20 ||
        lines.some(line => !line || typeof line.id !== 'string' || !line.id || line.id.length > 200 || line.qty !== 1) ||
        new Set(lines.map(line => line.id)).size !== lines.length) return null;
    const basket = lines.map(({ id, qty }) => ({ id, qty }));
    return hasCheckoutAttempt(basket, attempts) ? basket : null;
  } catch { return null; }
}

export function checkoutErrorMessage(error: unknown): string {
  return error instanceof Error && Object.values(errors).includes(error.message)
    ? error.message
    : errors.CHECKOUT_UNAVAILABLE;
}
