import test from 'node:test';
import assert from 'node:assert/strict';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {sandboxMessage} from '../lib/sandbox-message.js';
import OrderMessage from '../pages/OrderMessage.js';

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
  return {...order,operation:{state,revision:3,updatedAt:'2026-05-02T09:45:00Z',refundReason:'cost_changed'}};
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
  assert.doesNotMatch(html,/mailto:|private@|cs_test|https?:/);
  const invalid=renderToStaticMarkup(createElement(OrderMessage,{order:{...input,stripeSessionId:null}}));
  assert.doesNotMatch(invalid,/download=|href=/);
});
