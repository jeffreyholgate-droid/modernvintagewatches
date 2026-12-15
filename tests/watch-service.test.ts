import test from 'node:test';
import assert from 'node:assert/strict';
import { enquiryHref } from '../pages/WatchService.js';
import { carriageReview } from '../lib/watch-shipping.js';

test('enquiries are a single subject for the configured mailbox and include the reference', () => {
  const url = new URL(enquiryHref('help@fixture-shop.uk', 'A & B\n?bcc=somebody', '01/02#3')!);
  assert.equal(url.protocol, 'mailto:');
  assert.equal(url.pathname, 'help@fixture-shop.uk');
  assert.deepEqual([...url.searchParams.keys()], ['subject']);
  assert.equal(url.searchParams.get('subject'), 'MVW enquiry — A & B ?bcc=somebody · Ref. 01/02#3');
  for (const email of [undefined, null, 'help@example.com', 'x@a.uk?cc=a@b.uk', 'bad\nmail']) {
    assert.equal(enquiryHref(email, 'Watch'), null);
  }
  assert.equal(enquiryHref('help@fixture-shop.uk', '   '), null);
});

test('carriage bands are conservative, handle pence boundaries and never confirm insurance', () => {
  for (const x of [0,-1,undefined,null,NaN,250000.1]) assert.equal(carriageReview(x).band,'unknown');
  for (const [amount,result] of [[1,'standard'],[250000,'standard'],[250001,'review'],[500000,'review'],
    [500001,'alternative'],[718500,'alternative']] as const) assert.equal(carriageReview(amount).band,result);
});
