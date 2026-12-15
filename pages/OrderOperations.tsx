import { carriageReview } from '../lib/watch-shipping.js';
import React, { useRef, useState } from 'react';
import { manageOrder, type AdminOrderSummary } from '../lib/api';
import { formatPence } from '../lib/cart-pricing';
import type { Operation, RefundReason, SourceCheck } from '../api/_lib/order-operations';

const reasons: Record<RefundReason, string> = {
  source_unavailable: 'Source unavailable',
  cost_changed: 'Source cost changed',
  customer_cancelled: 'Customer cancelled',
  other: 'Other',
};

const transitions = {
  awaiting_source: [{ action: 'purchase_in_progress', label: 'Start sourcing',
    confirm: 'Recheck Stripe and every eBay listing, then record a test sourcing hold? No watch will be purchased.' }],
  purchase_in_progress: [
    { action: 'sourced', label: 'Record purchase', confirm: 'Have you purchased every watch in this order?' },
    { action: 'awaiting_source', label: 'Release sourcing hold', confirm: 'Confirm that no watch in this order was purchased.' },
  ],
  sourced: [{ action: 'inspected', label: 'Record inspection', confirm: 'Have all watches passed physical authenticity, condition and order checks?' }],
  inspected: [{ action: 'dispatched', label: 'Record dispatch', confirm: 'Have all watches been handed to the carrier with suitable insured service and tracking?' }],
  dispatched: [],
  refund_requested: [],
  refunded: [],
} as const;

export const operationLabels: Record<Operation['state'], string> = {
  awaiting_source: 'Paid · awaiting sourcing review',
  purchase_in_progress: 'Sourcing in progress',
  sourced: 'Purchased · awaiting inspection',
  inspected: 'Inspected · awaiting dispatch',
  dispatched: 'Dispatched',
  refund_requested: 'Refund requested',
  refunded: 'Full refund confirmed',
};

function describeSource(check: SourceCheck) {
  if (check.status === 'unknown') return 'eBay did not provide a reliable quote. Check the listing manually.';
  if (check.status === 'unavailable') return 'eBay does not currently show a qualifying UK fixed-price offer.';
  if (check.status !== 'available') return '';
  const difference = check.savedCostPence === null ? null : check.costPence - check.savedCostPence;
  if (check.match === 'listing_changed') return 'The listing, photos or seller changed. Keep sourcing on hold.';
  if (check.match === 'unverified') return 'The saved order cannot be verified against this listing. Keep sourcing on hold.';
  if (check.match === 'cost_changed') return 'The price or postage changed. Keep sourcing on hold. Current cost including postage is ' + formatPence(check.costPence) + '.';
  const comparison = difference === null ? 'No saved cost to compare.'
    : difference === 0 ? 'Matches the saved cost.'
    : `${formatPence(Math.abs(difference))} ${difference > 0 ? 'above' : 'below'} the saved cost.`;
  return `Estimated source cost with postage ${formatPence(check.costPence)}. ${comparison} Test check only. No purchase was made.`;
}

export function OrderOperations({ order, onChange }: { order: AdminOrderSummary; onChange: (operation: Operation) => void }) {
  const state = order.operation?.state ?? 'awaiting_source';
  const revision = order.operation?.revision ?? 0;
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [reason, setReason] = useState<RefundReason>('source_unavailable');
  const [sources, setSources] = useState<Record<string, SourceCheck>>({});

  const [review, setReview] = useState<{ receipt: string; expiresAt: number; exception: boolean; revision: number } | null>(null);
  const [acknowledged, setAcknowledged] = useState(false);
  const checked = review?.revision === revision ? review : null;

  React.useEffect(() => {
    if (!checked) return;
    const timeout = window.setTimeout(() => {
      setReview(null);
      setAcknowledged(false);
      setMessage('Payment review expired. Check Stripe again before proceeding.');
    }, Math.max(0, checked.expiresAt - Date.now()));
    return () => window.clearTimeout(timeout);
  }, [checked]);

  async function run(action: Parameters<typeof manageOrder>[1]) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    if (action.action !== 'check_source') {
      setReview(null);
      setAcknowledged(false);
      setMessage('');
    }
    setError('');
    try {
      const result = await manageOrder(order.id, action);
      const { source, refund, operation } = result;
      if (source && action.action === 'check_source') {
        setSources(previous => ({ ...previous, [action.itemId]: source }));
      }
      if (refund) {
        const review = result.review;
        if (review) {
          setReview({ ...review, revision, exception: refund.needsAttention });
          setMessage(refund.needsAttention
            ? 'A test refund failed or was cancelled. Check the payment and the reason for the refund in Stripe before proceeding.'
            : 'Stripe confirms the full test payment. No refunds or disputes were found. Check again if anything changes.');
        } else {
          setMessage(refund.complete ? 'Stripe confirmed the full test refund. Do not buy or send the watch.'
            : `Stripe confirmed ${formatPence(refund.succeededPence)} of ${formatPence(order.totalPence)} refunded.${refund.pending ? ' A refund is pending.' : ''}${refund.needsAttention ? ' Check the refund history in Stripe.' : ''} Keep this order on hold.`);
        }
      }
      if (operation) onChange(operation);
    } catch (caught) {
      const code = caught instanceof Error ? caught.message : '';
      setError(code === 'OPERATION_CHANGED' ? 'Another admin changed this order. Refresh before continuing.'
        : code === 'SOURCE_COST_CHANGED' ? 'The supplier price or postage changed. Review the offer before proceeding.'
        : code === 'SOURCE_LISTING_CHANGED' ? 'The seller, photos or listing changed. Keep the order on hold.'
        : code === 'SOURCE_UNAVAILABLE' ? 'The supplier no longer offers this watch. Review the refund request.'
        : code === 'SOURCE_UNVERIFIED' ? 'The supplier could not be verified. Check the offer and retry before sourcing.'
        : code === 'PAYMENT_ALREADY_REFUNDING' ? 'Stripe shows a refund or a pending refund. Review the payment in Stripe.'
        : code === 'PAYMENT_DISPUTED' ? 'Stripe has flagged a payment dispute. Stop fulfilment and review it in Stripe.'
        : code === 'PAYMENT_REVIEW_REQUIRED' ? 'Check this payment in Stripe again and review any previous refund attempts before continuing.'
        : code === 'REFUND_EVIDENCE_INVALID' ? 'Stripe did not return matching refund evidence. Review the payment in Stripe.'
        : 'The order action could not be completed. Refresh to confirm the current state before retrying.');
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }

  return <div className="mt-6 space-y-4 border-t border-line pt-4 text-sm" aria-busy={busy}>
    {['awaiting_source','purchase_in_progress','sourced','inspected'].includes(state) && <div className="space-y-1 text-sm bg-stone-50 p-4">
      <p className="font-medium">Delivery review · {formatPence(order.totalPence)} if sent together</p>
      <p>{carriageReview(order.totalPence).note}</p>
      <p className="text-muted">Check the signature service, packaging, invoice and Secursus terms. Get written confirmation for returns after delivery. MVW pays return postage.</p>
    </div>}
    {['awaiting_source', 'purchase_in_progress'].includes(state) && <ul className="space-y-2">
      {order.lines.map(line => {
        const checked = sources[line.itemId];
        return <li key={line.itemId}>
          <button disabled={busy} className="underline disabled:opacity-50" onClick={() => run({ action: 'check_source', itemId: line.itemId })}>
            Check eBay offer · {line.title}
          </button>
          {checked && <p role="status" className="mt-1 text-muted">
            {describeSource(checked)} Checked at {new Date(checked.checkedAt).toLocaleTimeString('en-GB', { timeZone: 'Europe/London' })} UK time.
          </p>}
        </li>;
      })}
    </ul>}
    {state === 'refund_requested' && <div className="space-y-2">
      <p>{order.operation?.refundReason && reasons[order.operation.refundReason]}. Review this payment in Stripe Sandbox and reconcile the full refund here.</p>
      <button disabled={busy} className="underline disabled:opacity-50" onClick={() => run({ action: 'check_refund', revision })}>Check refund in Stripe</button>
    </div>}
    {(state === 'inspected' || state === 'purchase_in_progress') && <div className="space-y-2">
      <p>{state === 'inspected' ? 'Check payment before handing the parcel to the carrier. Record dispatch immediately after handover.' :
        'If time has passed since starting sourcing, recheck the payment before purchasing.'}</p>
      <button disabled={busy} type="button" className="underline disabled:opacity-50"
        onClick={() => run({ action: 'check_refund', revision })}>Check payment in Stripe</button>
    </div>}
    {checked?.exception && <label className="flex gap-2 items-start">
      <input type="checkbox" checked={acknowledged} disabled={busy}
        onChange={event => setAcknowledged(event.target.checked)}/>
      I reviewed the failed or cancelled refund in Stripe and confirmed the customer still wants this order.
    </label>}
    <div className="flex flex-wrap items-center gap-4">
      {transitions[state].map(({ action, label, confirm }) => {
        const guarded = action === 'purchase_in_progress' || action === 'dispatched';
        return <button key={action} disabled={busy || (action === 'dispatched' && !checked) ||
            (guarded && !!checked?.exception && !acknowledged)} className="underline disabled:opacity-50"
          onClick={() => window.confirm(confirm) && run({ action, revision,
            ...(guarded && checked ? { receipt: checked.receipt, acknowledged } : {}) })}>{label}</button>;
      })}
      {state === 'awaiting_source' && <>
        <button disabled={busy} className="underline disabled:opacity-50"
          onClick={() => run({ action: 'check_refund', revision })}>Check Stripe for refunds</button>
        <label className="flex items-center gap-2">Refund reason
          <select disabled={busy} className="border border-line bg-page p-1" value={reason}
            onChange={event => setReason(event.target.value as RefundReason)}>
            {Object.entries(reasons).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </label>
        <button disabled={busy} className="underline disabled:opacity-50"
          onClick={() => window.confirm('Record a full refund request and put this order on hold for sourcing?') &&
            run({ action: 'refund_requested', reason, revision })}>Record refund request</button>
      </>}
    </div>
    {message && <p role="status">{message}</p>}
    {error && <p role="alert" className="text-amber-900">{error}</p>}
  </div>;
}
