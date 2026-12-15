import {test} from 'node:test';
import assert from 'node:assert/strict';
import {additionalRetailers, additionalScan, reviewCandidates, readJohnLewis} from '../server/retailers/discovery.js';
import {retailerReader} from '../server/retailers/retail-read.js';
import {directory} from '../server/retailers/directory.js';
import {signAdminToken} from '../api/_lib/auth.js';
import ingest from '../api/jobs/ingest.js';

const url='https://www.johnlewis.com/test-watch/p12345';
const card={productId:'12345',url:'/test-watch/p12345',type:'product',outOfStock:false,isAvailableToOrder:true,
 title:'Example steel watch',variantPriceRange:{display:{min:'£85',max:'£85'},for:'ITEM',
 reductionHistory:[{display:{min:'£100',max:'£100'}}]}};
function listing(...products:unknown[]){
 return '<script id="__NEXT_DATA__" type="application/json">'+JSON.stringify({props:{pageProps:{productListingData:{products}}}})+'</script>';
}
test('registration is complete, unique and limited to exact known UK retailer IDs',async()=>{
 const before=['watch-source','jura','hinds','cw-sellors','watcho','watchshop','chapelle','banks-lyon'];
 assert.equal(new Set(additionalRetailers).size,23);
 assert.deepEqual([...before,...additionalRetailers].sort(),directory.map(d=>d.id).sort());
 await assert.rejects(additionalScan('other'),/RETAIL_UNKNOWN/);
});

test('John Lewis previous prices yield no RRP claims and only available, unambiguous watches reach review',()=>{
 const a=readJohnLewis(listing(card));
 assert.equal(a.offers.length,0);assert.equal(a.complete,false);assert.equal(a.candidates?.length,1);
 assert.equal(a.candidates?.[0].url,url);
 const price=card.variantPriceRange;
 for(const change of [{title:'steel bracelet'},{outOfStock:true},{isAvailableToOrder:false},{isOutlet:true},
 {isProductSet:true},{url:'//example.com/o/p12345'},{url:'/watch/p1234'},{title:'pre-owned watch'},
 {variantPriceRange:{...price,display:{min:'£84',max:'£87'}}},{variantPriceRange:{...price,display:{min:'£85.01',max:'£85.01'}}},
 {variantPriceRange:{...price,display:{min:'€60',max:'€60'}}}])assert.equal(readJohnLewis(listing({...card,...change})).candidates?.length,0);
 assert.equal(readJohnLewis('challenge').checked,0);
});

test('review URLs are private, bounded, same-origin, deduplicated and never promoted as RRP',()=>{
 const c={title:'Quartz Watch',url,pricePence:8500,previousPence:10000};
 const sanitize=(rows:typeof c[])=>reviewCandidates('john-lewis',rows);
 assert.deepEqual(sanitize([c,c]),[c]);
 assert.deepEqual(sanitize([c,{...c,pricePence:6000}]),[]);
 for(const bad of ['http://www.johnlewis.com/a','https://www.johnlewis.com.evil.invalid/b',url+'?token=data',url+'/cart'])assert.deepEqual(sanitize([{...c,url:bad}]),[]);
 const rows=Array.from({length:18},(_,i)=>({...c,url:url+i,pricePence:8400-i*100}));
 assert.equal(sanitize(rows).length,12);assert.equal(sanitize(rows)[0].pricePence,6700);
});

test('provider refusals stop discovery and never masquerade as successful full checks',async()=>{
 for(const id of ['chisholm','first-class','john-lewis']){
  let attempts=0;
  const result=await additionalScan(id,()=>async()=>{attempts++;throw Error('RETAIL_DENIED')});
  assert.equal(attempts,1);assert.match(result.issue!,/Access restricted/);
  assert.equal(result.complete,false);assert.equal(result.checked,0);assert.equal(result.offers.length,0);
 }
});

test('a product link requires matching single new in-stock GBP watch, reference, explicit RRP and same website',async()=>{
 const path='/uk-watch-x123-p-123/',link='https://www.firstclasswatches.co.uk'+path;
 const offer={url:link,'@type':'Offer',price:60,priceCurrency:'GBP',availability:'https://schema.org/InStock',itemCondition:'https://schema.org/NewCondition'};
 const check=(changes={},label='RRP £100')=>additionalScan('first-class',()=>async u=>{
  if(u!==link)return '<a href="'+path+'">Watch</a><a href="https://other.example/b-p-123/">Other</a>';
  return '<script type="application/ld+json">'+JSON.stringify({'@type':'Product',mpn:'X123',name:'Example Watch',offers:{...offer,...changes}})+'</script>X123 '+label;
 });
 assert.equal((await check()).offers.length,1);
 for (const change of [{url:'https://other.example/b'},{price:85.01},{priceCurrency:'EUR'},{availability:'OutOfStock'},{itemCondition:''}])assert.equal((await check(change)).offers.length,0);
 for(const text of ['Was £100','RRP £100 RRP £80',''])assert.equal((await check({},text)).offers.length,0);
});

test('only the approved host may supply untyped plaintext robots and no HTML is accepted',async()=>{
 for(const [id,body] of [['beaverbrooks','<p>User-agent: *</p>'],['john-lewis','User-agent: *'],['beaverbrooks','User-agent: *\nDisallow: /sale']]){
  const read=retailerReader(id,async()=>new Response(new TextEncoder().encode(body)));
  await assert.rejects(read('/sale/watches'),/RETAIL_(?:RESPONSE|ROBOTS)/);
 }
});

test('preview admin sweep stores research separately, preserves age and skips duplicate scans',async()=>{
 process.env.NODE_ENV='test';process.env.ALLOW_IN_MEMORY_DB='true';process.env.ADMIN_JWT_SECRET='isolated-catalogue-test';
 process.env.VERCEL_ENV='preview';process.env.MVW_CREAM_STOREFRONT='1';
 for(const key of ['VERCEL','SUPABASE_URL','SUPABASE_SERVICE_ROLE_KEY','MVW_RETAIL_CONNECTIONS','BEAVERBROOKS_FEED_JSON'])delete process.env[key];
 const token=await signAdminToken({role:'admin'}),old=globalThis.fetch;
 const call=async(body?:unknown,admin=true)=>{
  let text='';const res={statusCode:0,setHeader(){},end(data:string){text=data;}};
  await ingest({method:body?'POST':'GET',query:{channel:'retail'},headers:admin?{authorization:'Bearer '+token}:{},body},res);
  return {status:res.statusCode,...JSON.parse(text)};
 };
 let reads=0;
 try{
  globalThis.fetch=async u=>{reads++;return String(u).endsWith('robots.txt')?new Response('User-agent: *\nAllow: /'):
    new Response(listing(card),{headers:{'Content-Type':'text/html'}})};
  const action={action:'scan',source:'john-lewis',automatic:true};
  assert.equal((await call(action,false)).status,401);assert.equal(reads,0);
  const q=await call(action);assert.equal(q.status,200);
  assert.equal(q.sources.filter((s:any)=>s.mode==='scan').length,31);
  const source=(r:any)=>r.sources.find((s:any)=>s.id==='john-lewis');
  assert.equal(source(q).candidates.length,1);assert.equal(q.offers.length,0);
  const again=await call(action);assert.equal(reads,2);assert.equal(source(again).checkedAt,source(q).checkedAt);
  assert.equal(again.newPreview.selections.length,0);
 }finally{globalThis.fetch=old}
});
