import test from 'node:test';
import assert from 'node:assert/strict';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {fundingGap,sourcingFunds,type FundingOrder} from '../lib/sourcing-funds.js';
import SourcingFunds from '../pages/SourcingFunds.js';

function line(item:number,shipping=0){
  return {amountPence:150000,pricing:{sourceItemPence:item,sourceShippingPence:shipping,retailPricePence:150000,
    costBasisPence:item+shipping+5000,deliveryAllowancePence:5000,estimatedFeePence:5400}};
}
const paid:FundingOrder={status:'paid_awaiting_source',operation:null,currency:'gbp',
  stripeSessionId:'cs_test_private',lines:[line(90000,1595),line(100000,0)]};
const started={...paid,operation:{state:'purchase_in_progress'},lines:[line(83500,10)]};
const html=(orders:FundingOrder[])=>renderToStaticMarkup(createElement(SourcingFunds,{orders}));

test('counts each open watch once, including inbound postage and excluding markup, fees and outbound delivery',()=>{
  const funds=sourcingFunds([paid,started,{...paid,operation:{state:'awaiting_source'},lines:[line(55999)]}]);
  assert.deepEqual(funds.awaiting,{orders:2,watches:3,knownPence:247594,missing:0});
  assert.deepEqual(funds.started,{orders:1,watches:1,knownPence:83510,missing:0});
  assert.equal(funds.knownPence,331104);
  assert.equal(funds.incomplete,false);
});

test('never counts pending, expired, cancelled, refunded, held, disputed or already sourced orders',()=>{
  const excluded=[
    ...['pending_payment','expired','payment_review','cancelled','disputed'].map(status=>({...paid,status})),
    ...['refund_requested','refunded','sourced','inspected','dispatched','cancelled'].map(state=>({...paid,operation:{state}})),
  ];
  const funds=sourcingFunds(excluded);
  assert.equal(funds.knownPence,0);
  assert.equal(funds.awaiting.orders+funds.started.orders,0);
  assert.match(html(excluded),/No outstanding sourcing/);
  assert.doesNotMatch(html(excluded),/<input|Shortfall at saved prices/);
});

test('legacy or invalid lines leave a lower bound, never an inferred price or a false zero shortfall',()=>{
  const someMissing={...paid,lines:[line(60000,99),{amountPence:99000,pricing:null},
    {amountPence:99000},line(5),line(70000,-1),line(70000,0.1),line(170000),{...line(70000),amountPence:120000}]};
  const funds=sourcingFunds([someMissing]);
  assert.equal(funds.awaiting.missing,7);
  assert.equal(funds.knownPence,60099);
  assert.equal(funds.incomplete,true);
  assert.equal(fundingGap(funds,'500').shortfallPence,10099);
  assert.equal(fundingGap(funds,'600.99').shortfallPence,null);
  assert.equal(fundingGap(funds,'700').shortfallPence,null);
  assert.match(html([someMissing]),/At least £600.99/);
  assert.match(html([someMissing]),/7 watches need a cost check/);
  assert.match(html([{...started,lines:[{amountPence:88000}]}]),/Full cost unknown/);
});

test('cash starts unknown, explicit zero counts as zero and calculations use integer pence',()=>{
  const funds=sourcingFunds([paid,started]);
  assert.deepEqual(fundingGap(funds,''),{invalid:false,shortfallPence:null});
  for(const text of ['-100','£','0,10','100.001','1e5','Infinity','£1,00','12.3.4','9'.repeat(28)]){
    assert.deepEqual(fundingGap(funds,text),{invalid:true,shortfallPence:null});
  }
  assert.equal(fundingGap(funds,'0').shortfallPence,275105);
  assert.equal(fundingGap(funds,'£2,751.04').shortfallPence,1);
  assert.equal(fundingGap(funds,'2751.05').shortfallPence,0);
  assert.equal(fundingGap(funds,'2751.1').shortfallPence,0);
});

test('only verified test record shapes are counted and the admin panel states the window and limits',()=>{
  const attention=[{...paid,currency:'eur'},{...paid,stripeSessionId:'cs_live_ignored'},
    {...paid,stripeSessionId:null},{...paid,operation:{state:'unrecognised'}},{...paid,lines:[]}];
  assert.equal(sourcingFunds(attention).review,5);
  assert.equal(sourcingFunds(attention).knownPence,0);
  const panel=html([...attention,paid,started,...Array(43).fill({...paid,status:'expired'})]);
  assert.match(panel,/Sandbox history/);
  assert.match(panel,/latest 50 orders/);
  assert.match(panel,/Shortfall unknown/);
  assert.match(panel,/Exclude pending payments/);
  assert.match(panel,/cannot verify available funds/);
  assert.doesNotMatch(panel,/cs_test|cs_live|checkbox|<button|<form|authorised to buy/);
});
