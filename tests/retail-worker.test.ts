import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {runRetailWorker} from '../scripts/retail-worker.mjs';
import {directory} from '../server/retailers/directory.js';
import {refreshIntervalMs} from '../server/retailers/policy.js';

const origin='https://mvw-studio-preview.vercel.app';
const login=origin+'/api/auth/login',queue=origin+'/api/jobs/ingest?channel=retail';
const env={MVW_PREVIEW_USER:'private-test-password',MVW_PREVIEW_PASS:'private-test-code'};
const token='header.payload.signature';
const stamp=Date.parse('2026-12-15T03:00:00Z');
const iso=(age=0)=>new Date(stamp-age).toISOString();
const now=()=>stamp;
const good={id:'watcho',mode:'scan',complete:true,checkedAt:iso(),checked:14,accepted:6};
const due={...good,checkedAt:iso(refreshIntervalMs)};
const manual={id:'manual',mode:'scan'};
const upload={id:'ernest-jones',mode:'import'};
const initial=(sources:object[]=[due])=>({
  sources,offers:[{id:'visible',checkedAt:iso(),pricePence:234590,url:'https://private-source.invalid/secret-link',stale:false}],
  newPreview:{revision:'revision',selections:[{offerId:'visible',shown:true}]},
});
const json=(payload:unknown,status=200)=>new Response(JSON.stringify(payload),{status,headers:{'Content-Type':'application/json'}});
const config={env,now};
const simulated=(...responses:Response[])=>{
  const calls:Array<{url:string;init:RequestInit}>=[];
  const request=async(url:string,init:RequestInit)=>{
    calls.push({url,init});
    const next=responses.shift();
    if(!next)throw Error('Unexpected request');
    return next;
  };
  return {calls,request};
};

test('help and invalid CLI arguments do not require credentials or access the network',()=>{
  const cli=(...args:string[])=>spawnSync(process.execPath,['scripts/retail-worker.mjs',...args],{encoding:'utf8',env:{}});
  const help=cli('--help');
  assert.equal(help.status,0);
  assert.match(help.stdout,/--status/);
  const bad=cli('--url','https://outside.invalid');
  assert.equal(bad.status,2);
  assert.doesNotMatch(bad.stderr,/outside/);
  const absent=cli();
  assert.equal(absent.status,2);
  assert.equal(JSON.parse(absent.stdout).error,'configuration');
});

test('worker fails closed without preview-only credentials, valid login or explicit preview release',async()=>{
  for(const overrides of [{MVW_PREVIEW_USER:''},{MVW_PREVIEW_PASS:'a\nb'},{NODE_TLS_REJECT_UNAUTHORIZED:'0'}]){
    const fake=simulated();
    assert.equal((await runRetailWorker({...config,env:{...env,...overrides},request:fake.request})).error,'configuration');
    assert.equal(fake.calls.length,0);
  }
  for(const [response,error] of [[json({},401),'access_denied'],[json({token:'bad'}),'invalid_login'],
    [new Response('<html>failed</html>'),'invalid_response'],[json({token:'x'.repeat(17000)}),'response_too_large']] as const){
    const fake=simulated(response);
    assert.equal((await runRetailWorker({...config,request:fake.request})).error,error);
    assert.equal(fake.calls.length,1);
  }
  const invalid=[{...initial(),newPreview:undefined},initial([{...due,id:'bogus'}]),initial([due,due])];
  for(const q of invalid){
    const fake=simulated(json({token}),json(q));
    const report=await runRetailWorker({...config,request:fake.request});
    assert.equal(report.status,'error');
    assert.equal(fake.calls.length,2);
  }
});

test('all current retailer IDs are accepted in read-only status and import-only sources never run',async()=>{
  const all=directory.map(({id})=>({id,mode:'import'}));
  for(const statusOnly of [true,false]){
    const fake=simulated(json({token}),json(initial(statusOnly?[...all,manual]:all)));
    const result=await runRetailWorker({...config,request:fake.request,statusOnly});
    assert.equal(result.manualSources,all.length);
    assert.equal(result.dueAtStart,statusOnly?1:0);
    assert.equal(fake.calls.length,2);
  }
});

test('due-only refresh prioritises selected pages, rechecks server state and reports private review counts safely',async()=>{
  const warm={...good,id:'jura',checkedAt:iso(refreshIntervalMs-1)};
  const feed={id:'approved',mode:'feed'};
  const partial={...good,id:'manual',complete:false,issue:'1 unconfirmed · 2 pending · 3 manual only. Private diagnostics.'};
  const updatedFeed={...good,...feed};
  const state=(manualState:object,watchState:object,feedState:object)=>initial([upload,warm,watchState,manualState,feedState]);
  const last=state(partial,good,updatedFeed);
  last.offers[0].stale=true;
  last.newPreview.selections[0].shown=false;
  const fake=simulated(json({token}),json(state(manual,due,feed)),
    json({...state(partial,due,updatedFeed),summary:{}}),json({...last,summary:{}}),json(last));
  const report=await runRetailWorker({...config,request:fake.request});
  assert.equal(report.status,'review');
  assert.equal(report.dueAtStart,3);
  assert.equal(report.selections?.stale,1);
  assert.equal(report.selections?.noLongerShown,1);
  assert.equal(report.sources?.find((s:any)=>s.id==='manual')?.manualOnly,3);
  assert.deepEqual(fake.calls.map(c=>c.url),[login,queue,queue,queue,queue]);
  assert.deepEqual(fake.calls.map(c=>c.init.method),['POST','GET','POST','POST','GET']);
  for(const [index,{init}] of fake.calls.entries()){
    assert.equal(init.redirect,'error');
    assert.equal(init.credentials,'omit');
    assert.ok(init.signal);
    assert.equal(new Headers(init.headers).get('x-vercel-protection-bypass'),env.MVW_PREVIEW_PASS);
    assert.equal(new Headers(init.headers).get('authorization'),index?'Bearer '+token:null);
  }
  assert.deepEqual(JSON.parse(String(fake.calls[0].init.body)),{password:env.MVW_PREVIEW_USER});
  assert.deepEqual(fake.calls.slice(2,4).map(c=>JSON.parse(String(c.init.body))),
    ['manual','watcho'].map(source=>({action:'scan',source,automatic:true})));
  for(const secret of [...Object.values(env),token,'secret-link','234590','Private diagnostics'])
    assert.ok(!JSON.stringify(report).includes(secret));
});

test('partial failures retain progress, avoid retries and stop on lost access or preview identity',async()=>{
  const start=initial([manual,due]);
  for(const [status,count] of [[403,3],[429,3],[409,5],[503,5]]){
    const fake=simulated(json({token}),json(start),json({error:'sensitive detail'},status),
      json(initial([manual,good])),json(initial([manual,good])));
    const report=await runRetailWorker({...config,request:fake.request});
    assert.equal(report.status,'error');
    assert.equal(fake.calls.length,count);
    assert.ok(!JSON.stringify(report).includes('sensitive detail'));
  }
  const fake=simulated(json({token}),json(start),json({...start,newPreview:null}));
  assert.equal((await runRetailWorker({...config,request:fake.request})).error,'preview_required');
  assert.equal(fake.calls.length,3);
});

test('a final read or a source response without a confirmed fresh check cannot report success',async()=>{
  const noChange=simulated(json({token}),json(initial()),json(initial()),json(initial()));
  assert.equal((await runRetailWorker({...config,request:noChange.request})).status,'error');
  const failedFinal=simulated(json({token}),json(initial()),json(initial([good])),json({},503));
  assert.equal((await runRetailWorker({...config,request:failedFinal.request})).error,'server_error');
  const concurrent=simulated(json({token}),json(initial()),json(initial([good])),json(initial([good])));
  const result=await runRetailWorker({...config,request:concurrent.request});
  assert.equal(result.status,'ok');
  assert.equal(result.results?.[0]?.outcome,'already_checked');
});


test('no browser is needed to detect selection expiry on a quiet run',async()=>{
  const state=initial([good]);
  state.offers[0].checkedAt=iso(22*60*60_000);
  const fake=simulated(json({token}),json(state));
  const result=await runRetailWorker({...config,request:fake.request});
  assert.equal(result.status,'review');
  assert.equal(result.selections?.expiringWithinTwoHours,1);
  assert.equal(result.selections?.firstExpiryAt,iso(-2*60*60_000));
  assert.equal(fake.calls.length,2);
});
