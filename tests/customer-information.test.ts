import test from 'node:test';
import assert from 'node:assert/strict';
import {createElement} from 'react';
import {MemoryRouter} from 'react-router-dom';
import {renderToStaticMarkup} from 'react-dom/server';
import Ordering, {supportEmail} from '../pages/Ordering.js';
import SellerFooter from '../pages/SellerFooter.js';
import {cancellationNotice,cancellationPreview,printCancellationCopy} from '../pages/CancellationCopy.js';
import {checkBusinessProfile, type BusinessProfile} from '../lib/business-profile.js';
import {NewCollectionContext} from '../lib/new-collection.js';
import {spawnSync} from 'node:child_process';

function screen(url:string, available=true, profile?:BusinessProfile) {
  const value={available,items:[],state:'ready' as const,retry(){}};
  return renderToStaticMarkup(createElement(MemoryRouter, {initialEntries:[url]},
    createElement(NewCollectionContext.Provider,{value},createElement(Ordering,{profile}))));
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

test('the sourcing and delivery estimate covers personal inspection and distinguishes the final postal journey',()=>{
  const html=screen('/ordering');
  assert.match(html,/after you order/);
  assert.match(html,/check availability before checkout and again before buying/);
  assert.match(html,/test checkout never buys a watch/);
  assert.match(html,/owner will personally inspect each watch before dispatch/);
  assert.match(html,/7–10 calendar days from order to delivery/);
  assert.match(html,/can’t guarantee a specific arrival date/);
  assert.match(html,/eligible watches and destinations/);
  assert.match(html,/Royal Mail Special Delivery/);
  assert.match(html,/next working day service applies only to the final journey/);
  assert.doesNotMatch(html,/fully insured|guaranteed delivery|automatically (buy|order)/i);
});

test('returns guidance separates distance cancellation from faulty goods and links to official sources',()=>{
  const html=screen('/ordering?topic=returns');
  assert.match(html,/general UK consumer rights/);
  assert.match(html,/another 14 days/);
  assert.match(html,/proof you sent it/);
  assert.match(html,/30 days/);
  assert.match(html,/www.gov.uk\/accepting-returns-and-giving-refunds/);
});

test('MVW covers tracked change-of-mind returns while preserving statutory remedies and preview restrictions',()=>{
  const html=screen('/ordering?topic=returns');
  assert.match(html,/MVW will pay for tracked return postage, including when you change your mind/);
  assert.match(html,/day after the last item arrives/);
  assert.match(html,/original payment method/);
  assert.match(html,/The form is optional/);
  assert.match(html,/repair or replacement at our expense/);
  assert.match(html,/price reduction or a final right to reject/);
  assert.match(html,/14 days starting on the day we agree/);
  assert.match(html,/MVW offers no additional warranty/);
  assert.match(html,/statutory rights are unaffected/);
  assert.match(html,/Please do not post anything/);
  assert.doesNotMatch(html,/responsible for return postage|fully insured/i);
  assert.match(screen('/ordering?topic=help'),/MVW offers no additional warranty/);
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

test('no links to a closed or empty new collection in the customer guide',()=>{
  for(const topic of ['ordering','returns','help','privacy']){
    assert.doesNotMatch(screen('/ordering?topic='+topic,false),/href="\/new"|stock photographs/);
    assert.match(screen('/ordering?topic='+topic,true),/href="\/new"/);
  }
});

const fixture={
  VITE_MVW_SELLER_TYPE:'sole-trader',
  VITE_MVW_SUPPORT_EMAIL:'help@fixture-shop.uk',
  VITE_MVW_SELLER_NAME:'A & B Fixture',
  VITE_MVW_BUSINESS_ADDRESS:'Fixture House, Sample Town, ZZ1 1ZZ',
  VITE_MVW_RETURNS_ADDRESS:'Fixture Warehouse, Sample Town, ZZ2 2ZZ',
};
test('seller identity, separate return location and privacy mailbox are consistent across routes',()=>{
  const profile=checkBusinessProfile(fixture);
  assert.deepEqual(profile.issues,[]);
  assert.equal(profile.privacy,profile.support);
  assert.equal(profile.ordersEmail,profile.support);
  assert.equal(profile.returnsEmail,profile.support);
  const footer=renderToStaticMarkup(createElement(SellerFooter,{profile}));
  const help=screen('/ordering?topic=help&name=intruder',true,profile);
  for(const html of [footer,help]){
    assert.match(html,/A &amp; B Fixture/);
    assert.match(html,/Fixture House/);
    assert.match(html,/mailto:help@fixture-shop.uk/);
    assert.doesNotMatch(html,/intruder|Warehouse|Registered office/);
  }
  const returns=screen('/ordering?topic=returns',true,profile);
  assert.match(returns,/Fixture Warehouse/);
  assert.match(returns,/do not send a watch/);
  const separate=checkBusinessProfile({...fixture,VITE_MVW_PRIVACY_EMAIL:'privacy@fixture-shop.uk'});
  assert.match(screen('/ordering?topic=privacy',true,separate),/mailto:privacy@fixture-shop.uk/);
  assert.match(screen('/ordering?topic=privacy',true,profile),/mailto:help@fixture-shop.uk/);
  assert.doesNotMatch(help,/order questions|returns and cancellations/);
  assert.doesNotMatch(screen('/ordering?topic=privacy',true,profile),/to handle email/);
});

test('sales help and cancellation copies use only the configured addresses for their roles',()=>{
  const profile=checkBusinessProfile({...fixture,VITE_MVW_ORDERS_EMAIL:'orders@fixture-shop.uk',
    VITE_MVW_RETURNS_EMAIL:'returns@fixture-shop.uk',VITE_MVW_PRIVACY_EMAIL:'privacy@fixture-shop.uk',
    VITE_MVW_EMAIL_PROVIDERS:'Sample Forwarder, Sample Mail'});
  assert.deepEqual(profile.issues,[]);
  const help=screen('/ordering?topic=help&orders=intruder&returns=intruder',true,profile);
  for(const local of ['help','orders','returns','privacy']) assert.ok(help.includes('mailto:'+local+'@fixture-shop.uk'));
  assert.doesNotMatch(help,/intruder/);
  const privacy=screen('/ordering?topic=privacy',true,profile);
  assert.match(privacy,/Sample Forwarder and Sample Mail to handle email/);
  assert.match(privacy,/mailto:privacy@/);
  assert.doesNotMatch(privacy,/orders@|returns@/);
  const page=screen('/ordering?topic=returns',true,profile);
  assert.match(page,/mailto:returns@fixture-shop.uk/);
  const copy=downloadedCopy(profile);
  assert.ok(copy.includes(fixture.VITE_MVW_BUSINESS_ADDRESS));
  assert.match(copy,/returns@fixture-shop.uk/);
  assert.doesNotMatch(copy,/Warehouse|orders@|help@|privacy@/);
  const footer=renderToStaticMarkup(createElement(SellerFooter,{profile}));
  assert.match(footer,/mailto:help@fixture-shop.uk/);
  assert.doesNotMatch(footer,/orders@|returns@/);
});

test('a configured returns mailbox cannot bypass an incomplete seller profile',()=>{
  const profile=checkBusinessProfile({...fixture,VITE_MVW_RETURNS_ADDRESS:'',VITE_MVW_RETURNS_EMAIL:'returns@fixture-shop.uk'});
  assert.equal(cancellationNotice(profile),null);
  for(const topic of ['returns','help']) assert.doesNotMatch(screen('/ordering?topic='+topic,true,profile),/returns@/);
});

test('incomplete or malformed profile withholds identity and return address while retaining safe contacts',()=>{
  const empty=checkBusinessProfile({});
  assert.equal(renderToStaticMarkup(createElement(SellerFooter,{profile:empty})),'');
  for(const overrides of [
    {VITE_MVW_SELLER_TYPE:'unrecognised'}, {VITE_MVW_SELLER_NAME:'<script>'},
    {VITE_MVW_SELLER_NAME:'TBC'}, {VITE_MVW_SELLER_NAME:'Brand\nBrand'},
    {VITE_MVW_BUSINESS_ADDRESS:'Private location'}, {VITE_MVW_RETURNS_ADDRESS:'same'},
    {VITE_MVW_PRIVACY_EMAIL:'a@example.com'}, {VITE_MVW_SUPPORT_EMAIL:'javascript:alert(1)'},
    {VITE_MVW_ORDERS_EMAIL:'orders@fixture-shop.uk?bcc=intruder'}, {VITE_MVW_RETURNS_EMAIL:'returns@fixture-shop.uk\nBcc:intruder'},
    {VITE_MVW_EMAIL_PROVIDERS:'sample@fixture-shop.uk'},
  ]){
    const profile=checkBusinessProfile({...fixture,...overrides});
    assert.deepEqual(profile.issues,Object.keys(overrides));
    assert.equal(profile.seller,null);
    assert.doesNotMatch(screen('/ordering?topic=returns',true,profile),/Fixture Warehouse/);
    assert.doesNotMatch(screen('/ordering?topic=help',true,profile),/Fixture House|javascript:|<script>|intruder/);
    if(!overrides.VITE_MVW_SUPPORT_EMAIL) assert.equal(profile.support,fixture.VITE_MVW_SUPPORT_EMAIL);
  }
});

test('limited company requires registration, jurisdiction and registered office',()=>{
  const company={...fixture,VITE_MVW_SELLER_TYPE:'limited-company'};
  const missing=checkBusinessProfile(company);
  assert.equal(missing.seller,null);
  assert.deepEqual(missing.issues.sort(),['VITE_MVW_COMPANY_NUMBER','VITE_MVW_REGISTERED_IN','VITE_MVW_REGISTERED_OFFICE']);
  const full={...company,VITE_MVW_COMPANY_NUMBER:'SC001234',VITE_MVW_REGISTERED_IN:'Scotland',
    VITE_MVW_REGISTERED_OFFICE:'Fixture Office, Sample Town, ZZ3 3ZZ'};
  const html=renderToStaticMarkup(createElement(SellerFooter,{profile:checkBusinessProfile(full)}));
  assert.match(html,/SC001234/);
  assert.match(html,/Registered in Scotland/);
  assert.match(html,/Fixture Office/);
  for(const number of ['','00000000','COMPANY','<000001>','123']){
    assert.equal(checkBusinessProfile({...full,VITE_MVW_COMPANY_NUMBER:number}).seller,null);
  }
});

test('release check exits nonzero and identifies only field names for missing or malformed values',()=>{
  function run(env:Record<string,string>){
    return spawnSync(process.execPath,['scripts/check-business-profile.mjs'],{env,encoding:'utf8'});
  }
  const failed=run({...fixture,VITE_MVW_SELLER_NAME:'bad@fixture-shop.uk'});
  assert.equal(failed.status,1);
  assert.match(failed.stderr,/VITE_MVW_SELLER_NAME/);
  assert.doesNotMatch(failed.stderr+failed.stdout,/fixture|Sample Town/i);
  const passed=run(fixture);
  assert.equal(passed.status,0);
  assert.doesNotMatch(passed.stderr+passed.stdout,/fixture|Sample Town/i);
});

function downloadedCopy(profile:BusinessProfile){
  const html=screen('/ordering?topic=returns&seller=intruder&email=intruder&order=intruder',false,profile);
  assert.match(html,/For testing only/);
  assert.match(html,/download="MVW-sample-cancellation-form.txt"/);
  assert.match(html,/Print sample/);
  assert.doesNotMatch(html,/intruder|<form|<input|<textarea|contenteditable|type="submit"/i);
  const match=html.match(/href="data:text\/plain;charset=utf-8,([^"]+)"/);
  assert.ok(match);
  const copy=decodeURIComponent(match[1].replaceAll('&#x27;',"'"));
  assert.equal(copy,cancellationPreview(profile));
  assert.match(copy,/FOR TESTING ONLY/);
  assert.match(copy,/Do not send/);
  assert.match(copy,/or post a watch/);
  return copy;
}

test('sole trader support contact works while missing addresses keep cancellation samples anonymous',()=>{
  const profile=checkBusinessProfile({VITE_MVW_SELLER_TYPE:'sole-trader',VITE_MVW_SUPPORT_EMAIL:fixture.VITE_MVW_SUPPORT_EMAIL});
  assert.deepEqual(profile.issues,['VITE_MVW_SELLER_NAME','VITE_MVW_BUSINESS_ADDRESS','VITE_MVW_RETURNS_ADDRESS']);
  assert.match(screen('/ordering?topic=help',false,profile),/mailto:help@fixture-shop.uk/);
  assert.match(screen('/ordering?topic=privacy',false,profile),/mailto:help@fixture-shop.uk/);
  const returns=screen('/ordering?topic=returns',false,profile);
  assert.match(returns,/href="\/ordering\?topic=help"[^>]*>contact MVW/);
  assert.doesNotMatch(returns,/Returns address|Registered office|mailto:/);
  assert.doesNotMatch(downloadedCopy(profile),/@|ZZ1|ZZ2/);
});

test('incomplete profile only offers a clearly labelled cancellation rehearsal without a recipient',()=>{
  for(const profile of [checkBusinessProfile({}),checkBusinessProfile({...fixture,VITE_MVW_SELLER_NAME:''})]){
    assert.equal(cancellationNotice(profile),null);
    assert.doesNotMatch(screen('/ordering?topic=returns',false,profile),/mailto:/);
    const copy=downloadedCopy(profile);
    assert.match(copy,/contact details are unavailable/);
    assert.doesNotMatch(copy,/Fixture|intruder|@/i);
  }
});

test('cancellation notice uses the complete public business contact, separate from physical returns and privacy',()=>{
  const profile=checkBusinessProfile({...fixture,VITE_MVW_PRIVACY_EMAIL:'privacy@fixture-shop.uk'});
  const notice=cancellationNotice(profile);
  assert.ok(notice);
  for(const value of [fixture.VITE_MVW_SELLER_NAME,fixture.VITE_MVW_BUSINESS_ADDRESS,fixture.VITE_MVW_SUPPORT_EMAIL,
    'cancel the contract','Watch description','Date ordered or date received','Full name','Postal address',
    'signature(s) for paper copies only','Date of this notice']) assert.ok(notice.includes(value),value);
  assert.doesNotMatch(notice,/Warehouse|privacy@|intruder|customer id|card details/i);
  assert.ok(downloadedCopy(profile).endsWith(notice));
});

test('print copy matches the downloaded sample and removes temporary print layout on completion or failure',()=>{
  const profile=checkBusinessProfile({});
  for(const fail of [false,true]){
    const classes=new Set<string>();
    let afterprint:(()=>void)|undefined;
    let sheet:any;
    let printed='';
    const browser={
      document:{
        createElement:(tag:string)=>({tag,remove(){sheet=null}}),
        body:{classList:{add:(name:string)=>classes.add(name),remove:(name:string)=>classes.delete(name)},append:(node:any)=>{sheet=node}},
      },
      addEventListener(event:string,handler:()=>void){if(event==='afterprint')afterprint=handler},
      removeEventListener(event:string){if(event==='afterprint')afterprint=undefined},
      print(){
        if(sheet.tag==='pre' && sheet.className==='hidden' && classes.has('printing-mvw-cancellation')) printed=sheet.textContent;
        if(fail) throw new Error('Printing unavailable');
        afterprint?.();
      },
    };
    assert.equal(printCancellationCopy(profile,browser as unknown as Window),!fail);
    assert.equal(printed,cancellationPreview(profile));
    assert.equal(sheet,null);
    assert.equal(afterprint,undefined);
    assert.equal(classes.size,0);
  }
});
