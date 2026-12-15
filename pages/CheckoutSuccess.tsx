import React, { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useCart } from '../lib/cart';

type Confirmation = 'checking' | 'paid' | 'pending' | 'unconfirmed';
type OrderStatus = 'pending_payment' | 'paid_awaiting_source' | 'expired' | 'payment_review';
const progressLabels: Record<string, string> = {
  awaiting_source: 'Awaiting source review',
  purchase_in_progress: 'Sourcing in progress',
  sourced: 'Sourced · awaiting inspection',
  inspected: 'Inspected · awaiting dispatch',
  dispatched: 'Dispatched',
  refund_requested: 'Refund requested',
  refunded: 'Full refund confirmed',
};
const orderLabels: Record<OrderStatus, string> = {
  pending_payment: 'Recording payment confirmation',
  paid_awaiting_source: 'Awaiting source review',
  expired: 'Checkout expired',
  payment_review: 'Order needs review',
};

const CheckoutSuccess: React.FC = () => {
  const cart = useCart();
  const cartRef = useRef(cart);
  cartRef.current = cart;
  const [params] = useSearchParams();
  const sessionId = params.get('session_id');
  const [confirmation, setConfirmation] = useState<Confirmation>('checking');
  const [attempt, setAttempt] = useState(0);
  const [testMode, setTestMode] = useState(false);
  const [orderProgress, setOrderProgress] = useState<string | null>(null);
  const [orderStatus, setOrderStatus] = useState<OrderStatus | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    setConfirmation('checking');
    setOrderStatus(null);
    setOrderProgress(null);
    setTestMode(false);
    if (!sessionId) {
      setConfirmation('unconfirmed');
      return () => controller.abort();
    }
    (async () => {
      try {
        const response = await fetch(`/api/checkout?session_id=${encodeURIComponent(sessionId)}`, {
          signal: controller.signal,
          cache: 'no-store',
        });
        const data = await response.json().catch(() => ({}));
        if (!response.ok || typeof data.testMode !== 'boolean' || !Object.hasOwn(orderLabels, data.orderStatus)) {
          throw new Error('UNCONFIRMED');
        }
        if (!controller.signal.aborted) {
          // The URL alone never clears a bag. This response was checked by the
          // server against Stripe and its order; the helper also requires the
          // durable paid order state and removes only its exact product IDs.
          cartRef.current.removePaidItems(data);
          setTestMode(data.testMode);
          setOrderStatus(data.orderStatus);
          if (data.paid === true && typeof data.orderProgress === 'string' && Object.hasOwn(progressLabels, data.orderProgress)) {
            setOrderProgress(data.orderProgress);
          }
          setConfirmation(data.paid === true ? 'paid' : data.status === 'expired' ? 'unconfirmed' : 'pending');
        }
      } catch {
        if (!controller.signal.aborted) setConfirmation('unconfirmed');
      }
    })();
    return () => controller.abort();
  }, [sessionId, attempt]);

  const heading = {
    checking: 'Checking payment',
    paid: testMode ? 'Test payment recorded' : 'Payment received',
    pending: 'Payment not yet confirmed',
    unconfirmed: 'Payment could not be confirmed',
  }[confirmation];
  const message = {
    checking: 'Please wait while we check your payment status.',
    paid: testMode
      ? 'Stripe recorded this test payment. No money was taken and no watch will be sent.'
      : 'Your card payment has been confirmed. This does not confirm source availability or dispatch of your watch.',
    pending: 'We have not confirmed payment yet. If you completed checkout, check again shortly. Please do not pay again while the status is pending.',
    unconfirmed: 'We could not verify a completed payment. If you reached the payment step, check the status before trying again.',
  }[confirmation];

  return (
    <div className="bg-page min-h-screen pt-28 pb-24">
      <div className="max-w-3xl mx-auto px-6">
        <div role="status" aria-live="polite">
          <h1 className="text-2xl tracking-tight">{heading}</h1>
          <p className="mt-4 text-muted leading-relaxed">{message}</p>
          {orderStatus ? <p className="mt-4 text-sm">{testMode ? 'Test order' : 'Order'} · {orderProgress ? progressLabels[orderProgress] : orderLabels[orderStatus]}</p> : null}
        </div>
        {confirmation === 'paid' && sessionId ? (
          <p className="mt-3 text-xs text-muted break-all">Payment reference ending {sessionId.slice(-8)}</p>
        ) : null}
        {sessionId && confirmation !== 'checking' && (confirmation !== 'paid' || orderStatus === 'pending_payment') ? (
          <button type="button" onClick={() => setAttempt((n) => n + 1)} className="mt-6 text-sm underline">
            Check payment again
          </button>
        ) : null}
        <div className="mt-8 flex flex-wrap gap-6">
          <Link to="/" className="text-sm underline">Continue browsing</Link>
          <Link to="/ordering?topic=help" className="text-sm underline">Checkout help</Link>
          {confirmation !== 'paid' ? <Link to="/bag" className="text-sm underline">View bag</Link> : null}
        </div>
      </div>
    </div>
  );
};

export default CheckoutSuccess;
