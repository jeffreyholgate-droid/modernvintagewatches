import test from 'node:test';
import assert from 'node:assert/strict';
import {createElement} from 'react';
import {MemoryRouter} from 'react-router-dom';
import {renderToStaticMarkup} from 'react-dom/server';
import {checkBusinessProfile} from '../lib/business-profile.js';
import {NewCollectionContext} from '../lib/new-collection.js';
import {EnquiryGuide} from '../pages/Ordering.js';
import {WatchEnquiry} from '../pages/WatchService.js';

const support='help@fixture-shop.uk';
const contact=checkBusinessProfile({VITE_MVW_SUPPORT_EMAIL:support});
function guide(topic='',available=true,profile=contact) {
  const route='/ordering?topic='+topic+'&email=intruder&seller=intruder';
  const value={available,items:[],state:'ready' as const,retry(){}};
  return renderToStaticMarkup(createElement(MemoryRouter,{initialEntries:[route]},
    createElement(NewCollectionContext.Provider,{value},
      createElement(EnquiryGuide,{profile}))));
}

test('enquiry pages keep old returns links safe and exclude checkout and seller placeholders',()=>{
  for(const topic of ['','ordering','returns','help','privacy','unknown']){
    const page=guide(topic);
    assert.match(page,/mailto:help@fixture-shop\.uk/);
    assert.match(page,/href="\/ordering\?topic=privacy"/);
    assert.match(page,/href="\/ordering\?topic=help"/);
    assert.doesNotMatch(page,/intruder|preview|sandbox|checkout|Stripe|refund|cancellation|delivery|topic=returns|trading name|business address|<form|<input|<textarea/i);
    assert.equal(page.match(/aria-current="page"/g)?.length,1);
  }
  assert.equal(guide('returns'),guide(''));
  assert.equal(guide('unknown'),guide(''));
  assert.match(guide(),/don’t accept orders or payments/);
  assert.match(guide(),/Stock photographs/);
  assert.doesNotMatch(guide('ordering',false),/Stock photographs|href="\/new"/);
});

test('privacy describes email and page requests and respects a separate privacy contact',()=>{
  const profile=checkBusinessProfile({VITE_MVW_SUPPORT_EMAIL:support,VITE_MVW_PRIVACY_EMAIL:'privacy@fixture-shop.uk'});
  const privacy=guide('privacy',true,profile);
  assert.match(privacy,/mailto:privacy@fixture-shop\.uk/);
  assert.match(privacy,/draft in your email app/);
  assert.match(privacy,/IP address/);
  assert.match(privacy,/ico.org.uk/);
  assert.doesNotMatch(privacy,/mailto:help@|Gmail|mailbox is hosted by/);
  const unset=checkBusinessProfile({VITE_MVW_SUPPORT_EMAIL:'bad?cc=intruder'});
  assert.doesNotMatch(guide('help',true,unset),/mailto:|intruder/);
  assert.match(guide('help',true,unset),/enquiries are currently unavailable/);
});

test('watch enquiries preserve the reference, display a copyable address and never submit a form',()=>{
  const render=(address:string|null)=>renderToStaticMarkup(createElement(MemoryRouter,{},
    createElement(WatchEnquiry,{address,model:'A & B',reference:'01/02#3'})));
  const html=render(support);
  const url=new URL(html.match(/href="(mailto:[^"]+)"/)![1]);
  assert.equal(url.pathname,support);
  assert.deepEqual([...url.searchParams],[['subject','MVW enquiry — A & B · Ref. 01/02#3']]);
  assert.match(html,/>help@fixture-shop.uk</);
  assert.match(html,/href="\/ordering\?topic=privacy"/);
  assert.doesNotMatch(html,/preview|checkout|refund|delivery|<form|<input|<textarea/i);
  for(const address of [null,'bad?bcc=intruder']){
    assert.doesNotMatch(render(address),/mailto:|intruder|Enquire about this watch/);
  }
});
