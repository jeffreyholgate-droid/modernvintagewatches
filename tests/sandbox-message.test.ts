import test from 'node:test';
import assert from 'node:assert/strict';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {sandboxMessage} from '../lib/sandbox-message.js';
import OrderMessage from '../pages/OrderMessage.js';
import {checkBusinessProfile} from '../lib/business-profile.js';

const order={
  id:'12345678-abcd-4567-9876-111122223333', createdAt:'2026-05-01T20:11:00Z',
  status:'paid_awaiting_source', currency:'gbp', stripeSessionId:'cs_test_donotexport',
  totalPence:123456, operation:null,
  lines:[
    {itemId:'secret-id',amountPence:120000,sourceUrl:'https://example.test',
      pricing:{sourceItemPence:98765}, title:'Private title\nNew line'},
    {itemId:'secret-id-2',amountPence:3456,title:'<script>alert(1)</script>'},
  ],
  checkoutKey:'test-key', email:'private@example.test', receipt:'InternalToken',
};
function state(state:NonNullable<Parameters<typeof sandboxMessage>[0]['operation']>['state']){
  return {...order,operation:{state,revision:3,updatedAt:'2026-05-02T09:45:00Z',
    refundReason:state==='refund_requested'?'cost_changed' as const:null}};
}
test('sandbox draft displays an order snapshot without exposing provider, supplier or customer fields',()=>{
  const draft=sandboxMessage(order);
  assert.ok(draft);
  assert.match(draft.fileName,/^MVW-12345678ABCD-sandbox-awaiting_source\.txt$/);
  assert.match(draft.message,/^SANDBOX DRAFT · DO NOT SEND/);
  assert.match(draft.message,/Watch 1 · £1,200.00/);
  assert.match(draft.message,/Watch 2 · £34.56/);
  assert.match(draft.message,/Original checkout total · £1,234.56/);
  assert.match(draft.message,/21:11/); // London summer time
  assert.match(draft.message,/Order received · Test payment recorded/);
  assert.match(draft.message,/haven’t yet secured/);
  assert.doesNotMatch(JSON.stringify(draft),/example.test|private|secret|test-key|donotexport|cs_test|98765|script|111122223333|InternalToken/i);
});
test('only confirmed refunds show a refund amount, pending requests and other stages remain distinct',()=>{
  for(const key of ['pending_payment','payment_review','expired']){
    const draft=sandboxMessage({...order,status:key});
    assert.ok(draft);
    assert.doesNotMatch(draft.message,/Payment recorded|refund confirmed/i);
  }
  for(const key of ['awaiting_source','purchase_in_progress','sourced','inspected','dispatched','refund_requested'] as const){
    const draft=sandboxMessage(state(key));
    assert.ok(draft);
    assert.match(draft.message,/Stage recorded/);
    assert.doesNotMatch(draft.message,/Confirmed test refund|cost_changed|Full refund confirmed/);
    assert.ok(draft.fileName.endsWith(key+'.txt'));
  }
  const refund=sandboxMessage(state('refunded'));
  assert.ok(refund);
  assert.match(refund.message,/Confirmed test refund · £1,234.56/);
});
test('missing test sessions, conflicting states and malformed amounts disable the export',()=>{
  for(const bad of [{stripeSessionId:null},{stripeSessionId:'cs_live_block'},{currency:'usd'},
    {totalPence:99},{createdAt:'broken'},{id:'../bad'},{status:'constructor'},{status:'refunded'},
    {operation:undefined},{operation:{state:'unknown'}},{operation:{...state('sourced').operation,revision:0}},
    {operation:{...state('sourced').operation,updatedAt:'2026-05-01T15:00:00Z'}},
    {lines:[]},{lines:[order.lines[0],order.lines[0]],totalPence:240000},
    {lines:[{itemId:'x',amountPence:53.5}],totalPence:53.5},
    {status:'expired',operation:state('refunded').operation}]){
    assert.equal(sandboxMessage({...order,...bad} as Parameters<typeof sandboxMessage>[0]),null);
  }
});
test('download is a local plain-text draft and never includes operator instructions',()=>{
  const input=state('refund_requested'), draft=sandboxMessage(input);
  assert.ok(draft);
  const html=renderToStaticMarkup(createElement(OrderMessage,{order:input}));
  assert.match(html,/download="MVW-12345678ABCD-sandbox-refund_requested.txt"/);
  const data=html.match(/href="data:text\/plain;charset=utf-8,([^"]+)"/);
  assert.ok(data);
  assert.equal(decodeURIComponent(data[1]),draft.message);
  assert.ok(!draft.message.includes(draft.operator));
  assert.equal(html.match(/type="checkbox"/g)?.length,draft.checks.length);
  assert.match(html,/Operator handover/);
  assert.match(html,/Check refund in Stripe/);
  for(const check of draft.checks)assert.ok(!draft.message.includes(check));
  assert.doesNotMatch(html,/mailto:|private@|cs_test|https?:/);
  const invalid=renderToStaticMarkup(createElement(OrderMessage,{order:{...input,stripeSessionId:null}}));
  assert.doesNotMatch(invalid,/download=|href=|type="checkbox"/);
});

test('only recorded refund reasons select outcome copy and the confirmed stage never infers the cause',()=>{
  const input=state('refund_requested');
  for(const refundReason of ['source_unavailable','customer_cancelled','other','cost_changed',null] as const){
    const draft=sandboxMessage({...input,operation:{...input.operation,refundReason}});
    assert.ok(draft);
    assert.match(draft.message,/refund is not yet confirmed/);
    assert.doesNotMatch(draft.message,/Confirmed test refund|cost_changed|source_unavailable|customer_cancelled|supplier|cost change/i);
    assert.equal(draft.message.includes('couldn’t source'),refundReason==='source_unavailable');
    assert.equal(draft.message.includes('recorded your cancellation'),refundReason==='customer_cancelled');
  }
  const closed=sandboxMessage(state('refunded'));
  assert.ok(closed);
  assert.doesNotMatch(closed.message,/couldn’t source|cancellation|refund requested/i);
  assert.match(closed.checks.join(' '),/Do not issue another refund/);
  const sourced=sandboxMessage(state('sourced'));
  assert.ok(sourced);
  assert.match(sourced.message,/Inspection is still to come/);
  assert.match(sourced.checks.join(' '),/only if every watch passes/);
});

test('returning to availability checks cannot present a second order or payment',()=>{
  const first=sandboxMessage(order);
  const resumed=sandboxMessage(state('awaiting_source'));
  assert.ok(first&&resumed);
  assert.match(first.subject,/Order received/);
  assert.doesNotMatch(resumed.message,/Order received|payment recorded|Thank you for your order/i);
  assert.match(resumed.subject,/Availability update/);
  assert.match(resumed.body,/same order/);
  assert.match(resumed.operator,/second payment/);
  assert.notEqual(resumed.fileName,first.fileName);
  assert.match(resumed.message,/Stage recorded/);
});

test('sandbox sender and subject stay consistent with the download without adding a recipient',()=>{
  const profile=checkBusinessProfile({VITE_MVW_SUPPORT_EMAIL:'hello@fixture-shop.uk',
    VITE_MVW_ORDERS_EMAIL:'orders@fixture-shop.uk',VITE_MVW_RETURNS_EMAIL:'returns@fixture-shop.uk'});
  for(const input of [order,{...order,status:'payment_review'},state('awaiting_source'),state('sourced'),
    state('dispatched'),state('refund_requested'),state('refunded')]){
    const draft=sandboxMessage(input);
    assert.ok(draft);
    const refund=input.operation?.state.startsWith('refund');
    assert.equal(draft.route,refund?'returns':'orders');
    assert.match(draft.subject,/ · MVW-12345678ABCD$/);
    assert.doesNotMatch(draft.subject,/[\r\n]/);
    assert.ok(draft.message.includes(draft.subject+'\n'+draft.body));
    const html=renderToStaticMarkup(createElement(OrderMessage,{order:input,profile}));
    assert.ok(html.includes(refund?'returns@fixture-shop.uk':'orders@fixture-shop.uk'));
    assert.ok(!html.includes(refund?'orders@fixture-shop.uk':'returns@fixture-shop.uk'));
    assert.match(html,/No recipient/);
    assert.match(html,/Sending disabled/);
    assert.doesNotMatch(html,/mailto:|<form|private@|cs_test/);
    assert.doesNotMatch(draft.message,/@fixture-shop|secret-id|private@/);
  }
  const missing=renderToStaticMarkup(createElement(OrderMessage,{order,profile:{ordersEmail:null,returnsEmail:null}}));
  assert.match(missing,/No address configured/);
  assert.doesNotMatch(missing,/mailto:|@fixture-shop/);
});
