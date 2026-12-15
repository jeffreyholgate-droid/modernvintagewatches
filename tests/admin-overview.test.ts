import test from 'node:test';
import assert from 'node:assert/strict';
import { Category, PublishState } from '../types.js';
import { DEFAULT_PRICING_POLICY, pricingForItem } from '../api/_lib/pricing.js';
import { inventorySummary, orderSummary, quoteScenario, retailSummary } from '../lib/admin-overview.js';
import type { RetailQueue } from '../server/retailers/types.js';

const settings = { marginPercent: { WATCH: 20, HANDBAG: 20, JEWELLERY: 20 }, pricingPolicy: DEFAULT_PRICING_POLICY };

test('operational workload excludes pending payment and closed orders and flags missing checkout links', () => {
  const paid = { status: 'paid_awaiting_source', operation: null, stripeSessionId: 'sandbox' };
  const pending = { ...paid, status: 'pending_payment' };
  assert.deepEqual(orderSummary([
    paid, { ...paid, operation: { state: 'purchase_in_progress' } }, { ...paid, operation: { state: 'sourced' } },
    { ...paid, operation: { state: 'inspected' } }, { ...paid, operation: { state: 'refund_requested' } },
    { ...paid, operation: { state: 'refunded' } }, { ...paid, operation: { state: 'dispatched' } },
    pending, { ...pending, stripeSessionId: null }, { ...paid, status: 'expired' },
    { ...paid, status: 'payment_review' }, { ...paid, status: 'unknown' },
  ]), { sourcing:2, inspection:1, dispatch:1, refunds:1, review:2, pending:1, unknown:1, closed:3, open:8 });
});

test('pre-owned numbers cover active watches only and keep blocked, missing and reserved prices separate', () => {
  const base = { id:'1', category:Category.WATCH, status:'ACTIVE', publishStatus:PublishState.DRAFT,
    titleRaw:'Watch', priceGbp:900, shippingGbp:10 };
  const priced = { ...base, pricing: pricingForItem(base,settings) };
  const summary = inventorySummary([base, { ...priced, id:'2', publishStatus: PublishState.PUBLISHED },
    { ...priced, status:'RESERVED' }, { ...priced, status:'SOLD' }, { ...priced, category:Category.HANDBAG },
    { ...priced, photoSelection: { decision:'hold', sourceUrl:null, note:'', version:'v1' } }]);
  assert.equal(summary.active,3);
  assert.equal(summary.published,1);
  assert.equal(summary.drafts,2);
  assert.equal(summary.unpriced,1);
  assert.equal(summary.reserved,1);
  assert.deepEqual(summary.candidates.map(o=>o.id), ['used-2']);
  const scenario = quoteScenario(summary.candidates[0], settings, '', '');
  assert.equal(scenario.quote?.sourceShippingPence,1000);
  assert.equal(scenario.contribution,priced.pricing.estimatedContributionPence);
});

test('offers due at 12h remain eligible, stale, hidden or missing offers cannot support a forecast', () => {
  const now = Date.parse('2026-12-15T12:00:00Z');
  const at = (hours:number) => new Date(now - hours * 3600000).toISOString();
  const queue:RetailQueue = { sources: [{id:'a',name:'A',mode:'scan',checkedAt:at(12)},
    {id:'b',name:'B',mode:'scan',checkedAt:at(2),complete:false},{id:'c',name:'C',mode:'import'}],
    offers:[0,12,24,1,2].map((age,i)=>({
      id:String(i),channel:'manual',retailer:'Fixture',url:'https://example.org/a',title:'Watch',
      condition:'new',inStock:true,passesMargin:true,checkedAt:at(age),pricePence:414000,rrpPence:696000,
      rrpEvidence:'UK list',retailPricePence:524000,priority:true,stale:i===3,
    })) };
  assert.equal(retailSummary(queue,now).selected,null);
  queue.newPreview = {revision:'a', selections:[0,1,2,3,4,5].map(i=>({brand:'Model',model:'Watch',
    reference:'Ref'+i,note:'Example only',offerId:String(i),shown:i!==4}))};
  const result = retailSummary(queue,now);
  assert.equal(result.selected,6);
  assert.equal(result.hidden,4);
  assert.equal(result.priority,2);
  assert.deepEqual(result.recheck,['Ref1','Ref2','Ref3','Ref4','Ref5']);
  assert.deepEqual(result.due,['A','B']);
  assert.equal(result.candidates.length,2);
});

test('scenario uses the shop calculator, tests the RRP rule and preserves the original price', () => {
  const c = {id:'new',title:'Watch',sourceGbp:4140,postageGbp:0,retailPence:524000,rrpPence:696000};
  assert.equal(quoteScenario(c,settings,'','').contribution,86640);
  assert.equal(quoteScenario(c,settings,'900.50','20').contribution,-3410);
  assert.equal(quoteScenario(c,settings,'','30').clearsDiscount,false);
  assert.equal(quoteScenario(c,settings,'0','20').clearsDiscount,true);
  assert.equal(quoteScenario(c,settings,'-5','').error,'inputs');
  assert.equal(quoteScenario(c,settings,'','1.5').error,'inputs');
  assert.equal(quoteScenario({...c,retailPence:1},settings,'','').error,'changed');
  assert.equal(c.retailPence,524000);
  assert.equal(settings.marginPercent.WATCH,20);
});
