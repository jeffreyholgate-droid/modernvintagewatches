import type { RetailRead } from './retail-read.js';
import type { RetailOffer, RetailScan } from './types.js';
import { cleanOffer, pence, qualifyingDiscount } from './policy.js';
import { isUkJuraMarket as isUkMarket } from './jura.js';

const shop = 'https://www.cwsellors.co.uk';
const collections = ['luxury-watches','designer-watches'];
const reject = /\b(?:pre[ -]?(?:owned|order|loved)|ex[ -]?display|display model|used watch|refurbished|archive|enquire only|shop soiled|returned stock|unworn|second[ -]?hand|watch (?:strap|box|winder)|strap only)\b/i;

// The visible collection cards are rendered in the browser. Confirm that the
// shop's current card template labels these specific amounts RRP and Now.
// Never evaluate the asset or trust a compare-at price without its label.
function labelled(template: string) {
  return /r=t\?t\.compare_at_price:e\.compare_at_price,s=t\?t\.price:e\.price;.{0,165}e\.hasSale&&s<r\?.{0,145}children:\["RRP ".{0,36}amount:r,.{0,138}children:\["Now ".{0,36}amount:s,/.test(template);
}

function block(html:string, id:'productjson'|'product-data') {
  if (!isUkMarket(html)) throw Error('UK_PRICE');
  const json = html.split('<script id="'+id+'" type="application/json">')[1]?.split('</script>')[0];
  if (!json) throw Error('PRODUCT_FORMAT');
  return JSON.parse(json);
}

type Card = { handle:string; title:string; id:number; variant:number; sku:string; price:number; rrp:number };
function watch(row:any, stock:any):Card|null {
  if (row?.type!=='Watch' || row.available!==true || row.variants?.length!==1 ||
      typeof row.handle!=='string' || !/^[a-z0-9-]{2,180}$/.test(row.handle) ||
      typeof row.title!=='string' || !Number.isSafeInteger(row.id) || !Array.isArray(row.tags) ||
      !qualifyingDiscount(row.price,row.compare_at_price)) return null;
  const v=row.variants[0];
  if (!v || !Number.isSafeInteger(v.id) || !stock || stock[v.id]!==true ||
      typeof v.sku!=='string' || !v.sku || /^PRE/i.test(v.sku) ||
      v.price!==row.price || v.compare_at_price!==row.compare_at_price || v.available!==true ||
      v.inventory_management!=='shopify' || v.inventory_policy!=='deny' || v.taxable!==true ||
      !Number.isInteger(v.inventory_quantity) || v.inventory_quantity<1 ||
      reject.test([row.handle,row.title,row.vendor,...row.tags,row.description].join(' '))) return null;
  return {handle:row.handle,title:row.title,id:row.id,variant:v.id,sku:v.sku,price:v.price,rrp:v.compare_at_price};
}

async function scanSellors(read:RetailRead):Promise<RetailScan> {
  const offers:RetailOffer[]=[];
  const seen=new Set<number>(), cards:Card[]=[];
  let asset='';
  let issue='Partial scan of the luxury and designer watch collections. Stock and UK prices checked on individual product pages.';
  try {
    for(const slug of collections){
      for(let page=1;page<=4;page++){
        const path='/collections/'+slug;
        const html=await read(shop+path+'?'+(page>1?'page='+page+'&':'')+'country=GB');
        const data=block(html,'productjson');
        const link=/src="(\/\/www\.cwsellors\.co\.uk\/cdn\/shop\/t\/\d+\/assets\/scripts-main\.min\.js\?v=\d+)"/.exec(html)?.[1];
        if (!link || (asset && asset!==link) || data.collection?.handle!==slug ||
            data.collection?.currentPage!==String(page) || data.collection.hideSaleProducts!==false ||
            !Array.isArray(data.products) || !data.products.length || data.products.length>100 ||
            !html.includes('supplied directly from the manufacturer')) throw Error('CATALOGUE');
        if(!asset) {
          if(!labelled(await read('https:'+link))) throw Error('PRICE_LABELS');
          asset=link;
        }
        for(const product of data.products){
          if(product?.type!=='Watch'||!Number.isSafeInteger(product.id)||seen.has(product.id)) continue;
          seen.add(product.id);
          const card=watch(product,data.products_stock?.[product.id]);
          if(card) cards.push(card);
        }
        if(data.collection.nextUrl!==path+'?page='+(page+1)) break;
      }
    }
    // Leave room for the collection pages and one price template in the reader budget.
    cards.sort((a,b)=>a.price/a.rrp-b.price/b.rrp);
    for(const card of cards.slice(0,16)){
      const url=shop+'/products/'+card.handle;
      const detail=await read(url+'?country=GB');
      const data=block(detail,'product-data');
      const item=watch(data.product,data.product_stock);
      if(!item || item.id!==card.id || item.variant!==card.variant || item.sku!==card.sku ||
          item.handle!==card.handle || item.price!==card.price || item.rrp!==card.rrp ||
          item.title!==card.title || data.metafields?.exclude_uk!==false ||
          !detail.includes('property="og:url" content="'+url+'"') ||
          !detail.includes('property="og:product:price:currency" content="GBP"') ||
          !detail.includes('name="twitter:data2" content="In stock!"') ||
          pence(/property="og:product:price:amount" content="([\d.]+)"/.exec(detail)?.[1]??'')!==card.price) continue;
      // A price-match widget on this storefront can repeat the offer amount
      // as RRP. Keep these leads out of the margin shortlist pending review.
      const rrpConflict=detail.includes('/pages/price-match-promise');
      const caution=rrpConflict?' The price match form can show a different figure. Verify with the manufacturer.':'';
      const offer=cleanOffer({retailer:'CW Sellors',url,title:item.title,pricePence:item.price,rrpConflict,
        rrpPence:item.rrp,rrpEvidence:'RRP £'+(item.rrp/100).toFixed(2)+' on the UK sale card. Both prices match the product data.'+caution,
        condition:'new',inStock:true,checkedAt:new Date().toISOString()});
      if(offer) offers.push(offer);
    }
  } catch(e) {
    if (!seen.size && e instanceof Error && e.message.startsWith('RETAIL_')) throw e;
    issue='Partial CW Sellors check. Confirm the UK catalogue, RRP labels and stock before relying on these results.';
  }
  return {checked:seen.size,offers,complete:false,issue};
}

export const shopifyUK:Record<string,(read:RetailRead)=>Promise<RetailScan>>={'cw-sellors':scanSellors};
