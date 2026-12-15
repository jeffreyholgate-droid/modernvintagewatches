import type {PricingQuote} from '../api/_lib/pricing.js';

export type FundingOrder={
  status:string;
  currency:string;
  stripeSessionId:string|null;
  operation:{state:string}|null;
  lines:ReadonlyArray<{
    amountPence:number;
    pricing?:Pick<PricingQuote,'sourceItemPence'|'sourceShippingPence'|'retailPricePence'>|null;
  }>;
};

// POST operations leave the payment status unchanged, even after a refund.
// Count only outstanding sourcing stages. Never use the buyer's total as cash.
export function sourcingFunds(orders:readonly FundingOrder[]){
  const group=()=>({orders:0,watches:0,knownPence:0,missing:0});
  const awaiting=group(),started=group();
  let review=0;
  for(const order of orders){
    if(order.status!=='paid_awaiting_source')continue;
    const state=order.operation===null?'awaiting_source':order.operation?.state;
    if(['refund_requested','refunded','sourced','inspected','dispatched','cancelled'].includes(state))continue;
    const bucket=state==='awaiting_source'?awaiting:state==='purchase_in_progress'?started:null;
    if(!bucket || order.currency!=='gbp' || !/^cs_test_[A-Za-z0-9]+$/.test(order.stripeSessionId??'') ||
      !order.lines.length){review++;continue;}
    bucket.orders++;
    for(const {amountPence,pricing} of order.lines){
      bucket.watches++;
      if(!pricing || !Number.isSafeInteger(amountPence) || amountPence>99_999_999 ||
        pricing.retailPricePence!==amountPence ||
        !Number.isSafeInteger(pricing.sourceItemPence) || pricing.sourceItemPence<50 ||
        !Number.isSafeInteger(pricing.sourceShippingPence) || pricing.sourceShippingPence<0 ||
        pricing.sourceItemPence+pricing.sourceShippingPence>amountPence){
        bucket.missing++;
      }else{
        bucket.knownPence+=pricing.sourceItemPence+pricing.sourceShippingPence;
      }
    }
  }
  return {awaiting,started,review,knownPence:awaiting.knownPence+started.knownPence,
    incomplete:!!(awaiting.missing+started.missing+review),limited:orders.length>=50};
}

// The optional figure is the operator's own scenario for the visible orders.
// Blank, invalid and zero must remain distinct. Convert decimal digits directly.
export function fundingGap(funds:ReturnType<typeof sourcingFunds>,input:string){
  const text=input.trim();
  const match=/^£?([0-9]{1,9}|[1-9]\d{0,2}(?:,\d{3}){1,2})(?:\.(\d{1,2}))?$/.exec(text);
  if(!match)return {invalid:!!text,shortfallPence:null};
  const pence=Number(match[1].replaceAll(',',''))*100+Number((match[2]??'').padEnd(2,'0'));
  const difference=funds.knownPence-pence;
  return {invalid:false,shortfallPence:funds.incomplete&&difference<=0?null:Math.max(0,difference)};
}
