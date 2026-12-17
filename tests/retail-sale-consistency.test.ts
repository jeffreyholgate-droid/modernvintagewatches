import test, {type TestContext} from 'node:test';
import assert from 'node:assert/strict';
import {scanHinds} from '../server/retailers/hinds.js';
import {specialistUK} from '../server/retailers/specialist-uk.js';

const root = 'https://www.fhinds.co.uk';
const sale = root + '/sale-and-offers/sale-and-offer-watches';
function hinds(code:number,price:string) {
  const sku='W'+code, path='/Example-Watch-'+sku;
  const pair='<span class="price">£'+price+'</span><span class="rrp-price">RRP £100.00</span>';
  const link='<a class="image-hover-zoom-wrapper" href="'+path+'"></a>';
  const card='<div class="product-display-box ">'+link+pair+'<div class="product-actions"></div></div>';
  const offer={price,priceCurrency:'GBP',itemCondition:'NewCondition',availability:'https://schema.org/InStock',url:root+path};
  const product={'@type':'Product',sku,name:'Example Watch - '+sku,url:root+path,offers:[offer]};
  const detail='<div class="prices-and-rating">'+pair+'<div class="product-rating"></div></div>'+
    '<script type="application/ld+json">'+JSON.stringify(product)+'</script>';
  return {url:root+path,card,detail};
}

function mockHinds(t:TestContext, tiles:string, rows:ReturnType<typeof hinds>[]) {
  const reads:string[]=[];
  t.mock.method(globalThis,'fetch',async(url:string)=>{
    if(url===root+'/robots.txt')return new Response('User-agent: *\nDisallow: /checkout');
    if(url!==sale)reads.push(url);
    const body=url===sale?tiles:rows.find(row=>row.url===url)?.detail;
    return new Response(body??'',{status:body?200:404,headers:{'content-type':'text/html'}});
  });
  return reads;
}

test('F.Hinds prioritises 40% or more before the 12-page cap and deduplicates before allocating checks',async t=>{
  const ordinary=Array.from({length:12},(_,i)=>hinds(1000+i,'75.00'));
  const top=hinds(1100,'42.00'), threshold=hinds(1101,'60.00');
  const rows=[hinds(1200,'85.01'),ordinary[0],...ordinary,threshold,top];
  const reads=mockHinds(t,rows.map(r=>r.card).join(''),rows);
  const result=await scanHinds();
  assert.deepEqual(reads,[top.url,threshold.url,...ordinary.slice(0,10).map(r=>r.url)]);
  assert.deepEqual(result.offers.map(o=>o.url),reads);
  assert.equal(result.checked,12);
  assert.equal(result.complete,false);
  assert.match(result.issue!,/12 of 14/);
});

test('F.Hinds rejects conflicting repeats and inactive markup, retaining the exact 15% boundary',async t=>{
  const prior=hinds(1111,'45.00'), revised=hinds(1111,'46.00'), ok=hinds(1112,'85.00');
  const hidden=hinds(1113,'20.00');
  const tiles=prior.card+revised.card+prior.card+'<template>'+hidden.card+'</template>'+
    '<!--'+hidden.card+'--><script type="text/template">'+hidden.card+'</script>'+ok.card;
  const reads=mockHinds(t,tiles,[prior,hidden,ok]);
  const result=await scanHinds();
  assert.deepEqual(reads,[ok.url]);
  assert.equal(result.offers[0]?.pricePence,8500);
});

test('F.Hinds cannot use a commented product, hidden RRP or conflicting product URL',async t=>{
  const rows=[hinds(1150,'55.00'),hinds(1151,'55.00'),hinds(1152,'55.00')];
  rows[0].detail=rows[0].detail.replace('<script','<!--<script')+'-->';
  rows[1].detail='<template>'+rows[1].detail.replace('<script','</template><script');
  rows[2].detail=rows[2].detail.replace(rows[2].url,rows[0].url);
  mockHinds(t,rows.map(r=>r.card).join(''),rows);
  const result=await scanHinds();
  assert.equal(result.checked,3);
  assert.deepEqual(result.offers,[]);
});

const url='https://www.watcho.co.uk/watches/example-watch/';
const pair='<span data-product-price-with-tax class="price">£60</span> RRP <span data-product-rrp-with-tax class="price">£100</span>';
const tile='<article class="relative card " data-product-url="'+url+'">Example Watch'+pair+'</article>';
const watcho='<div class="productView relative" data-product-brand="Example"><meta property="og:url" content="'+url+'">'+
  '<meta property="product:price:amount" content="60"><meta property="product:price:currency" content="GBP">'+
  '<h1 class="productView-title">Example Watch<dd data-product-mpn><span data-copy-ref="AB123">Ref: AB123</span></dd></h1>'+
  pair+'<meta itemprop="price" content="60"><meta itemprop="currency" content="GBP"><meta itemprop="addressCountry" content="GB">'+
  '<meta itemprop="availability" content="https://schema.org/InStock"><meta itemprop="itemCondition" content="https://schema.org/NewCondition">'+
  '<span class="add-to-cart-in-stock">✓ In stock</span></div>';

test('WATCHO reads linked pages, ranks with delivery and rejects a contradictory repeat across pages',async()=>{
  const sale='https://www.watcho.co.uk/sale/watches/';
  const next=sale+'?page=2';
  const cheap=tile.replace(url,url+'cheap/').replace('£60','£20').replace('£100','£40');
  const repeated=tile.replace(url,url+'repeated/');
  const links:string[]=[];
  const result=await specialistUK.watcho(async link=>{
    links.push(link);
    if(link===sale)return '<link rel="next" href="'+next+'">'+cheap+repeated;
    if(link===next)return '<link rel="next" href="https://example.com/?page=3">'+tile+repeated.replace('£60','£59');
    return link===url?watcho:'';
  });
  assert.deepEqual(links,[sale,next,url,url+'cheap/']);
  assert.equal(result.offers[0]?.reference,'AB123');
  assert.equal(result.complete,false);
});

test('WATCHO discovery rejects mixed variant, reference, market, stock and price evidence',async()=>{
  const scan=(detail:string)=>specialistUK.watcho(async link=>link===url?detail:tile);
  assert.equal((await scan(watcho)).offers[0]?.reference,'AB123');
  for(const page of [
    watcho.replace('Ref: AB123','Ref: AB124'),
    watcho+'<span data-copy-ref="AB125"></span>',
    watcho+'<meta itemprop="availability" content="https://schema.org/OutOfStock">',
    watcho+'<meta itemprop="itemCondition" content="https://schema.org/UsedCondition">',
    watcho+'<meta itemprop="priceCurrency" content="USD">',
    watcho+'<meta itemprop="addressCountry" content="IE">',
    watcho.replace('itemprop="price" content="60"','itemprop="price" content="61"'),
    '<template>'+watcho+'</template>',
  ])assert.deepEqual((await scan(page)).offers,[]);
});

test('a conflicting sale card cannot win by appearing last',async()=>{
  const sale=tile+tile.replace('£60','£62')+tile;
  const calls:string[]=[];
  const scan=await specialistUK.watcho(async link=>{calls.push(link);return link===url?watcho:sale;});
  assert.equal(calls.length,1);
  assert.equal(scan.complete,false);
  assert.deepEqual(scan.offers,[]);
});

test('Chapelle separates a labelled previous price from the current price and RRP on both pages',async()=>{
  const path='/Example-Watch-W12345',url='https://www.chapelle.co.uk'+path;
  const now='<span class="price">&pound;625.00</span>';
  const was='<span class="was-price">&pound;695.00</span>';
  const rrp='<span class="rrp-price">RRP &pound;995.00 </span>';
  const sale='<div class="product-display-box "><a class="image-hover-zoom-wrapper" href="'+path+'">Watch</a>'+
    '<div class="product-prices">'+now+was+rrp+'</div><div class="product-actions">';
  const detail='<div class="prices-and-rating">'+now+was+rrp+'<div class="product-rating">Delivery to UK'+
    '<script type="application/ld+json">'+JSON.stringify({'@type':'Product',name:'Example Watch',sku:'W12345',
      offers:[{price:'625',priceCurrency:'GBP',url,itemCondition:'NewCondition',availability:'https://schema.org/InStock'}]})+'</script>';
  const scan=(card:string,page:string)=>specialistUK.chapelle(async link=>link===url?page:card);
  const result=await scan(sale,detail);
  assert.equal(result.offers[0]?.pricePence,62500);
  assert.equal(result.offers[0]?.rrpPence,99500);
  assert.equal(result.complete,false);
  for(const change of [(s:string)=>s.replace(was,was+was),(s:string)=>s.replace(now,''),
    (s:string)=>s.replace(rrp,''),(s:string)=>s.replace('was-price','price'),(s:string)=>s.replace('995','1995')]){
    assert.deepEqual((await scan(change(sale),detail)).offers,[]);
    assert.deepEqual((await scan(sale,change(detail))).offers,[]);
  }
});
