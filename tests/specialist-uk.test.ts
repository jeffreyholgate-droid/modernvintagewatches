import test from 'node:test';
import assert from 'node:assert/strict';
import {specialistUK} from '../server/retailers/specialist-uk.js';

function check(id:string, sale:string, detail:string) {
  let calls=0;
  return specialistUK[id](async url=>{
    assert.match(url,/^https:\/\/www\./);
    assert.ok(++calls<=2);
    return calls===1?sale:detail;
  });
}

test('Chapelle compares the sale and item page, then requires one new, in-stock UK offer for that SKU',async()=>{
  const price='<span>£85.00</span><span>RRP &pound;100</span>';
  const sale='<div class="product-display-box "><a class="image-hover-zoom-wrapper" href="/Example-Watch-W12345">Watch</a>'+
    '<div class="product-prices">'+price+'</div><div class="product-actions">';
  const detail='<div class="prices-and-rating">'+price+'<div class="product-rating">Delivery to UK'+
    '<script type="application/ld+json">'+JSON.stringify({'@type':'Product',name:'Example Watch',sku:'W12345',
      offers:[{price:'85',priceCurrency:'GBP',url:'https://www.chapelle.co.uk/Example-Watch-W12345',
        itemCondition:'NewCondition',availability:'https://schema.org/InStock'}]})+'</script>';
  assert.equal((await check('chapelle',sale,detail)).offers.length,1);
  for(const change of [['NewCondition','UsedCondition'],['RRP','Was'],['InStock','OutOfStock'],['GBP','EUR'],
    ['Delivery to UK','Overseas'],['£85','£84'],['W12345','W99999']])
    assert.equal((await check('chapelle',sale,detail.replace(change[0],change[1]))).offers.length,0);
});

test('WATCHO verifies delivery market, watch identity, new condition, stock and both VAT-inclusive prices',async()=>{
  const url='https://www.watcho.co.uk/watches/example-watch/';
  const prices='<span data-product-price-with-tax class="price">£60</span> RRP <span data-product-rrp-with-tax class="price">£100</span>';
  const sale='<article class="relative card " data-product-url="'+url+'">Example Watch'+prices+'</article>';
  const detail='<div class="productView relative" data-product-brand="Example"><meta property="og:url" content="'+url+'"><meta property="product:price:amount" content="60">'+
    '<meta property="product:price:currency" content="GBP"><h1 class="productView-title">Example Watch</h1>'+
    '<span data-copy-ref="AB123"></span>'+prices+'<meta itemprop="currency" content="GBP">'+
    '<meta itemprop="addressCountry" content="GB"><meta itemprop="availability" content="https://schema.org/InStock">'+
    '<meta itemprop="itemCondition" content="https://schema.org/NewCondition"><span class="add-to-cart-in-stock">✓ In stock</span>';
  const scan=await check('watcho',sale,detail);
  assert.equal(scan.offers[0]?.reference,'AB123');
  assert.equal(scan.offers[0]?.title,'Example watch AB123');
  assert.equal(scan.complete,false);
  for(const change of [['RRP','Was'],['NewCondition','UsedCondition'],['InStock','OutOfStock'],['"GB"','"US"'],
    ['£100','£125'],['example-watch','different-watch'],['Example Watch','Pre-Owned Watch']])
    assert.equal((await check('watcho',sale,detail.replace(change[0],change[1]))).offers.length,0);
  assert.equal((await check('watcho',sale.replace('www.watcho.co.uk','invalid.example'),detail)).checked,0);
});

test('WatchShop requires an explicit RRP field label, localised amount pair, matching ticket price and current variant',async()=>{
  const label='\\"ticketPriceLabel\\":\\"RRP\\"';
  const price='<p data-testid="price" data-testvalue="5900"><span>£59</span><span><span data-testid="ticket-price" data-testvalue="10000">£100</span></span></p>';
  const path='/example-watch-123456', url='https://www.watchshop.com'+path;
  const sale=label+'<a data-testid="product-card" href="'+path+'#colcode=12345678">Example Watch'+price+'</a>';
  const itemCondition='https://schema.org/NewCondition', sku='12345678';
  const detail=label+price+'"price":{"value":{"centAmount":5900,"currency":"GBP"}},"ticketPrice":{"value":{"centAmount":10000,"currency":"GBP"}}'+
    '<script type="application/ld+json">'+JSON.stringify({'@type':'Product',sku,name:'Example Watch',url,itemCondition,
      offers:{sku,itemCondition,priceCurrency:'GBP',price:59,url,availability:'https://schema.org/InStock',
        shippingDetails:{shippingDestination:{addressCountry:'GB'}}}})+'</script>';
  assert.equal((await check('watchshop',sale,detail)).offers[0]?.rrpPence,10000);
  for(const change of [['RRP','Was'],['12345678','12345679'],['InStock','OutOfStock'],['£59','£57'],
    ['"GB"','"US"'],['"centAmount":10000','"centAmount":9999'],['NewCondition','UsedCondition']])
    assert.equal((await check('watchshop',sale,detail.replace(change[0],change[1]))).offers.length,0);
  assert.equal((await check('watchshop',sale.replace('RRP','Was'),detail)).offers.length,0);
});

test('Banks Lyon does not treat ex-display, unworn or unlabelled discounts as new offers',async()=>{
  const info=JSON.stringify({item_category:'Diving Watches',stockstatus:'instock',sku:'A12',price:55,productlink:'https://www.bankslyon.co.uk/example-watch/'});
  const sale='<html lang="en-GB"><script>const gtm4wp_currency = "GBP";</script><p class="stock in-stock">In stock</p>'+
    '<span data-gtm4wp_product_data=\''+info+'\'></span>Unworn/ Ex-Display RRP £100';
  for (const page of [sale,sale.replace('Unworn/ Ex-Display RRP','Was')]) {
    let count=0;
    const scan=await specialistUK['banks-lyon'](async()=>{count++;return page;});
    assert.equal(count,1);
    assert.equal(scan.checked,1);
    assert.equal(scan.offers.length,0);
  }
});
