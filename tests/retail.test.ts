import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanOffer, pence, productLink, qualifyingDiscount, readRetailCSV } from '../server/retailers/policy.js';
import { isUkJuraMarket, juraCards, juraDetail } from '../server/retailers/jura.js';
import { signAdminToken } from '../api/_lib/auth.js';
import ingest from '../api/jobs/ingest.js';
import collection from '../api/items.js';
import { getSettings } from '../api/_lib/db.js';

const now = new Date().toISOString();
const example = {
  retailer:'Test stockist', title:'Sample watch', url:'https://stockist.example/watches/model-10',
  pricePence:85000, rrpPence:100000, rrpEvidence:'RRP £1,000', inStock:true, condition:'new', checkedAt:now,
};
const header = 'retailer,url,title,reference,price_gbp,rrp_gbp,rrp_evidence,in_stock,condition';
const line = 'Test stockist,https://stockist.example/model-2,"Model, blue",B12,650,1000,RRP £1000,true,new';

test('retail pricing uses exact integer pence rather than rounded sale percentages', () => {
  assert.ok(qualifyingDiscount(85000,100000));
  assert.ok(!qualifyingDiscount(85001,100000));
  assert.ok(!qualifyingDiscount(85000.01,100000));
  assert.ok(!qualifyingDiscount(-1,100000));
  assert.equal(pence('£1,000.05'),100005);
  assert.equal(pence('1,00.00'),0);
  assert.equal(pence('1.9'),190);
  assert.equal(pence('1e3'),0);
  assert.equal(pence('1.901'),0);
});

test('source review rejects Was, missing or mismatched evidence, uncertain condition and unavailable watches', () => {
  assert.deepEqual(cleanOffer(example),example);
  for (const change of [{rrpEvidence:'Was £1,000'}, {rrpEvidence:'RRP £1,000.01'}, {rrpEvidence:'Estimated RRP £1,000'},
    {title:'Watch Ex-Display'}, {title:'Leather watch roll'}, {title:'Watch on back-order'}, {title:'Gift voucher'},
    {condition:'used'}, {title:'Pre-Owned automatic'}, {inStock:false}, {url:'ftp://bad.net/no'},
    {url:'https://username:pass@example.org/model'}, {url:'https://127.0.0.1/a'}]) assert.equal(cleanOffer({...example,...change}),null);
  assert.equal(productLink(example.url+'?utm_medium=ads&variant=1#photo'),example.url+'?variant=1');
});

test('CSV reads quoted commas, checks structure and limits, and does not convert a previous price to RRP', () => {
  const rows=readRetailCSV('\uFEFF'+header+'\r\n'+line+'\r\n'+line.replace('RRP','Was'),now);
  assert.equal(rows[0].title,'Model, blue');
  assert.equal(cleanOffer(rows[0])?.pricePence,65000);
  assert.equal(cleanOffer(rows[1]),null);
  assert.throws(()=>readRetailCSV(header+'\n"broken',now), /RETAIL_INVALID_CSV/);
  assert.throws(()=>readRetailCSV('wrong\n'+line,now), /RETAIL_INVALID_CSV/);
  assert.throws(()=>readRetailCSV(header+'\n'+(line+'\n').repeat(3001),now), /RETAIL_TOO_MANY/);
});

test('Jura rejects foreign market prices even if the same watch is displayed in pounds', () => {
  const markup = 'Shopify.currency = {"active":"GBP","rate":"1.0"}; Shopify.country = "GB";';
  assert.ok(isUkJuraMarket(markup));
  assert.ok(!isUkJuraMarket(markup.replace('"GB"', '"US"')));
  assert.ok(!isUkJuraMarket(markup.replace('GBP', 'EUR')));
  assert.ok(!isUkJuraMarket('Shopify.currency = {"active":"GBP"};'));
});

test('Jura uses individual new-watch product, verified stock, matching RRP and matching GBP evidence', () => {
  const url='https://www.jurawatches.co.uk/products/test-watch';
  const html='<div class="product in-stock "><span class="product__label--sale">Sale</span>'+
    '<a class="product__info__title__link" href="/products/test-watch">Test Watch</a>'+
    '<p class="product__info__price">Now £850.00 / RRP £1,000.00</p></div><span class="product__instock">In Stock</span><a data-maxpage="1">';
  const {cards}=juraCards(html);
  assert.equal(cards.length,1);
  assert.equal(juraCards(html.replace('RRP','Was')).cards.length,0);
  assert.equal(juraCards(html.replace('Test Watch','Ex-display Test Watch')).cards.length,0);
  const product = { '@type':'Product',url,sku:'AB-1',name:'Test Watch',
    offers:[{priceCurrency:'GBP',price:'850.00',availability:'https://schema.org/InStock'}]};
  const detail='<p class="product-item__price">£850.00</p><p>RRP £1,000</p></div>'+
    '<span class="product-item__stock__value__text--instock">In Stock</span>Buy Your New Watch From Jura Watches'+
    '<script type="application/ld+json">'+JSON.stringify(product)+'</script>';
  assert.equal(juraDetail(cards[0],detail,now)?.reference,'AB-1');
  assert.equal(juraDetail(cards[0],detail+'<p>Price Match Request</p><span>RRP £850</span>',now)?.rrpConflict,true);
  for(const invalid of [detail.replace('InStock','OutOfStock'),detail.replace('GBP','USD'),detail.replace('£850','£851'),
    detail.replace('New Watch','Preowned Watch'),detail.replace('Test Watch','Ex-Display Test Watch')])
    assert.equal(juraDetail(cards[0],invalid,now),null);
});

test('only admin can acquire, server rejects below 15%, snapshots stay private, repeated offers deduplicate', async () => {
  process.env.ALLOW_IN_MEMORY_DB='true'; process.env.NODE_ENV='test';
  process.env.ADMIN_JWT_SECRET='test-only-token-for-retail-acquisition';
  for(const key of ['SUPABASE_URL','SUPABASE_SERVICE_ROLE_KEY','VERCEL','VERCEL_ENV'])delete process.env[key];
  const token=await signAdminToken({role:'admin'});
  const call=async(body?:unknown,admin=true,handler=ingest)=>{
    let output='';
    const response={statusCode:0,setHeader(){},end(data:string){output=data;}};
    await handler({method:body?'POST':'GET',query:{channel:'retail'},headers:admin?{authorization:'Bearer '+token}:{},body},response);
    return {status:response.statusCode, ...JSON.parse(output)};
  };
  const prior=await getSettings();
  assert.equal((await call(undefined,false)).status,401);
  assert.equal((await call({action:'add',offer:example},false)).status,401);
  assert.equal((await call({action:'scan',source:'https://external.invalid'})).status,400);
  assert.equal((await call({action:'add',offer:{...example,pricePence:85001}})).error,'RETAIL_DISCOUNT_TOO_LOW');
  assert.equal((await call({action:'add',offer:{...example,rrpEvidence:'Was £1000'}})).status,400);
  const saved=await call({action:'add',offer:example});
  assert.equal(saved.status,200);
  assert.ok(saved.sources.length>=24);
  assert.equal(saved.offers[0].passesMargin,false);
  assert.equal(saved.offers[0].stale,false);
  assert.equal((await call({action:'add',offer:{...example,url:example.url+'?utm_medium=ads'}})).offers.length,1);
  const uploaded=await call({action:'csv',csv:header+'\n'+line+'\n'+line+'\n'+line.replace('true,new','false,new')});
  assert.deepEqual(uploaded.summary,{checked:3,accepted:1,skipped:2});
  assert.equal(uploaded.offers.length,2);
  assert.ok(uploaded.offers.some((o:any)=>!o.passesMargin && o.retailPricePence===87500));
  const next=await call({action:'add',offer:{...example,pricePence:60000}});
  assert.ok(next.offers.some((o:any)=>o.passesMargin));
  const conflict=await call({action:'add',offer:{...example,pricePence:60000,rrpConflict:true}});
  assert.equal(conflict.offers.find((o:any)=>o.url===example.url).passesMargin,false);
  assert.equal((await call()).offers.length,2);
  assert.deepEqual((await call(undefined,false,collection)).items,[]);
  assert.deepEqual(await getSettings(),prior);
});
