import test from 'node:test';
import assert from 'node:assert/strict';
import { checkPartner,checkProducts } from '../server/retailers/recheck.js';
import { recheckFrancisGaye,recheckSeiko,seikoPage } from '../server/retailers/dealer-checks.js';
import type { RetailOffer } from '../server/retailers/types.js';

const ref='AI2008-AAAA1-3A0-0',name='Aikon Watch';
const watch:RetailOffer={retailer:'Francis & Gaye',title:'Maurice Lacroix '+name,reference:ref,
  url:'https://www.francisandgaye.co.uk/products/maurice-lacroix-aikon-watch-'+ref.toLowerCase(),
  pricePence:42500,rrpPence:85000,rrpEvidence:'RRP £850',inStock:true,condition:'new',checkedAt:'2026-01-01T00:00:00Z'};
const ld=(x:unknown)=>'<script type="application/ld+json">'+JSON.stringify(x)+'</script>';
const html='Shopify.country = "GB"; Shopify.currency = {"active":"GBP"}'+
  '<link rel="canonical" href="'+watch.url+'"><meta property="og:price:currency" content="GBP"><meta property="og:price:amount" content="425">'+
  ld({'@type':'Product',brand:{name:'Maurice Lacroix'},sku:ref,url:watch.url,name,
    offers:{'@type':'Offer',priceCurrency:'GBP',price:'425',availability:'https://schema.org/InStock',url:watch.url+'?variant=123'}})+
  '<script type="application/json" id="product-json">'+JSON.stringify({title:name,variants:[{id:123,sku:ref,
    price:42500,compare_at_price:85000,rrp_price:'£850',rrp_price_cents:85000,inventory_policy:'deny',inventory_quantity:1,available:true}]})+'</script>'+
  '<h1>Maurice Lacroix Aikon Watch</h1><span ref="dynamic-source">'+ref+'</span> Official UK Stockist'+
  '<span class="text-sale" ref="price">£425</span><input type="hidden" name="id" value="123">'+
  '<rrp-price-component data-current-variant="123"><span ref="rrp-label">RRP</span> <span ref="rrp-price">£850</span></rrp-price-component>'+
  '<inventory-status><span class="inventory-status-low-stock">Low stock</span><span class="inventory-status-out-of-stock hidden">Sold out</span></inventory-status>'+
  '<button ref="addToCartButton" type="submit">Add to Bag</button>';

test('Francis & Gaye requires unchanged watch, explicit RRP, available variant and visible stock',()=>{
  assert.equal(recheckFrancisGaye(watch,html)?.pricePence,42500);
  for(const change of ['hidden','rrp-label','inventory_quantity":1','price":42500','price:currency','InStock','?variant=123','UK Stockist','type="submit"']){
    assert.equal(recheckFrancisGaye(watch,html.replace(change,'disabled')),null,change);
  }
  assert.equal(checkPartner({...watch,url:watch.url+'?redirect=elsewhere'}),undefined);
});
test('Francis & Gaye renews the canonical URL only after a verified UK response',async()=>{
  const reads:string[]=[];
  const result=await checkProducts([watch],()=>async url=>{reads.push(url);return html});
  assert.deepEqual(reads,[watch.url+'?country=GB']);
  assert.deepEqual([...result.attempted],[watch.url]);
  assert.deepEqual(result.offers,[{...watch,checkedAt:result.offers[0].checkedAt}]);
  for(const invalid of [html+'Shopify.country="US";',html+'Shopify.currency={"active":"EUR"};',
    html.replace('Shopify.country = "GB";','<!-- Shopify.country = "GB"; -->')]){
    assert.equal(recheckFrancisGaye(watch,invalid),null);
  }
});
const model='SSJ013J1';
const seiko={...watch,retailer:'Watches of Switzerland',title:'Seiko Astron GPS',reference:model,rrpEvidence:'Seiko UK RRP £1960',
  pricePence:125000,rrpPence:196000,url:'https://www.watches-of-switzerland.co.uk/Seiko-Astron-GPS-Solar-41mm-Mens-Watch-Blue-SSJ013J1/p/17401075'};
const source=seikoPage(seiko)!;
const manufacturer=ld({'@graph':[{'@type':'Product',sku:model,mpn:model,url:source,brand:{name:'Seiko'},offers:[{
  '@type':'Offer',url:source,priceValidUntil:'2099-01-01',priceSpecification:[{'@type':'UnitPriceSpecification',
  price:'1960.00',priceCurrency:'GBP',validThrough:'2099-01-01',valueAddedTaxIncluded:true}]}]}]})+
  '<span class="sku">SSJ013J1</span><p class="price">&pound;1,960</p>';
const shop='<link rel="canonical" href="'+seiko.url+'"><div class="datalayer dataLayerProduct" data-product-name="Astron GPS" '+
  'data-product-id="17401075" data-product-type="Watches" data-product-brand="Seiko" data-product-price="1250.00" data-product-stock-status="In Stock">'+
  '<h1 data-code="17401075">Seiko Astron GPS MPN: SSJ013J1</h1><span class="productPrice salePrice"> £1,250 <span class="productWasPrice">£1,960</span></span>'+
  '<button class="addToCartButton inStock">Buy</button>';
test('Watches of Switzerland requires exact approved link and independent fresh Seiko price',async()=>{
  assert(!checkPartner({...seiko,url:seiko.url+'0'}));
  assert(!recheckSeiko(seiko,shop));
  for(const key of ['2099','1960.00','GBP','&pound;','SSJ013J1','Seiko'])assert(!recheckSeiko(seiko,shop,manufacturer.replace(key,'invalid')));
  for(const key of ['In Stock','Seiko Astron GPS','£1,250','inStock'])assert(!recheckSeiko(seiko,shop.replace(key,'invalid'),manufacturer));
  const visited:string[]=[];
  const result=await checkProducts([seiko],id=>async url=>{visited.push(url);return id==='wos'?shop:manufacturer});
  assert.deepEqual(visited,[seiko.url,source]);
  assert.equal(result.offers[0]?.reference,model);
});
test('budget-limited checks leave the unvisited row pending and prioritise it next time',async()=>{
  const rows=Array.from({length:30},(_,i)=>({...watch,url:watch.url+i}));
  const pass=await checkProducts(rows,()=>async()=>html);
  assert.equal(pass.attempted.size,25);
  const waiting=new Set(rows.slice(25).map(o=>o.url));
  let calls=0;
  const next=await checkProducts(rows,()=>async()=>{if(++calls===6)throw Error('RETAIL_LIMIT');return html},waiting);
  assert.deepEqual(next.attempted,waiting);
});
