import {test} from 'node:test';
import assert from 'node:assert/strict';
import {scanExtraSpecial} from '../server/retailers/extra-special.js';
import {directory} from '../server/retailers/directory.js';

const when = '2025-01-01T00:00:00Z';
const index = (id:string)=>directory.find(item=>item.id===id)!.url;
const root = (id:string)=>new URL(index(id)).origin;
const title='Automatic watch ABC1234';
const page = (id:string)=>root(id)+'/automatic-watch-abc1234';
function box(label='was',price=85) {
  return `<div data-product-id="1" data-price-box="product-id-1">
    <span class="price-label">Special Price</span><span id="product-price-1" data-price-amount="${price}" data-price-type="finalPrice"><span class="price">£${price}</span></span>
    <span class="price-label">${label}</span><span id="old-price-1" data-price-amount="100" data-price-type="oldPrice"><span class="price">£100</span></span></div>`;
}
function card(id:string,label='was',price=85) {
  return `<li><a class="product-item-link" href="${page(id)}">${title}</a>${box(label,price)}</li>`;
}
function detail(id:string,label='was',price=85) {
  const schema={'@type':'Product',offers:{'@type':'Offer',url:page(id),itemCondition:'https://schema.org/NewCondition',availability:'https://schema.org/InStock',price,priceCurrency:'GBP'}};
  return `<meta property="og:url" content="${page(id)}"><meta property="product:price:currency" content="GBP"><meta property="product:price:amount" content="${price}">
    <h1 class="page-title">${title}</h1>${box(label,price)}
    <div class="stock available"><span>In stock</span></div>
    <span class="estimatedDeliveryDate message success">IN STOCK | Order</span>
    <span>Watch Reference</span><span class="prod-spec-area-item-value">ABC1234</span>
    <script type="application/ld+json">${JSON.stringify(schema)}</script>`;
}
const run=(id:string,list:string,product:string)=>scanExtraSpecial(id,async url=>url===index(id)?list:product,when);

test('ROX previous prices produce private leads only, even at 40% off',async()=>{
  const s=await run('rox',card('rox','was',60),detail('rox','was',60));
  assert.equal(s.complete,false);
  assert.equal(s.checked,1);
  assert.deepEqual(s.offers,[]);
  assert.deepEqual(s.candidates,[{title,url:page('rox'),pricePence:6000,previousPence:10000,reference:'ABC1234'}]);
});
test('ROX requires labelled RRP on both pages and refuses unconfirmed new status',async()=>{
  const listing=card('rox','RRP'),product=detail('rox','RRP');
  const good=await run('rox',listing,product);
  assert.equal(good.offers.length,1);
  assert.equal(good.offers[0].rrpPence,10000);
  assert.equal(good.offers[0].pricePence,8500);
  assert.equal(good.candidates?.length,0);
  for(const [list,p] of [[listing,detail('rox')],[card('rox'),product],
    [listing,product.replace('NewCondition','UsedCondition')],[listing,product.replace('InStock','OutOfStock')],
    [listing,product.replace('IN STOCK','SOLD OUT')],[listing,product.replace('content="GBP"','content="USD"')],
    [listing,product.replace('ABC1234</span>','ABC9999</span>')],[listing,'<title>Watch ABC9999</title>'+product],
    [listing,product.replace('data-price-amount="100"','data-price-amount="500"')],
    [listing,product.replace('class="stock available"','class="stock unavailable"')],[listing,detail('rox','RRP',80)]]){
    const s=await run('rox',list,p);
    assert.deepEqual(s.offers,[]);
    if(!list.includes('>was<')&&!p.includes('>was<'))assert.deepEqual(s.candidates,[]);
  }
});
test('Baker Brothers uses the supplier code and drops mismatches, ex-display and missing stock',async()=>{
  const id='baker-brothers',list=card(id,'Regular Price');
  const p=detail(id,'Regular Price')+'<td data-th="Supplier&#x20;Code">ABC1234</td><p>Free UK Delivery</p><p>Watch Collection</p><meta itemprop="price" content="85"><meta itemprop="priceCurrency" content="GBP">';
  const initial=await run(id,list,p);
  assert.equal(initial.candidates?.length,1);
  assert.equal(initial.offers.length,0);
  for(const [listing,product] of [[list,p.replace('In stock','Sold out')],[list,p.replace('ABC1234</td>','ABC1233</td>')],
    [list.replace(title,'Ex-Display '+title),p],[list.replace(title,'Used '+title),p],
    [list,p.replace('itemprop="price" content="85"','itemprop="price" content="80"')],[list,p.replace('Watch Collection','Jewellery')]]){
    const result=await run(id,listing,product);assert.equal(result.candidates?.length||0,0);assert.deepEqual(result.offers,[]);
  }
});
test('Magento catalogue checks reject cross-origin, action and malformed links, and ignore discounts below 15%',async()=>{
  const calls:string[]=[];
  const list=['https://example.org/automatic-watch','//example.org/automatic-watch','/add-to-cart/automatic-watch','/basket/automatic-watch','/admin/automatic-watch','/watch?item=12345'].map(url=>card('rox').replace(page('rox'),url)).join('');
  const result=await scanExtraSpecial('rox',async url=>{calls.push(url);return list+card('rox','was',85.01)},when);
  assert.deepEqual(calls,[index('rox')]);assert.deepEqual(result.offers,[]);assert.deepEqual(result.candidates,[]);
});
test('ROX checks page two, sorts by discount and limits feedback to 12 leads',async()=>{
  const calls:string[]=[];
  const listing=Array.from({length:20},(_,i)=>card('rox','was',85-i).replaceAll('abc1234','abc'+(1000+i)).replaceAll('ABC1234','ABC'+(1000+i)));
  const result=await scanExtraSpecial('rox',async url=>{
    calls.push(url);
    if(url===index('rox'))return listing.slice(0,10).join('')+'<a href="'+url+'?p=2">2</a>';
    if(url===index('rox')+'?p=2')return listing.slice(10).join('');
    const number=Number(url.slice(-4));
    return detail('rox','was',1085-number).replaceAll('abc1234','abc'+number).replaceAll('ABC1234','ABC'+number);
  },when);
  assert.equal(result.checked,20);assert.equal(result.candidates?.length,12);
  assert.equal(result.candidates![0].pricePence,6600);assert.equal(calls.length,18);
});
test('Bucherer enquiry-only UK watch index never implies stock',async()=>{
  const result=await scanExtraSpecial('bucherer',async url=>{
    assert.equal(url,'https://www.bucherer.com/uk/en/rolex/watches');
    return '<a href="/uk/en/rolex/watches/datejust">Datejust</a> We do not represent stock availability.';
  },when);
  assert.equal(result.complete,false);assert.match(result.issue!,/disclaims stock/);assert.equal(result.checked,0);assert.deepEqual(result.offers,[]);
});
test('Deny responses propagate and prevent additional product reads on restricted sources',async()=>{
  for(const id of ['th-baker','jewel-hut','laings']){
    let reads=0;
    await assert.rejects(scanExtraSpecial(id,async()=>{reads++;throw Error('RETAIL_DENIED')},when),/RETAIL_DENIED/);
    assert.equal(reads,1);
    const result=await run(id,'Unknown page format','');
    assert.equal(result.complete,false);assert.match(result.issue!,/no recognised/);assert.deepEqual(result.offers,[]);
  }
  await assert.rejects(scanExtraSpecial('other',async()=>'',when),/RETAIL_UNKNOWN/);
});

test('Conflicting duplicates, mixed stock, and a mismatched manufacturer reference cannot create leads',async()=>{
  const list=card('rox'),p=detail('rox');
  const repeated=await run('rox',list+list,p);
  assert.equal(repeated.checked,1);assert.equal(repeated.candidates?.length,1);
  for(const [listing,detail] of [[list+card('rox','was',79),p],[list+card('rox','RRP'),p],
    [list,'<meta property="product:price:currency" content="USD">'+p],
    [list,'<meta name="description" content="ABC9876">'+p],
    [list,'<meta name="description" content="Ex-display watch">'+p],
    [list,p.replace('https://schema.org/NewCondition','https://schema.org/UsedCondition')]]){
    const result=await run('rox',listing,detail);
    assert.equal(result.checked,1);assert.deepEqual(result.candidates,[]);assert.deepEqual(result.offers,[]);
  }
});
