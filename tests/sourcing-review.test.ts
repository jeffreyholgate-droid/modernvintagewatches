import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Category } from '../types.js';
import { reviewOffer, sourcingCheck } from '../api/_lib/sourcing-review.js';
import type { OrderLine } from '../api/_lib/orders.js';

const saved = {id:'w1',ebayItemId:'v1|123|0',url:'https://www.ebay.co.uk/itm/123',category: Category.WATCH,
  titleRaw:'Listing A',sellerName:'Sample seller',imageUrls:['one','two'],priceGbp:100,shippingGbp:5};
const line = {itemId:saved.id,ebayItemId:saved.ebayItemId,sourceUrl:saved.url,amountPence:20000,title:'Watch',
  pricing:{sourceItemPence:10000,sourceShippingPence:500}} as OrderLine;
const policy = {sellerMinFeedback:98.5,sellerMinScore:150};
const live = {...saved,sellerFeedbackPercent:98.5,sellerFeedbackScore:150};
const evidence = {policy,snapshot:async()=>saved,live:async()=>live};
test('sourcing requires fresh, matching information for every watch', async()=>{
  const check=await reviewOffer(line,evidence);
  assert.equal(check.status,'available');
  if (check.status==='available') assert.equal(check.match,'matched');
  assert.equal(await sourcingCheck([line],evidence),null);
  for (const change of [{titleRaw:'Different'},{sellerName:'Another'},{imageUrls:['two','one']},{ebayItemId:'v1|456|0'}]) {
    assert.equal(await sourcingCheck([line],{...evidence,live:async()=>({...live,...change})}),'SOURCE_LISTING_CHANGED');
  }
  assert.equal(await sourcingCheck([line,{...line,itemId:'other'}],evidence),'SOURCE_LISTING_CHANGED');
});
test('a changed item price or shipping blocks sourcing even if the sum is identical', async()=>{
  for (const change of [{priceGbp:99,shippingGbp:6},{priceGbp:101},{shippingGbp:0},{priceGbp:100.001}]) {
    assert.equal(await sourcingCheck([line],{...evidence,live:async()=>({...live,...change})}),'SOURCE_COST_CHANGED');
  }
});
test('a seller falling below the current limits after payment blocks sourcing without marking stock sold', async()=>{
  for (const change of [{sellerFeedbackPercent:98.4},{sellerFeedbackScore:149},{sellerFeedbackScore:NaN}]) {
    const latest={...evidence,live:async()=>({...live,...change})};
    const review=await reviewOffer(line,latest);
    assert.equal(review.status,'available');
    if (review.status==='available') assert.equal(review.match,'unverified');
    assert.equal(await sourcingCheck([line],latest),'SOURCE_UNVERIFIED');
  }
  assert.equal(await sourcingCheck([line],{...evidence,policy:{...policy,sellerMinScore:151}}),'SOURCE_UNVERIFIED');
});
test('incomplete, withdrawn and uncertain offers cannot start sourcing', async()=>{
  assert.equal(await sourcingCheck([],evidence),'SOURCE_UNVERIFIED');
  assert.equal(await sourcingCheck([{...line,pricing:null}],evidence),'SOURCE_UNVERIFIED');
  assert.equal(await sourcingCheck([line],{...evidence,snapshot:async()=>null}),'SOURCE_UNVERIFIED');
  assert.equal(await sourcingCheck([line],{...evidence,live:async()=>null}),'SOURCE_UNAVAILABLE');
  assert.equal(await sourcingCheck([line],{...evidence,live:async()=>{throw Error('supplier timeout')}}),'SOURCE_UNVERIFIED');
});
