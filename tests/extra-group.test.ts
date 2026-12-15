import test from 'node:test';
import assert from 'node:assert/strict';
import {scanExtraGroup} from '../server/retailers/extra-group.js';

const now=new Date().toISOString();
const ld=(x:unknown)=>'<script type="application/ld+json">'+JSON.stringify(x)+'</script>';
const path='/Seiko-5-Sports-Blue-39.5mm-Mens-Watch-SRPG29K1/p/18960015';
const card='<div class="datalayer dataLayerProduct" data-product-name="Blue 39.5mm Mens Watch" data-product-id="18960015" data-product-brand="Seiko 5 Sports" data-product-price="169.00"></div></data-layer-product>'+
  '<a id="productTileLink-18960015" href="'+path+'"><div class="productTilePrice salePrice"> £169.00 <span class="productTileWasPrice">£290.00</span></div></a>';
const dealer=(origin:string)=>'<link rel="canonical" href="'+origin+path+'">'+
  '<div class="datalayer dataLayerProduct" data-product-id="18960015" data-product-type="Watches" data-product-price="169.00" data-product-stock-status="In Stock"></div>'+
  '<h1 data-code="18960015">Seiko 5 Sports Blue 39.5mm Mens Watch MPN: SRPG29K1</h1>'+
  '<span class="productPrice salePrice"> £169.00 <span class="productWasPrice">£290.00</span></span>'+
  '<button type="submit" class="addToCartButton inStock"></button>';
const model='https://www.seikoboutique.co.uk/product/seiko-5-sports-field-collection-2/';
const brandPage=ld({'@type':'Product',sku:'SRPG29K1',mpn:'SRPG29K1',url:model,offers:[
  {'@type':'Offer',url:model,priceValidUntil:'2099-12-31',priceSpecification:[
    {'@type':'UnitPriceSpecification',price:'290.00',priceCurrency:'GBP',valueAddedTaxIncluded:true,validThrough:'2099-12-31'}]}]})+
    '<p class="price">&pound;290.00</p><span class="sku">SRPG29K1</span>';

test('Aurum requires exact UK manufacturer, reference, dealer controls and price before accepting prior price as list',async()=>{
  const host='https://www.watches-of-switzerland.co.uk';
  const run=(detail:string,manufacturer:string)=>scanExtraGroup('wos',async link=>link===host+path?detail:card,now,
    async link=>{assert.equal(link,model);return manufacturer});
  const ok=await run(dealer(host),brandPage);
  assert.equal(ok.offers.length,1);
  assert.equal(ok.offers[0].pricePence,16900);
  assert.equal(ok.offers[0].rrpPence,29000);
  assert.equal(ok.complete,false);
  assert.equal(ok.candidates?.length,0);
  for(const untrusted of [brandPage.replace('GBP','USD'),brandPage.replace('SRPG29K1','UNKNOWN'),
    brandPage.replace('2099','2000'),brandPage.replace('290.00','390.00'),brandPage+brandPage,'']){
    const lead=await run(dealer(host),untrusted);
    assert.equal(lead.offers.length,0);
    assert.equal(lead.candidates?.[0].previousPence,29000);
  }
  for(const bad of [dealer(host).replace('In Stock','Out of stock'),dealer(host).replace('<button','<button disabled'),
    dealer(host).replace('169.00','180.00'),dealer(host).replace('MPN: SRPG29K1','MPN: SSC913P1'),dealer('https://www.goldsmiths.co.uk')]){
    assert.equal((await run(bad,brandPage)).offers.length,0);
  }
});

test('Aurum never follows outbound or invalid product links and never invents an RRP',async()=>{
  for(const [id,origin] of [['mappin','https://www.mappinandwebb.com'],['goldsmiths','https://www.goldsmiths.co.uk']]){
    const calls:string[]=[];
    const r=await scanExtraGroup(id,async url=>{
      calls.push(url);
      return url===origin+path?dealer(origin):card+card.replace(path,'//other.test'+path)+card.replace(path,'/cart?action=buy');
    },now);
    assert.deepEqual(calls,[origin+'/c/SALE/Watches',origin+path]);
    assert.equal(r.offers.length,0);
    assert.equal(r.candidates?.[0].reference,'SRPG29K1');
  }
});

test('Signet reconciles structured sale data, dealer stock and actual model number for private research only',async()=>{
  for(const [id,base] of [['ernest-jones','https://www.ernestjones.co.uk/watches/watches-clearance/c/6514000000'],
    ['h-samuel','https://www.hsamuel.co.uk/watches/sale-watches/c/5417000000']]){
    const row={name:'Tissot Chemin Watch',url:'/tissot-chemin-watch/p/V-1326123',code:'V-1326123',firstVariant:{code:'1326123'},
      stockLevelStatus:'',ampProductType:'STANDARD',moreOptions:false,isPJForStartingAtPrice:false,
      price:{value:820,formattedValue:'£820'},salePrice:{value:490,formattedValue:'£490.00'}};
    const results={categoryCanonicalURL:base,products:[row,{...row,url:'//other.example/'}]};
    const page='<script id="ng-state" type="application/json">'+JSON.stringify({'cx-state':{product:{search:{results}}}})+'</script>';
    const detail=ld([{'@type':'Product',sku:'1326123',productID:row.code,name:row.name,itemCondition:'https://schema.org/NewCondition',
      offers:{'@type':'Offer',priceCurrency:'GBP',price:490,availability:'https://schema.org/InStock',url:row.url}}])+
        '<li><span>Model Number: </span> T0992071104800 </li>';
    const run=(p:string)=>scanExtraGroup(id,async url=>url===base?page:p,now);
    const r=await run(detail);
    assert.equal(r.candidates?.length,1);
    assert.equal(r.candidates?.[0].reference,'T0992071104800');
    assert.equal(r.offers.length,0);
    for(const wrong of [detail.replace('GBP','USD'),detail.replace('NewCondition','UsedCondition'),detail.replace('InStock','SoldOut')])
      assert.equal((await run(wrong)).candidates?.length,0);
  }
});

test('Fraser Hart accepts a consistent GBP detail and ignores stale sale cards',async()=>{
  const title='Garmin Watch',code='18-69-02-0134',product='/garmin-watch/18-69-02-0134.html';
  const event=JSON.stringify({ecommerce:{currencyCode:'GBP',impressions:[{name:title,id:code,price:773.99,category:'Luxury & Designer Watches'}]}}).replaceAll('"','&quot;');
  const index='<div class="product-tile " data-pid="'+code+'" data-cashprice="773.99" data-gtm="'+event+'">'+
    '<a class="figure" href="'+product+'"><span class="strike-through list"> <span class="value" content="989.99"></span>'+
    '<span class="sales discounted"> <span class="value" content="773.99"></span>';
  const detail=ld({'@type':'Product',sku:code,name:title,mpn:'010-03199-01',offers:{'@type':'Offer',priceCurrency:'GBP',
    price:'773.99',availability:'https://schema.org/InStock',itemCondition:'NewCondition',url:'https://www.fraserhart.co.uk'+product}});
  const run=(p:string)=>scanExtraGroup('fraser-hart',async link=>link.endsWith('.html')?p:index,now);
  const r=await run(detail);
  assert.equal(r.candidates?.[0].reference,'010-03199-01');
  assert.equal(r.offers.length,0);
  assert.equal((await run(detail.replace('773.99','813.99'))).candidates?.length,0);
});

test('Beaverbrooks finds watch leads above the exact cut-off, no purchase or RRP inferred',async()=>{
  const price=(value:number)=>({currencyIso:'GBP',priceType:'BUY',formattedValue:'£'+value,value});
  const row={key:'0147000',url:'/0147000/TAG-Heuer-Watch/p',name:'Formula 1 Watch',brand:'TAG Heuer',
    retailOnly:false,priceUponEnquiry:false,webProductStatus:'liveActive',price:price(85),wasPrice:price(100)};
  const products=[row,{...row,price:price(85.01)},{...row,retailOnly:true},{...row,url:'//other.example/path'}];
  const html='<script id="__NEXT_DATA__" type="application/json">'+JSON.stringify({props:{pageProps:{listerData:{searchPageData:{products}}}}})+'</script>';
  const r=await scanExtraGroup('beaverbrooks',async url=>{assert.equal(url,'https://www.beaverbrooks.co.uk/sale/watches');return html},now);
  assert.equal(r.candidates?.length,1);
  assert.equal(r.candidates?.[0].pricePence,8500);
  assert.equal(r.offers.length,0);
  assert.equal(r.complete,false);
  assert.equal((await scanExtraGroup('beaverbrooks',async()=>'<html>unavailable</html>',now)).checked,0);
  await assert.rejects(scanExtraGroup('unknown',async()=>'',now),/RETAIL_UNKNOWN/);
});
