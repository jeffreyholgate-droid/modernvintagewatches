import test from 'node:test';
import assert from 'node:assert/strict';
import {scanExtraShop} from '../server/retailers/extra-shop.js';
import {directory} from '../server/retailers/directory.js';

const at='2026-01-03T00:00:00.000Z';
const listing=(id:string)=>directory.find(x=>x.id===id)!.url;
const wrap=(url:string,body:string)=>'<script>Shopify.country = "GB"; Shopify.currency = {"active":"GBP"};</script><link rel="canonical" href="'+url+'"><main>'+body+'</main>';
const path='/products/test-watch-x126';
const detailUrl=(id:string)=>new URL(path,listing(id)).href;
const ref='X126';
const title='Example Steel Watch X126';
const data=(url:string,extra:Record<string,unknown>={})=>'<script type="application/ld+json">'+JSON.stringify({
  '@type':'Product','@id':url+'#product',url,sku:ref,brand:{name:'Example'},category:'Watches',name:title,
  offers:{'@type':'Offer',availability:'https://schema.org/InStock',priceCurrency:'GBP',price:'600',url:url+'?variant=42'},
  ...extra,
})+'</script>';
const pair='<sale-price><span>Sale price</span>£600</sale-price><compare-at-price><span>Regular price</span>£1,000</compare-at-price>';
const card='<product-card><a href="'+path+'">'+title+'</a>'+pair+'</product-card>';
const scan=async(id:string,links:string,detail:string)=>{
  const seen:string[]=[];
  const query=['watchnation','francis-gaye'].includes(id)?'?country=GB':'';
  const result=await scanExtraShop(id,async url=>{
    seen.push(url);
    if(url===listing(id)+query)return wrap(listing(id),links);
    assert.equal(url,detailUrl(id)+query);
    return detail;
  },at);
  return {...result,seen};
};
const watchNation=()=>{
  const url=detailUrl('watchnation');
  return wrap(url,data(url)+'<h1>'+title+'</h1>SKU: X126<br><price-list class="price-list price-list--product">'+pair+'</price-list>'+
    '<span class="wn-delivery__stock">In stock</span><input type="hidden" name="id" value="42">'+
    '<button type="submit">Add to cart</button> factory-fresh <div id="product-specs-data">'+
    JSON.stringify({Brand:'Example',MPN:ref,SKU:ref,RRP:'£1000',Guarantee:"2 Year Manufacturer's Warranty"})+'</div>');
};
test('WatchNation matches explicit UK specification RRP, selected variant, stock, new supply and product prices',async()=>{
  const r=await scan('watchnation',card+card,watchNation());
  assert.equal(r.complete,false);assert.equal(r.checked,1);assert.equal(r.seen.length,2);
  assert.equal(r.offers.length,1);assert.equal(r.offers[0].reference,ref);
  assert.equal(r.offers[0].checkedAt,at);assert.equal(r.offers[0].rrpPence,100000);
  assert.equal(r.offers[0].pricePence,60000);
});
test('WatchNation requests the UK market on both reads and retains a clean product URL',async()=>{
  const id='watchnation',r=await scan(id,card,watchNation());
  assert.deepEqual(r.seen,[listing(id)+'?country=GB',detailUrl(id)+'?country=GB']);
  assert.equal(r.offers[0].url,detailUrl(id));
});
test('WatchNation rejects non-UK or contradictory market signals on the collection or product',async()=>{
  const id='watchnation';
  for(const change of [
    (html:string)=>html.replace('"GB"','"US"'),
    (html:string)=>html.replace('"GBP"','"USD"'),
    (html:string)=>html+'<script>Shopify.country="US";</script>',
    (html:string)=>html+'<script>Shopify.currency={"active":"CAD"};</script>',
    (html:string)=>html.replace(/<script>Shopify.*?<\/script>/,'<!-- $& -->')
  ]){
    let requests=0;
    const rejected=await scanExtraShop(id,async()=>{requests++;return change(wrap(listing(id),card));},at);
    assert.equal(requests,1);
    assert.equal(rejected.offers.length,0);
    assert.match(rejected.issue!,/UK delivery market/);
    assert.equal((await scan(id,card,change(watchNation()))).offers.length,0);
  }
});
test('WatchNation rejects price-only discounts, different currency, availability, identity, condition and ambiguous product pages',async()=>{
  const d=watchNation();
  for(const [a,b] of [['"RRP"','"Was"'],['£1000','£1200'],['"GBP"','"CAD"'],['InStock','OutOfStock'],
      ['variant=42','variant=43'],['"MPN":"X126"','"MPN":"X125"'],['factory-fresh',''],['<button','<button disabled'],
      ['<main>','<main>'+data('https://shop.invalid/other')],['"category"','"itemCondition":"UsedCondition","category"']]){
    const r=await scan('watchnation',card,d.replace(a,b));assert.equal(r.offers.length,0,a);
  }
});
test('Shop discovery refuses foreign origins, query parameters, malformed handles and below-threshold prices',async()=>{
  for(const c of [card.replace(path,'https://elsewhere.invalid'+path),card.replace(path,path+'?add=3'),
     card.replace(path,'/products/../../checkout'),card.replace('£600','£850.01'),card.replace(title,'Ex-display '+title)]){
    const r=await scan('watchnation',c,watchNation());
    assert.equal(r.seen.length,1);assert.equal(r.offers.length,0);
  }
});
const fgPrice='<span ref="price">£600</span><span ref="comparePrice">£1000</span>';
const fgVariant=(card:boolean)=>'<script type="application/json" id="product-json'+(card?'-6':'')+'">'+
  JSON.stringify({id:6,title:'Steel Watch X126',variants:[{id:42,sku:ref,inventory_quantity:1,inventory_policy:'deny',
    available:true,inventory_management:'shopify',price:60000,compare_at_price:100000,rrp_price_cents:100000,rrp_price:'£1000'}]})+'</script>';
const fgCard='<a href="'+path+'" data-product-card-price-link>'+fgPrice+'</a>'+fgVariant(true);
const fgPage=()=>{
  const url=detailUrl('francis-gaye');
  return wrap(url,data(url,{name:'Steel Watch X126'})+fgVariant(false)+'<h1>'+title+'</h1>'+
    '<span ref="dynamic-source">X126</span> Official UK Stockist Official Manufacturer\'s Warranty '+fgPrice+
    '<div data-current-variant="42"><span ref="rrp-label">RRP</span> <span ref="rrp-price">£1000</span></div>'+
    '<inventory-status><span class="inventory-status-low-stock"></span><span class="inventory-status-sold-out hidden"></span></inventory-status>'+
    '<input type="hidden" name="id" value="42"><button ref="addToCartButton" type="submit">Buy</button>');
};
test('Francis & Gaye requests and verifies UK pricing for both collection and product pages',async()=>{
  const id='francis-gaye',r=await scan(id,fgCard,fgPage());
  assert.deepEqual(r.seen,[listing(id)+'?country=GB',detailUrl(id)+'?country=GB']);
  assert.equal(r.offers[0].url,detailUrl(id));
  assert.equal((await scan(id,fgCard,fgPage()+'<script>Shopify.country="US";</script>')).offers.length,0);
  const result=await scanExtraShop(id,async()=>wrap(listing(id),fgCard).replace('"GBP"','"EUR"'),at);
  assert.equal(result.checked,0);
  assert.match(result.issue!,/UK delivery market/);
});
test('Francis & Gaye requires matching inventory and RRP on the card and on the same variant detail page',async()=>{
  const d=fgPage();
  const r=await scan('francis-gaye',fgCard,d);assert.equal(r.offers.length,1);
  for(const [a,b] of [['"inventory_quantity":1','"inventory_quantity":0'],['"rrp_price_cents":100000','"rrp_price_cents":99000'],
    ['"id":6','"id":7'],['low-stock','out-of-stock'],['Official UK Stockist',''],['RRP</span>','Was</span>']]){
    assert.equal((await scan('francis-gaye',fgCard,d.replace(a,b))).offers.length,0,a);
  }
  assert.equal((await scan('francis-gaye',fgCard.replace('£600','£550'),d)).seen.length,1);
});
test('Berry’s regular prices stay in the private candidate queue even when new stock and the discount match',async()=>{
  const url=detailUrl('berrys');
  const body=wrap(url,data(url,{offers:[{'@type':'Offer',availability:'https://schema.org/InStock',priceCurrency:'GBP',price:600,sku:ref,name:title}]})+
    '<h1>'+title+'</h1><p class="main-details__identifier"> Code: X126 </p>This watch is brand new <strong>In stock</strong>'+
    '<span class="price-item price-item--sale text">£600</span><s class="price-item price-item--regular">£1000</s>'+
    '<button type="submit" name="add">Add To Bag</button>');
  const r=await scan('berrys',card,body);
  assert.equal(r.offers.length,0);assert.equal(r.candidates?.[0].previousPence,100000);
  for(const [a,b] of [['brand new','ex-display'],['In stock','Sold out'],['£1000','£999']]){
    assert.equal((await scan('berrys',card,body.replace(a,b))).candidates,undefined);
  }
});
test('Gatward and Hugh Rice can only supply private candidates with explicit new condition on a permitted detail page',async()=>{
  for(const id of ['gatward','hugh-rice']){
    const path=id==='gatward'?'/products/test-watch':'/test-watch.html';
    const url=new URL(path,listing(id)).href;
    const links='<a href="'+url+'">'+title+'</a><a href="https://example.invalid'+path+'">'+title+'</a>';
    const body=data(url,{itemCondition:'https://schema.org/NewCondition'})+'<h1>'+title+'</h1>In stock Special Price £600 Regular Price £1000<button>Add to bag</button>';
    for(const valid of [true,false]){
      const history:string[]=[];
      const r=await scanExtraShop(id,async link=>{
        history.push(link);
        return wrap(link,link===listing(id)?links:valid?body:body.replace('NewCondition','UsedCondition'));
      },at);
      assert.deepEqual(history,[listing(id),url]);assert.equal(r.offers.length,0);
      assert.equal(r.candidates?.length??0,valid?1:0);
    }
  }
});
test('Catalogue-only monitors never approve enquiry prices. Denied reads and unknown sources fail closed',async()=>{
  for(const id of ['dmr','boodles']){
    const r=await scan(id,'<a href="'+path+'">'+title+'</a>£20,000 Enquire','');
    assert.equal(r.checked,1);assert.equal(r.offers.length,0);assert.equal(r.complete,false);
  }
  await assert.rejects(scanExtraShop('gatward',async()=>{throw Error('RETAIL_DENIED')},at),/RETAIL_DENIED/);
  await assert.rejects(scanExtraShop('fake',async()=>'',at),/RETAIL_UNKNOWN/);
});

test('WatchNation checks the deepest nominal discounts first, stops on denial, and caps detail reads',async()=>{
  const links=Array.from({length:20},(_,i)=>card.replace(path,'/products/watch-'+i).replace('£600','£'+(800-i))).join('');
  for(const denied of [true,false]){
    const reads:string[]=[];
    const r=await scanExtraShop('watchnation',async url=>{
      if(url===listing('watchnation')+'?country=GB')return wrap(listing('watchnation'),links);
      reads.push(url);
      if(denied)throw Error('RETAIL_DENIED');
      return '';
    },at);
    assert.ok(reads[0].endsWith('/products/watch-19?country=GB'));
    assert.equal(reads.length,denied?1:12);
    assert.equal(r.offers.length,0);assert.equal(r.complete,false);
    if(denied)assert.match(r.issue!,/unavailable/);
  }
});
