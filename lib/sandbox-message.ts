import type { OperationState, RefundReason } from '../api/_lib/order-operations.js';
import { formatPence } from './cart-pricing.js';

// A deliberately small input surface. No seller text, addresses or payment
// identifiers are interpolated into a draft. Never serialize the full order.
type OrderSnapshot = {
  id:string;
  status:string;
  createdAt:string;
  currency:string;
  totalPence:number;
  stripeSessionId:string|null;
  operation:{state:OperationState;revision:number;updatedAt:string;refundReason?:RefundReason|null}|null;
  lines:ReadonlyArray<{itemId:string;amountPence:number}>;
};

type Stage = OperationState | 'pending_payment' | 'payment_review' | 'expired';
type StageCopy = {subject:string;update:string;operator:string};

const prepayment = {
  pending_payment:{
    subject:'Payment confirmation pending',
    update:'We’re checking whether checkout completed. Please wait for confirmation before trying to pay again.',
    operator:'Look up the original session before retrying. A reservation alone does not prove payment.',
  },
  payment_review:{
    subject:'Payment under review',
    update:'We need to verify the payment status. Please wait for a further update before making another attempt.',
    operator:'Keep the order on hold. Reconcile the payment and any refunds or disputes before taking further action.',
  },
  expired:{
    subject:'Checkout expired',
    update:'This checkout has expired. If you still want the watch, check the latest price and availability before starting again.',
    operator:'If payment was reported, reconcile the original session before advising a retry.',
  },
} satisfies Record<string,StageCopy>;

const paid = {
  awaiting_source:{
    subject:'Order received · Test payment recorded',
    update:'Thank you for your order. We’ve recorded your test payment. We still need to confirm availability with the seller. We haven’t yet secured your order or arranged dispatch.',
    operator:'Check the current payment, refund history and seller offer. Do not promise availability.',
  },
  purchase_in_progress:{
    subject:'Sourcing in progress',
    update:'We’re checking availability with the seller before confirming the purchase.',
    operator:'Check every watch separately. If only part of the order was bought, stop here and reconcile each line.',
  },
  sourced:{
    subject:'Your order has been sourced',
    update:'We’ve recorded the purchase of every watch in your order. Inspection is still to come. We’ll compare the details, condition and included accessories with the listing before dispatch.',
    operator:'Check each watch in person. Stop on a discrepancy and record the evidence before deciding what to do.',
  },
  inspected:{
    subject:'Inspection complete',
    update:'Inspection is complete. Your order is awaiting dispatch.',
    operator:'Confirm the payment, address and carrier cover. Record dispatch only after handover.',
  },
  dispatched:{
    subject:'Dispatch recorded',
    update:'Your order has been handed to the carrier. This update confirms dispatch only.',
    operator:'Reconcile the carrier receipt and tracking record separately. This snapshot contains no delivery confirmation.',
  },
  refund_requested:{
    subject:'Refund requested',
    update:'We’ve recorded a request for a full refund. The refund is not yet confirmed.',
    operator:'A request is an internal hold. Check Stripe separately. Never repeat a refund just because confirmation is pending.',
  },
  refunded:{
    subject:'Full refund confirmed',
    update:'The full test payment has been refunded. We won’t dispatch this order.',
    operator:'Verify the refund against the original transaction. Keep the watches off sale pending a fresh review.',
  },
} satisfies Record<OperationState,StageCopy>;

// The first paid snapshot has no operation. An explicit awaiting_source
// operation is a return to that stage after a sourcing hold was released.
const resumed:StageCopy={
  subject:'Availability update',
  update:'We’re still checking availability for the same order. You don’t need to place the order again or make another payment.',
  operator:'Confirm nothing was purchased during the earlier hold. Do not request a second payment.',
};

// Only a refund request carries a reason. A later reconciliation records
// completion without that reason, so never infer it from the previous screen.
function requestCopy(reason:RefundReason|null|undefined):StageCopy {
  const draft=paid.refund_requested;
  if(reason==='source_unavailable')return {...draft,
    subject:'Unable to source your order · Refund requested',
    update:'We couldn’t source your order as listed. We won’t substitute another watch. '+draft.update};
  if(reason==='customer_cancelled')return {...draft,
    subject:'Cancellation received · Refund requested',
    update:'We’ve recorded your cancellation. '+draft.update};
  // A supplier price change and unclassified reasons remain private.
  return draft;
}

const handover = {
  pending_payment:['Confirm whether the reservation is still active. Hold sourcing until payment is verified.'],
  payment_review:['Keep evidence of any conflicting amounts, failed attempts or disputes in a secure case record.'],
  expired:['Check the reservation was released. Recheck stock and price before a new checkout.'],
  awaiting_source:['Compare every eBay offer, condition, accessories and delivered cost with the saved order.',
    'If any watch is unavailable, confirm nothing was bought before recording a full refund request.'],
  purchase_in_progress:['Identify who holds the sourcing task and what has already been bought. Avoid a second purchase.',
    'Release the hold only if nothing was bought. Record purchase only when every line is accounted for.'],
  sourced:['Match each watch and its accessories to the original listing. Record condition and authenticity checks securely.',
    'Keep any discrepancy on hold. Record inspection only if every watch passes.'],
  inspected:['Check for payment changes, cancellation or a return request before any handover.',
    'Match every parcel to its order. Verify the value covered and keep the carrier receipt.'],
  dispatched:['Check tracking for delays or loss. Record delivery evidence separately and flag unresolved cases.'],
  refund_requested:['Match the recorded reason to the case. Confirm no watch was bought or dispatched.',
    'Use Check refund in Stripe to reconcile. Keep pending, partial or failed refunds on hold.'],
  refunded:['Match the full refunded amount with Stripe Sandbox. Do not issue another refund.',
    'Confirm no sourcing or dispatch task remains open. Review inventory separately before any relisting.'],
} satisfies Record<Stage,string[]>;

const dates = new Intl.DateTimeFormat('en-GB',{
  timeZone:'Europe/London',dateStyle:'long',timeStyle:'short',
});
const orderId = /^[a-f\d]{8}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{12}$/i;
const money = (pence:number)=>Number.isSafeInteger(pence) && pence>=50 && pence<=99_999_999;

export function sandboxMessage(order:OrderSnapshot) {
  if (!order || typeof order.id!=='string' || !orderId.test(order.id) ||
    typeof order.stripeSessionId!=='string' || !/^cs_test_[A-Za-z0-9]+$/.test(order.stripeSessionId) ||
    order.currency!=='gbp' || !money(order.totalPence) ||
    typeof order.createdAt!=='string' || !Number.isFinite(Date.parse(order.createdAt)) ||
    !Array.isArray(order.lines) || order.lines.length<1 || order.lines.length>20 ||
    order.lines.some(line=>!line || typeof line.itemId!=='string' || !line.itemId || !money(line.amountPence)) ||
    new Set(order.lines.map(line=>line.itemId)).size!==order.lines.length ||
    order.lines.reduce((sum,line)=>sum+line.amountPence,0)!==order.totalPence) return null;

  const op = order.operation;
  let stage:Stage;
  if(order.status==='paid_awaiting_source'){
    if (op!==null && (!op || typeof op.state!=='string' || !Object.hasOwn(paid,op.state) || !Number.isSafeInteger(op.revision) ||
      op.revision<1 || typeof op.updatedAt!=='string' || !Number.isFinite(Date.parse(op.updatedAt)) ||
      Date.parse(op.updatedAt)<Date.parse(order.createdAt))) return null;
    stage=op?.state ?? 'awaiting_source';
  } else {
    if (op!==null || typeof order.status!=='string' || !Object.hasOwn(prepayment,order.status)) return null;
    stage=order.status as keyof typeof prepayment;
  }

  const reopened=op?.state==='awaiting_source';
  const {subject:summary,update,operator}:StageCopy = reopened ? resumed :
    stage==='refund_requested' ? requestCopy(op?.refundReason) : {...prepayment,...paid}[stage];
  const route:'returns'|'orders'=stage==='refund_requested'||stage==='refunded'?'returns':'orders';
  const ref='MVW-'+order.id.replaceAll('-','').slice(0,12).toUpperCase();
  const total=formatPence(order.totalPence);
  const subject=summary+' · '+ref;
  const body=[
    'Test checkout created '+dates.format(Date.parse(order.createdAt))+' (UK time)',
    ...(op?['Stage recorded '+dates.format(Date.parse(op.updatedAt))+' (UK time)']:[]),
    '',
    update,
    '',
    ...order.lines.map((line,i)=>'Watch '+(i+1)+' · '+formatPence(line.amountPence)),
    'Original checkout total · '+total,
    ...(stage==='refunded'?['Confirmed test refund · '+total]:[]),
    '',
    'For internal review only. This draft is not a receipt or a contract.',
  ].join('\n');
  const notice='No money has changed hands and no watch will be sent.';
  const message=['SANDBOX DRAFT · DO NOT SEND','Modern Vintage Watches',notice,'',subject,body].join('\n');
  const checks=[
    'Refresh first. Match the full order ID, each line and the total to the original test checkout.',
    operator,
    ...handover[stage],
    'Log the evidence, any unresolved issue, the next action and who owns it in a secure handover record.',
  ];
  const version=reopened?'review-'+op.revision+'-':'';
  return {message,subject,body,notice,route,operator,checks,fileName:ref+'-sandbox-'+version+stage+'.txt'};
}
