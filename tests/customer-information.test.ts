import test from 'node:test';
import assert from 'node:assert/strict';
import {createElement} from 'react';
import {MemoryRouter} from 'react-router-dom';
import {renderToStaticMarkup} from 'react-dom/server';
import Ordering, {supportEmail} from '../pages/Ordering.js';

function screen(url:string) {
  return renderToStaticMarkup(createElement(MemoryRouter, {initialEntries:[url]}, createElement(Ordering)));
}

test('ordering identifies stock imagery, sourcing risk, UK delivery and test-only checkout',()=>{
  const page = screen('/ordering');
  assert.match(page,/stock photographs/);
  assert.match(page,/eBay/);
  assert.match(page,/won’t reserve/);
  assert.match(page,/include UK delivery/);
  assert.match(page,/Orders are closed/);
  assert.match(page,/test details only/);
  for(const topic of ['privacy','help','returns']) assert.ok(page.includes('/ordering?topic='+topic));
  assert.equal(screen('/ordering?topic=missing'),page);
});

test('returns guidance separates distance cancellation from faulty goods and links to official sources',()=>{
  const html=screen('/ordering?topic=returns');
  assert.match(html,/general UK consumer rights/);
  assert.match(html,/another 14 days/);
  assert.match(html,/proof you sent it/);
  assert.match(html,/30 days/);
  assert.match(html,/www.gov.uk\/accepting-returns-and-giving-refunds/);
});

test('help and privacy explain test payments, data storage and how to get support',()=>{
  const privacy = screen('/ordering?topic=privacy');
  assert.match(privacy,/session storage/);
  assert.match(privacy,/Stripe/);
  assert.match(privacy,/Supabase/);
  assert.match(privacy,/ico.org.uk/);
  const help=screen('/ordering?topic=help&email=intruder%40example.com');
  assert.match(help,/Resume last checkout/);
  assert.match(help,/Check payment again/);
  assert.match(help,/Never enter a real card/);
  assert.doesNotMatch(help,/mailto:|intruder/);
  for (const html of [privacy,help]) assert.equal((html.match(/aria-current="page"/g)||[]).length,1);
});

test('public contact must be one mailbox without headers, URLs or example domains',()=>{
  assert.equal(supportEmail(' help+preview@shop.mvwatch.uk '),'help+preview@shop.mvwatch.uk');
  for (const input of [null,42,'','owner','a@example.com','x@test.invalid','a@foo..co.uk','a@b.uk?body=x',
    'a@b.uk\r\nBcc:b@b.uk','a@b.uk,box@c.uk','javascript:alert(1)','a%0a@b.uk']) {
    assert.equal(supportEmail(input),null);
  }
});
