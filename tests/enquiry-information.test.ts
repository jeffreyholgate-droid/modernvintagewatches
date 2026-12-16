import test from 'node:test';
import assert from 'node:assert/strict';
import {createElement} from 'react';
import {MemoryRouter} from 'react-router-dom';
import {renderToStaticMarkup} from 'react-dom/server';
import {checkBusinessProfile,enquiryBuildFields} from '../lib/business-profile.js';
import {NewCollectionContext} from '../lib/new-collection.js';
import {EnquiryGuide} from '../pages/Ordering.js';
import {WatchEnquiry} from '../pages/WatchService.js';

const support='help@fixture-shop.uk';
const contact=checkBusinessProfile({VITE_MVW_SUPPORT_EMAIL:support});
const identity={
  VITE_MVW_SUPPORT_EMAIL:support,VITE_MVW_SELLER_TYPE:'sole-trader',
  VITE_MVW_SELLER_NAME:'Fixture & Watches',VITE_MVW_BUSINESS_ADDRESS:'Fixture House, Sample Town, ZZ1 1ZZ',
};
test('an enquiry release needs no returns address and cannot bundle unrelated settings',()=>{
  const filtered=enquiryBuildFields({...identity,VITE_MVW_RETURNS_ADDRESS:'Separate Personal Address, ZZ2 2ZZ',
    VITE_MVW_ORDERS_EMAIL:'orders@fixture-shop.uk',VITE_MVW_RETURNS_EMAIL:'returns@fixture-shop.uk',
    VITE_MVW_REGISTERED_OFFICE:'Unrelated Office, ZZ1 1ZZ',VITE_OTHER_PRIVATE_DATA:'sensitive'},true);
  assert.doesNotMatch(JSON.stringify(filtered),/RETURNS_ADDRESS|ORDERS_EMAIL|RETURNS_EMAIL|orders@|returns@|Separate Personal|Unrelated Office|sensitive/);
  const profile=checkBusinessProfile(filtered,'enquiries');
  assert.deepEqual(profile.issues,[]);
  assert.equal(profile.ordersEmail,null);
  assert.equal(profile.returnsEmail,null);
  assert.equal(profile.seller?.returns,null);
  assert.equal(profile.seller?.address,identity.VITE_MVW_BUSINESS_ADDRESS);
  assert.equal(checkBusinessProfile(filtered).seller,null);
  assert.match(guide('help',true,profile),/Fixture &amp; Watches/);
});

test('the enquiry notice distinguishes forwarding and optional replies without exposing a destination',()=>{
  const notice=(names:string)=>guide('privacy',true,checkBusinessProfile({
    ...identity,VITE_MVW_EMAIL_PROVIDERS:names,
  },'enquiries'));
  const incoming=notice('Forward Email, Google');
  assert.match(incoming,/href="https:\/\/forwardemail\.net\/en\/privacy"/);
  assert.match(incoming,/business mailbox, hosted by Google/);
  assert.doesNotMatch(incoming,/mailjet|@gmail\.com/i);
  const replies=notice('Mailjet, Google, Forward Email');
  assert.match(replies,/href="https:\/\/www\.mailjet\.com\/legal\/privacy-policy\/"/);
  assert.match(replies,/to send individual replies/);
  assert.doesNotMatch(replies,/@gmail\.com|orders@|returns@|<form/i);
  const other=notice('Forward Email, Google, Additional Mailbox');
  assert.match(other,/Additional Mailbox/);
  assert.doesNotMatch(other,/routes your message|mailjet/i);
});

test('custom mail processing names are explicit, plain text and separate from forwarding destinations',()=>{
  const input={...identity,VITE_MVW_EMAIL_PROVIDERS:'Sample & Co, Google'};
  const fields=enquiryBuildFields(input,true);
  const profile=checkBusinessProfile(fields,'enquiries');
  assert.deepEqual(profile.emailProviders,['Sample & Co','Google']);
  const privacy=guide('privacy',true,profile);
  assert.match(privacy,/Sample &amp; Co and Google to handle email/);
  assert.match(privacy,/policies.google.com\/privacy\/frameworks/);
  assert.doesNotMatch(privacy,/mailbox is hosted by|@gmail.com/);
  const other=checkBusinessProfile({...input,VITE_MVW_EMAIL_PROVIDERS:'Sample Mail'},'enquiries');
  assert.doesNotMatch(guide('privacy',true,other),/policies.google.com/);
  for(const value of ['<b>Mail</b>','https://foo.uk','www.foo.uk','abc@foo.uk','Inbox\nMail','Name,,Mail','TBC',' ','a'.repeat(81)]){
    const invalid={VITE_MVW_SUPPORT_EMAIL:support,VITE_MVW_EMAIL_PROVIDERS:value};
    assert.throws(()=>enquiryBuildFields(invalid),/VITE_MVW_EMAIL_PROVIDERS/);
    assert.throws(()=>enquiryBuildFields({...identity,...invalid},true),/VITE_MVW_EMAIL_PROVIDERS/);
  }
});

test('a missing identity is allowed for private review only, invalid fields always block the build',()=>{
  const preview={VITE_MVW_SUPPORT_EMAIL:support,VITE_MVW_SELLER_TYPE:'sole-trader'};
  assert.equal(enquiryBuildFields(preview).VITE_MVW_SELLER_NAME,'');
  assert.throws(()=>enquiryBuildFields(preview,true),/VITE_MVW_SELLER_NAME/);
  for(const input of [
    {...preview,VITE_MVW_SELLER_NAME:'Seller'},
    {...preview,VITE_MVW_BUSINESS_ADDRESS:'missing postcode'},
    {...preview,VITE_MVW_PRIVACY_EMAIL:'bad'},
    {...preview,VITE_MVW_SELLER_TYPE:'unknown'},
    {...identity,VITE_MVW_SELLER_TYPE:'limited-company'},
  ])assert.throws(()=>enquiryBuildFields(input),/Invalid or incomplete/);
});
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
  assert.match(privacy,/photographs and fonts/);
  assert.doesNotMatch(privacy,/Cloudflare/);
  assert.match(privacy,/ico.org.uk/);
  assert.doesNotMatch(privacy,/mailto:help@|Gmail|mailbox is hosted by/);
  const unset=checkBusinessProfile({VITE_MVW_SUPPORT_EMAIL:'bad?cc=intruder'});
  assert.doesNotMatch(guide('help',true,unset),/mailto:|intruder/);
  assert.match(guide('help',true,unset),/enquiries are currently unavailable/);
  assert.doesNotMatch(guide('help',true,unset),/Copy email address/);
  assert.match(guide('help'),/<button type="button"[^>]*>Copy email address<\/button>/);
  assert.match(guide('help'),/role="status"/);
});

test('enquiry privacy identifies the trader without disclosing a separate returns location',()=>{
  const profile=checkBusinessProfile({...identity,VITE_MVW_SUPPORT_EMAIL:'fixture@gmail.com',
    VITE_MVW_RETURNS_ADDRESS:'Private Warehouse, Sample Town, ZZ1 2ZZ'},'enquiries');
  const privacy=guide('privacy',true,profile);
  for(const term of ['Fixture &amp; Watches','Fixture House','legitimate interest','agreed follow-up',
    'outside the UK','vercel.com/legal/privacy-notice','policies.google.com/privacy/frameworks',
    'object to processing','portable copy','mailto:fixture@gmail.com']) assert.ok(privacy.includes(term),term);
  assert.doesNotMatch(privacy,/Private Warehouse|ZZ1 2ZZ/);
});

test('watch enquiries preserve the reference, display a copyable address and never submit a form',()=>{
  const render=(address:string|null)=>renderToStaticMarkup(createElement(MemoryRouter,{},
    createElement(WatchEnquiry,{address,model:'A & B',reference:'01/02#3'})));
  const html=render(support);
  const url=new URL(html.match(/href="(mailto:[^"]+)"/)![1]);
  assert.equal(url.pathname,support);
  assert.deepEqual([...url.searchParams],[['subject','MVW enquiry — A & B · Ref. 01/02#3']]);
  assert.match(html,/>help@fixture-shop.uk</);
  assert.match(html,/<button type="button"[^>]*>Copy email address<\/button>/);
  assert.match(html,/role="status"/);
  assert.match(html,/href="\/ordering\?topic=privacy"/);
  assert.doesNotMatch(html,/preview|checkout|refund|delivery|<form|<input|<textarea/i);
  for(const address of [null,'bad?bcc=intruder']){
    assert.doesNotMatch(render(address),/mailto:|intruder|Enquire about this watch|Copy email address/);
  }
});
