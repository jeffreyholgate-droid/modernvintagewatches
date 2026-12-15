import test from 'node:test';
import assert from 'node:assert/strict';
import { checkDue, priorityDiscount, priorityOrder } from '../server/retailers/policy.js';
import { retailerReader, boundedText, readRules } from '../server/retailers/retail-read.js';
import { merchantFeeds, sourceAccess } from '../server/retailers/merchant-feeds.js';
import { directory } from '../server/retailers/directory.js';
import { signAdminToken } from '../api/_lib/auth.js';
import ingest from '../api/jobs/ingest.js';

test('40% is inclusive, with no display rounding or stale deals gaining priority',()=>{
  assert(priorityDiscount(60000,100000));
  assert(!priorityDiscount(60001,100000));
  assert(!priorityDiscount(0,100000));
  assert(!priorityDiscount(59999.99,100000));
  const record={pricePence:60001,rrpPence:100000,stale:false,passesMargin:true};
  const rows=[record,{...record,pricePence:60000,passesMargin:false},{...record,pricePence:10000,stale:true},
    {...record,pricePence:45000,passesMargin:false,rrpConflict:true},{...record,pricePence:56000}];
  assert.deepEqual(rows.sort(priorityOrder).map(r=>r.pricePence),[56000,60000,45000,60001,10000]);
});

test('refresh is due on first visit and then only after 12 hours',()=>{
  const now=Date.now();
  assert.ok(checkDue(undefined,now));
  assert.ok(checkDue(new Date(now-12*3600000).toISOString(),now));
  assert.ok(!checkDue(new Date(now-12*3600000+1).toISOString(),now));
});

test('catalogue readers restrict hosts, obey rules, fail closed and limit response size',async()=>{
  const rules=readRules('User-agent: *\nDisallow: /private\nAllow: /private/sale$\nDisallow: /*?stock=*\nCrawl-delay: 2');
  assert.equal(rules.delay,2000);
  assert.ok(!rules.allowed('/private/name') && rules.allowed('/private/sale') && !rules.allowed('/private/sale2'));
  assert.ok(!rules.allowed('/watches?stock=1'));
  const calls:string[]=[];
  const read=retailerReader('chapelle',async(url,options)=>{
    calls.push(String(url));
    assert.equal(options?.redirect,'error');
    return new Response('User-agent: *\nDisallow: /');
  });
  await assert.rejects(read('https://other.example/sale'),/RETAIL_PATH/);
  await assert.rejects(read('/checkout'),/RETAIL_PATH/);
  await assert.rejects(read('/sale'),/RETAIL_ROBOTS/);
  assert.deepEqual(calls,['https://www.chapelle.co.uk/robots.txt']);
  await assert.rejects(boundedText(new Response('oversize'),4),/RETAIL_SIZE/);
  assert.throws(()=>readRules('<html>Consent</html>'),/RETAIL_ROBOTS/);
});

test('each retailer supports an authorised fixed-host feed, isolated by host and merchant identity',async()=>{
  const source=directory.find(s=>s.id==='chisholm')!;
  const hasFeed={commercialUseApproved:true,format:'mvw',url:new URL('/watch-feed',source.url).href};
  const sample={category:'watch',retailer:source.name,condition:'new',title:'Sample watch',currency:'GBP',
    inStock:true,pricePence:60000,rrpEvidence:'RRP £1000',url:new URL('/product/test',source.url).href};
  const raw=(retailer:string)=>JSON.stringify({commercialUseApproved:true,checkedAt:new Date().toISOString(),offers:[{...sample,retailer}]});
  let response=raw(source.name);
  const request:typeof fetch=async(url,options)=>{
    assert.equal(url,hasFeed.url);assert.equal(options?.redirect,'error');
    return new Response(response);
  };
  const make=(cfg:Record<string,unknown>)=>merchantFeeds(JSON.stringify({chisholm:cfg}),request).get(source.id)!;
  const feed=make(hasFeed);
  assert.ok('run' in feed);
  assert.equal((await feed.run()).offers.length,1);
  response=raw('Other merchant');
  assert.equal((await feed.run()).offers.length,0);
  for(const change of [{commercialUseApproved:false},{url:'http://localhost/invalid'},{url:'https://bad.example/invalid'},
    {url:'https://third-party.example@www.chisholmhunter.co.uk/invalid'}]){
      assert.ok('problem' in make({...hasFeed,...change}));
  }
  for(const s of directory){
    const config={...hasFeed,url:new URL('/watch-feed',s.url).href};
    const channel=merchantFeeds(JSON.stringify({[s.id]:config})).get(s.id)!;
    assert.ok('run' in channel);
    assert.ok(sourceAccess(s.id).setup);
  }
});

test('Awin credentials stay server-side and downloads are pinned to the expected advertiser',async()=>{
  const config={format:'awin',merchantId:'5856',commercialUseApproved:true,url:'https://productdata.awin.com/datafeed/download/apikey/mocksecret/format/csv'};
  const csv='merchant_id,merchant_product_id,merchant_deep_link,product_name,merchant_category,search_price,rrp_price,currency,condition,in_stock,last_updated\n'+
    '5856,ABC,https://www.beaverbrooks.co.uk/123456/Sample-watch/p,Test Watch,Watches,600,1000,GBP,new,1,'+new Date().toISOString();
  const feed=merchantFeeds(JSON.stringify({beaverbrooks:config}),async()=>new Response(csv)).get('beaverbrooks')!;
  assert.ok('run' in feed);
  const result=await feed.run();
  assert.equal(result.offers.length,1);
  assert.ok(!JSON.stringify(result).includes('mocksecret'));
  assert.ok('problem' in merchantFeeds(JSON.stringify({chisholm:config})).get('chisholm')!);
  const failure=merchantFeeds(JSON.stringify({beaverbrooks:config}),async()=>{throw Error(config.url);}).get('beaverbrooks')!;
  assert.ok('run' in failure && !JSON.stringify(await failure.run()).includes('mocksecret'));
});

test('admin sweep refreshes an eligible source once, then preserves its result for automatic checks',async()=>{
  process.env.NODE_ENV='test';process.env.ALLOW_IN_MEMORY_DB='true';
  process.env.ADMIN_JWT_SECRET='local-retail-auto-test-only';
  for(const key of ['VERCEL','VERCEL_ENV','SUPABASE_URL','SUPABASE_SERVICE_ROLE_KEY','MVW_RETAIL_CONNECTIONS','MVW_RETAIL_FEED_JSON'])delete process.env[key];
  const token=await signAdminToken({role:'admin'});
  const call=async(body?:unknown)=>{
    let text='';
    const response={statusCode:0,setHeader(){},end(data:string){text=data;}};
    await ingest({method:body?'POST':'GET',query:{channel:'retail'},headers:{authorization:'Bearer '+token},body},response);
    return {status:response.statusCode,...JSON.parse(text)};
  };
  const q=await call();
  assert.equal(q.sources.length,directory.length);
  assert.equal((await call({action:'scan',source:'chisholm'})).status,400);
  const original={commercialUseApproved:true,checkedAt:new Date().toISOString(),offers:[{
    category:'watch',title:'Test watch',pricePence:60000,rrpEvidence:'RRP £1,000',url:'https://www.beaverbrooks.co.uk/123456/Test-watch/p',
    currency:'GBP',condition:'new',inStock:true}]};
  process.env.BEAVERBROOKS_FEED_JSON=JSON.stringify(original);
  const scan={action:'scan',source:'beaverbrooks',automatic:true};
  const first=await call(scan);
  assert.equal(first.summary.accepted,1);
  assert.equal(first.offers[0].priority,true);
  assert.equal(first.offers[0].estimatedContributionPence,13627);
  assert.equal(first.sources.find((s:any)=>s.id==='beaverbrooks').priority,1);
  process.env.BEAVERBROOKS_FEED_JSON='invalid';
  const repeat=await call(scan);
  assert.equal(repeat.summary,undefined);
  assert.equal(repeat.offers[0].priority,true);
  await new Promise(resolve=>setTimeout(resolve,5));
  const failed=await call({...scan,automatic:false});
  assert.equal(failed.offers[0].stale,true);
  assert.equal(failed.offers[0].priority,false);
  assert.equal(failed.offers[0].estimatedContributionPence,null);
  delete process.env.BEAVERBROOKS_FEED_JSON;
});
