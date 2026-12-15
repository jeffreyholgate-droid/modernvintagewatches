import { cleanOffer, pence, qualifyingDiscount } from './policy.js';
import type { RetailOffer } from './types.js';

const unavailable = /\b(?:ex[ -]?display|pre[ -]?(?:owned|order|loved)|refurbished|second[ -]?hand|back[ -]?order|open[ -]?box|out of stock|sold out|used watch)\b/i;
const visible = (s:string) => s.replace(/<!--[\s\S]*?-->|<(script|style|svg|template)\b[^>]*>[\s\S]*?<\/\1>/gi,' ').replace(/\s+/g,' ');
const text = (s:string) => s.replace(/<[^>]*>/g,' ').replace(/\s+/g,' ').trim();
const one = (s:string,re:RegExp) => {
  const matches = s.matchAll(re);
  const first = matches.next().value;
  return first && matches.next().done ? first[1] : '';
};

// Only accept a single primary product. Ignore unrelated JSON-LD breadcrumbs
// and organisations, never a second or ambiguous product.
function product(html:string) {
  try {
    const products = [];
    for (const m of html.replace(/<!--[\s\S]*?-->/g,'').matchAll(/<script\b[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/gi)){
      const raw = JSON.parse(m[1]);
      const nodes = raw?.['@graph'] ?? (Array.isArray(raw)?raw:[raw]);
      for(const node of nodes) if(node?.['@type']==='Product') products.push(node);
    }
    return products.length===1 ? products[0] : null;
  } catch {return null;}
}

// This Shopify theme renders all stock messages, including the hidden ones.
// Match the actual selected variant across the inventory JSON, JSON-LD and
// visible controls. A "compare at" price alone never supplies the RRP.
export function recheckFrancisGaye(previous:RetailOffer,html:string):RetailOffer|null {
  const {reference:ref,pricePence:price,rrpPence:rrp,url}=previous;
  if(!cleanOffer(previous)||previous.rrpConflict||!qualifyingDiscount(price,rrp)||
    previous.retailer!=='Francis & Gaye'||!ref||!/^([A-Z0-9]+-){3}[A-Z0-9]+$/.test(ref)||
    !url.endsWith('-'+ref.toLowerCase())||!previous.title.startsWith('Maurice Lacroix ')||
    !html.includes('Shopify.country = "GB";')||!html.includes('Shopify.currency = {"active":"GBP"')) return null;
  const p=product(html), o=p?.offers;
  if(p?.brand?.name!=='Maurice Lacroix'||p.sku!==ref||p.url!==url||!/\bwatch\b/i.test(p.name)||
    unavailable.test(p.name+' '+(p.description??''))||o?.['@type']!=='Offer'||o.priceCurrency!=='GBP'||
    pence(String(o.price))!==price||!/^https?:\/\/schema\.org\/InStock$/.test(o.availability)||
    [p,o].some(x=>x.itemCondition!==undefined&&!/^(?:https?:\/\/schema\.org\/)?NewCondition$/.test(x.itemCondition))) return null;
  let productData;
  try {productData=JSON.parse(one(html,/<script type="application\/json" id="product-json">([\s\S]*?)<\/script>/g));}
  catch {return null;}
  const v=productData?.variants?.[0];
  if(!v||!Array.isArray(productData.variants)||productData.variants.length!==1||productData.title!==p.name||
    !Number.isSafeInteger(v.id)||v.sku!==ref||o.url!==url+'?variant='+v.id||v.available!==true||
    !Number.isSafeInteger(v.inventory_quantity)||v.inventory_quantity<1||v.inventory_policy!=='deny'||
    v.price!==price||v.compare_at_price!==rrp||v.rrp_price_cents!==rrp||pence(String(v.rrp_price))!==rrp) return null;
  const page=visible(html);
  if(one(page,/<link rel="canonical" href="([^"]+)"/g)!==url||
    one(page,/<meta property="og:price:currency" content="([^"]+)"/g)!=='GBP'||
    pence(one(page,/<meta property="og:price:amount" content="([^"]+)"/g))!==price) return null;
  const main=page.split(/<h1\b[^>]*>/);
  if(main.length!==2||text(main[1].split('</h1>')[0])!==p.brand.name+' '+p.name) return null;
  const button=/<button ref="addToCartButton"[^>]*>/.exec(main[1]);
  if(!button||/\bdisabled\b/.test(button[0])||!button[0].includes('type="submit"')) return null;
  const panel=main[1].slice(0,button.index);
  if(!panel.includes('<span ref="dynamic-source">'+ref+'</span>')||!panel.includes('Official UK Stockist')||
    !panel.includes('<input type="hidden" name="id" value="'+v.id+'">')||
    !panel.includes('data-current-variant="'+v.id+'"')||
    pence(one(panel,/<span [^>]*ref="price"[^>]*>(£[\d,.]+)<\/span>/g))!==price||
    pence(one(panel,/<span ref="rrp-label">RRP<\/span> <span ref="rrp-price"[^>]*>(£[\d,.]+)<\/span>/g))!==rrp) return null;
  const inventory=one(panel,/<inventory-status\b[^>]*>(.*?)<\/inventory-status>/g);
  const states=[...inventory.matchAll(/<span class="inventory-status-([^"]+)"[^>]*>/g)]
    .filter(m=>!/\bhidden\b/.test(m[0]));
  if(states.length!==1||!/^(in-stock|low-stock)\b/.test(states[0][1])) return null;
  return {...previous,checkedAt:new Date().toISOString()};
}

// The two approved dealer pages show a prior price, so a fresh UK
// manufacturer check is mandatory. Neither URL is supplied by the client.
const astrons = [
  {ref:'SSJ013J1',dealer:'Seiko-Astron-GPS-Solar-41mm-Mens-Watch-Blue-SSJ013J1/p/17401075',
    model:'astron-gps-solar-sapphire-blue-crystal-box-ssj013j1'},
  {ref:'SSH177J1',dealer:'Seiko-Astron-GPS-Solar-Dual%2BTime-Chronograph-44mm-Mens-Watch-Silver-SSH177J1/p/17401074',
    model:'astron-gps-solar-dual-time-chronograph-in-silvery-grey-ssh177'},
];
export function seikoPage(previous:RetailOffer) {
  const entry=astrons.find(x=>previous.reference===x.ref&&previous.url==='https://www.watches-of-switzerland.co.uk/'+x.dealer);
  if(entry&&previous.retailer==='Watches of Switzerland'&&previous.title.startsWith('Seiko Astron ')&&
    previous.rrpEvidence.startsWith('Seiko UK RRP ')) return 'https://www.seikoboutique.co.uk/product/'+entry.model+'/';
}

export function recheckSeiko(previous:RetailOffer,html:string,brandHtml?:string):RetailOffer|null {
  const manufacturer=seikoPage(previous);
  if(!manufacturer||!brandHtml||!cleanOffer(previous)||previous.rrpConflict||
    !qualifyingDiscount(previous.pricePence,previous.rrpPence))return null;
  const {reference:ref,pricePence:price,rrpPence:rrp,url}=previous;
  const p=product(brandHtml),o=p?.offers?.[0],spec=o?.priceSpecification?.[0];
  if(p?.sku!==ref||p.mpn!==ref||p.url!==manufacturer||p.brand?.name!=='Seiko'||
    !Array.isArray(p.offers)||p.offers.length!==1||o?.['@type']!=='Offer'||o.url!==manufacturer||
    !Array.isArray(o.priceSpecification)||o.priceSpecification.length!==1||
    spec?.['@type']!=='UnitPriceSpecification'||spec.priceCurrency!=='GBP'||spec.valueAddedTaxIncluded!==true||
    pence(String(spec.price))!==rrp||[o.priceValidUntil,spec.validThrough].some(date=>
      typeof date!=='string'||!/^\d{4}-\d\d-\d\d$/.test(date)||date<new Date().toISOString().slice(0,10)))return null;
  const brand=visible(brandHtml);
  const list=text(one(brand,/<p class="price">(.*?)<\/p>/g)).replace('&pound;','£');
  if(one(brand,/<span class="sku">([^<]+)<\/span>/g)!==ref||!list.startsWith('£')||pence(list)!==rrp)return null;
  const page=visible(html),id=url.slice(url.lastIndexOf('/')+1);
  const detail=one(page,/(<div class="datalayer dataLayerProduct"[^>]+>)/g);
  const heading=one(page,/(<h1\b[^>]*>.*?<\/h1>)/g);
  const name=one(detail,/data-product-name="([^"]+)"/g);
  // The reviewed Dual-Time URL has %2B where its canonical link uses a literal plus.
  const canonical=one(page,/<link rel="canonical" href="([^"]+)"/g);
  if(!name.startsWith('Astron ')||unavailable.test(name)||(canonical!==url&&canonical!==url.replace('%2B','+'))||
    !detail.includes('data-product-id="'+id+'"')||!detail.includes('data-product-type="Watches"')||
    !detail.includes('data-product-brand="Seiko"')||!detail.includes('data-product-stock-status="In Stock"')||
    !heading.includes('data-code="'+id+'"')||text(heading)!=='Seiko '+name+' MPN: '+ref||
    pence(one(detail,/data-product-price="([^"]+)"/g))!==price)return null;
  const prices=[...page.matchAll(/class="productPrice salePrice[^"]*"> (£[\d,.]+) <span [^>]*class="productWasPrice">(£[\d,.]+)</g)];
  if(prices.length!==1||pence(prices[0][1])!==price||pence(prices[0][2])!==rrp)return null;
  const buttons=[...page.matchAll(/<button [^>]*class="addToCartButton [^>]*>/g)];
  if(!buttons.length||buttons.some(b=>/\bdisabled\b/.test(b[0])||!/\binStock\b/.test(b[0])))return null;
  return {...previous,checkedAt:new Date().toISOString()};
}
