import assert from 'node:assert/strict';
import test from 'node:test';
import { shopifyUK } from '../server/retailers/shopify-uk.js';

const origin='https://www.cwsellors.co.uk';
const script='/cdn/shop/t/1/assets/scripts-main.min.js?v=123';
const product='/products/test-watch';
const market='Shopify.country = "GB"; Shopify.currency = {"active":"GBP"};';
const code='r=t?t.compare_at_price:e.compare_at_price,s=t?t.price:e.price; e.hasSale&&s<r?children:["RRP ",jsx(Price,{amount:r,taxable:a})],children:["Now ",jsx(Price,{amount:s,taxable:a})]';
const item={
  id:1,handle:'test-watch',type:'Watch',title:'Test Watch',tags:[],available:true,price:60000,compare_at_price:100000,
  variants:[{id:2,sku:'TEST',price:60000,compare_at_price:100000,inventory_management:'shopify',inventory_policy:'deny',
    inventory_quantity:1,available:true,taxable:true}],
};
const card=(handle:string)=>market+' supplied directly from the manufacturer <script src="/'+'/www.cwsellors.co.uk'+script+'"></script>'+
  '<script id="productjson" type="application/json">'+JSON.stringify({products:[item],products_stock:{1:{2:true}},
    collection:{handle,currentPage:'1',hideSaleProducts:false}})+'</script>';
const page=market+'<meta property="og:url" content="'+origin+product+'"><meta property="og:product:price:currency" content="GBP">'+
  '<meta name="twitter:data2" content="In stock!"><meta property="og:product:price:amount" content="600.00">'+
  '<script id="product-data" type="application/json">'+JSON.stringify({product:item,product_stock:{2:true},metafields:{exclude_uk:false}})+'</script>';
async function scan(override:{label?:string;detail?:string;change?:(s:string)=>string}={}){
  const calls:string[]=[];
  const result=await shopifyUK['cw-sellors'](async url=>{
    calls.push(url);
    if(url===origin+script) return override.label??code;
    if(url===origin+product+'?country=GB') return override.detail??page;
    const match=/^\/collections\/(designer-watches|luxury-watches)\?country=GB$/.exec(url.slice(origin.length));
    if(!match) throw Error('unexpected request');
    const html=card(match[1]);
    return override.change?.(html)??html;
  });
  return {...result,calls};
}

test('CW Sellors checks the UK card label and individual stock, deduplicates across collections and declares partial coverage',async()=>{
  const result=await scan();
  assert.equal(result.complete,false);
  assert.equal(result.offers.length,1);
  assert.equal(result.checked,1);
  assert.equal(result.calls.length,4);
  assert.equal(result.offers[0].url,origin+product);
  assert.equal(result.offers[0].rrpPence,100000);
  assert.match(result.offers[0].rrpEvidence,/RRP £1000/);
  const warning=await scan({detail:page+'<a href="/pages/price-match-promise">'});
  assert.equal(warning.offers[0].rrpConflict,true);
});

test('CW Sellors rejects a previous price, reversed labels, foreign markets, stale prices, stock conflicts and used watches',async()=>{
  for(const label of [code.replace('RRP','Was'),code.replace('amount:r','amount:s'),'']) assert.equal((await scan({label})).offers.length,0);
  for(const detail of [page.replace('"GB"','"US"'),page.replace('"exclude_uk":false','"exclude_uk":true'),
    page.replace('600.00','590.00'),page.replace('"2":true','"2":false'),page.replace('"inventory_quantity":1','"inventory_quantity":0'),
    page.replace('"tags":[]','"tags":["PRE-OWNED"]'),page.replace('In stock!','Unavailable')]) {
    assert.equal((await scan({detail})).offers.length,0);
  }
  for(const change of [(s:string)=>s.replace('GBP','USD'),(s:string)=>s.replace('www.cwsellors.co.uk','untrusted.invalid'),
    (s:string)=>s.replace('test-watch','../../checkout'),(s:string)=>s.replace('Test Watch','Ex-display Test Watch')]) {
    const result=await scan({change});
    assert.equal(result.offers.length,0);
    assert.equal(result.calls.some(url=>url.includes('checkout')||url.includes('untrusted')),false);
  }
});
