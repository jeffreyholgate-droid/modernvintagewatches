import type { OperationState } from '../api/_lib/order-operations.js';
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
  operation:{state:OperationState;revision:number;updatedAt:string}|null;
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
    subject:'Payment recorded',
    update:'We’ve recorded the payment. We still need to confirm availability with the seller before we can source your order.',
    operator:'Check the current payment, refund history and seller offer. Do not promise availability.',
  },
  purchase_in_progress:{
    subject:'Sourcing in progress',
    update:'We’re checking availability with the seller before confirming the purchase.',
    operator:'Check every watch separately. If only part of the order was bought, stop here and reconcile each line.',
  },
  sourced:{
    subject:'Purchase recorded',
    update:'We’ve sourced your order. We’ll check the watch details, condition and included accessories before dispatch.',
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
    update:'We’ve recorded a request for a full refund. We’re waiting for confirmation that the refund has completed.',
    operator:'A request is an internal hold. Check Stripe separately. Never repeat a refund just because confirmation is pending.',
  },
  refunded:{
    subject:'Full refund confirmed',
    update:'The full test payment has been refunded. The order is closed.',
    operator:'Verify the refund against the original transaction. Keep the watches off sale pending a fresh review.',
  },
} satisfies Record<OperationState,StageCopy>;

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

  const {subject,update,operator}:StageCopy = {...prepayment,...paid}[stage];
  const ref='MVW-'+order.id.replaceAll('-','').slice(0,12).toUpperCase();
  const total=formatPence(order.totalPence);
  const message=[
    'SANDBOX DRAFT · DO NOT SEND',
    'Modern Vintage Watches',
    'No money has changed hands and no watch will be sent.',
    '',
    subject+' · '+ref,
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
  return {message,operator,fileName:ref+'-sandbox-'+stage+'.txt'};
}
