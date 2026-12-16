import type {RetailRead} from './retail-read.js';
import type {RetailScan, RetailOffer, RetailCandidate as Candidate} from './types.js';
import {directory} from './directory.js';
import {pence, qualifyingDiscount, cleanOffer} from './policy.js';
import {isUkJuraMarket} from './jura.js';

const supported = new Set(['francis-gaye','watchnation','berrys','boodles','dmr','hugh-rice','gatward']);
const excluded = /\b(?:pre[ -]?(?:owned|loved|order)|ex[ -]?(?:display|demo)|shop soiled|used watch|display (?:stock|model)|unworn|refurbished|reconditioned|second[ -]?hand|open[ -]?box|watch (?:winder|box)|strap only|replacement strap|back[ -]?order|sold out|out of stock|enquiry only|desk clock)\b/i;
const pathRE = /^\/products\/[a-z0-9][a-z0-9-]{2,190}$/;
const visible = (s:string) => s.replace(/<!--[\s\S]*?-->|<(script|style|svg|template)\b[^>]*>[\s\S]*?<\/\1>/gi,' ').replace(/\s+/g,' ');
const plain = (s:string) => s.replace(/<[^>]*>/g,' ').replace(/&amp;/g,'&').replace(/&#39;|&apos;/g,"'").replace(/&nbsp;/g,' ').replace(/\s+/g,' ').trim();
const unique = (s:string, pattern:RegExp) => {
  const all = s.matchAll(pattern);
  const first = all.next().value;
  return first && all.next().done ? first[1] : '';
};
const main = (page:string) => page.split(/<main\b[^>]*>/i).at(-1)!.split(/<\/main>/i)[0];
const canonical = (page:string) => unique(page,/<link rel="canonical" href="([^"]+)"/g);
type Card = {path:string;price:number;previous:number;product?:number;variant?:number;sku?:string};

function selectedVariant(data:any) {
  if(!Array.isArray(data?.variants)||data.variants.length!==1)return;
  const v=data.variants[0];
  if(!Number.isSafeInteger(data.id)||!Number.isSafeInteger(v?.id)||v.available!==true||
    !Number.isSafeInteger(v.inventory_quantity)||v.inventory_quantity<1||v.inventory_policy!=='deny'||
    v.inventory_management!=='shopify'||typeof v.sku!=='string'||!v.sku||
    !qualifyingDiscount(v.price,v.rrp_price_cents)||v.compare_at_price!==v.rrp_price_cents||
    pence(String(v.rrp_price))!==v.rrp_price_cents)return;
  return v;
}

function francisCards(html:string) {
  const cards:Card[]=[];
  const parts=main(html.replace(/<!--[\s\S]*?-->/g,'')).replace(/\s+/g,' ')
    .split(/<a href="(\/products\/[a-z0-9-]+)"[^>]*data-product-card-price-link\s*>/g);
  for(let i=1;i<parts.length;i+=2){
    const path=parts[i], raw=parts[i+1];
    const data=/<script type="application\/json" id="product-json-(\d+)">([^<]+)<\/script>/.exec(raw);
    if(!data||!pathRE.test(path))continue;
    try{
      const row=JSON.parse(data[2]), v=selectedVariant(row);
      if(!v||data[1]!==String(row.id)||excluded.test(path+' '+row.title))continue;
      const panel=raw.split('</a>')[0];
      if(pence(unique(panel,/ref="price"[^>]*>(£[\d,.]+)</g))!==v.price||
        pence(unique(panel,/ref="comparePrice"[^>]*>(£[\d,.]+)</g))!==v.rrp_price_cents)continue;
      cards.push({path,product:row.id,variant:v.id,sku:v.sku,price:v.price,previous:v.rrp_price_cents});
    }catch{continue;}
  }
  return cards;
}

function pair(html:string){
  const price=pence(unique(html,/Sale price<\/span>\s*(£[\d,.]+)<\/sale-price>/g));
  const previous=pence(unique(html,/Regular price<\/span>\s*(£[\d,.]+)<\/compare-at-price>/g));
  return {price,previous};
}
function regularCards(panel:string) {
  const cards:Card[]=[];
  for(const m of panel.matchAll(/<product-card\b[^>]*>(.*?)<\/product-card>/g)){
    const urls=new Set(Array.from(m[1].matchAll(/href="(\/products\/[^"]+)"/g),x=>x[1]));
    const path=urls.values().next().value;
    if(urls.size!==1||!path||!pathRE.test(path)||excluded.test(path+' '+plain(m[1])))continue;
    const prices=pair(m[1]);
    // A discount against the regular ticket can only nominate a page to check.
    if(qualifyingDiscount(prices.price,prices.previous))cards.push({path,...prices});
  }
  return cards;
}

function singleProduct(html:string){
  const products=[];
  for(const m of html.replace(/<!--[\s\S]*?-->/g,'').matchAll(/<script\b[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/gi)){
    const doc=JSON.parse(m[1]);
    for(const node of doc?.['@graph']??(Array.isArray(doc)?doc:[doc]))if(node?.['@type']==='Product')products.push(node);
  }
  return products.length===1 ? products[0] : null;
}

function detail(id:string, card:Card, url:string, retailer:string, html:string, checkedAt:string):RetailOffer|Candidate|null{
  const page=visible(html);
  if(!isUkJuraMarket(html)||canonical(page)!==url)return null;
  const p=singleProduct(html);
  const o=Array.isArray(p?.offers)?(p.offers.length===1?p.offers[0]:null):p?.offers;
  if(!p||o?.['@type']!=='Offer'||o.priceCurrency!=='GBP'||pence(String(o.price))!==card.price||
    !/^https?:\/\/schema\.org\/InStock$/.test(o.availability)||
    [o,p].some(x=>x.itemCondition!==undefined&&!/^(?:https?:\/\/schema\.org\/)?NewCondition$/.test(x.itemCondition))||
    (o.priceValidUntil!==undefined&&(!/^\d{4}-\d\d-\d\d$/.test(o.priceValidUntil)||o.priceValidUntil<checkedAt.slice(0,10)))||
    excluded.test([p.name,p.description,o.name].join(' ')))return null;
  const body=main(page);
  const title=plain(unique(body,/<h1\b[^>]*>(.*?)<\/h1>/g));
  if(!/\b(?:smart)?watch\b/i.test(title)||excluded.test(title)||title.length>200)return null;
  if(id==='berrys'){
    const ref=unique(body,/<p class="main-details__identifier">\s*Code:\s*([^< ]+) /g);
    const button=unique(body,/(<button [^>]*type="submit" name="add"[^>]*>)/g);
    if(!ref||ref.length>100||ref!==o.sku||p['@id']!==url+'#product'||!title.endsWith(o.name)||
      !body.includes('This watch is brand new')||!body.includes('<strong>In stock</strong>')||
      !button||/\bdisabled\b/.test(button)||
      pence(unique(body,/class="price-item price-item--sale [^"]*">\s*(£[\d,.]+)\s*</g))!==card.price||
      pence(unique(body,/<s class="price-item price-item--regular">\s*(£[\d,.]+)\s*</g))!==card.previous)return null;
    // The storefront calls this a regular price. Never pass it to cleanOffer as RRP.
    return {title,url,reference:ref,pricePence:card.price,previousPence:card.previous};
  }
  const ref=p.sku;
  if(typeof ref!=='string'||!ref||p.url!==url||p.category!=='Watches'||typeof p.brand?.name!=='string'||
    typeof o.url!=='string'||!o.url.startsWith(url+'?variant=')||!/^\d+$/.test(o.url.slice(url.length+9)))return null;
  const variant=o.url.slice(url.length+9);
  if(!body.includes('<input type="hidden" name="id" value="'+variant+'">'))return null;
  if(id==='francis-gaye'){
    const data=JSON.parse(unique(html,/<script type="application\/json" id="product-json">([^<]*)<\/script>/g));
    const v=selectedVariant(data);
    const button=/<button ref="addToCartButton"[^>]*>/.exec(body);
    if(!v||data.id!==card.product||v.id!==card.variant||String(v.id)!==variant||ref!==v.sku||ref!==card.sku||
      v.price!==card.price||v.rrp_price_cents!==card.previous||p.name!==data.title||
      title!==p.brand.name+' '+p.name||!button||/\bdisabled\b/.test(button[0])||!button[0].includes('type="submit"'))return null;
    const panel=body.slice(0,button.index);
    const stock=unique(panel,/<inventory-status\b[^>]*>(.*?)<\/inventory-status>/g);
    const states=[...stock.matchAll(/<span class="inventory-status-([^"]+)"[^>]*>/g)].filter(m=>!/\bhidden\b/.test(m[0]));
    if(states.length!==1||!/^(in-stock|low-stock)\b/.test(states[0][1])||
      !panel.includes('Official UK Stockist')||!panel.includes("Official Manufacturer's Warranty")||
      !panel.includes('data-current-variant="'+variant+'"')||!panel.includes('ref="dynamic-source">'+ref+'</span>')||
      pence(unique(panel,/ref="price"[^>]*>(£[\d,.]+)</g))!==card.price||
      pence(unique(panel,/<span ref="rrp-label">RRP<\/span> <span ref="rrp-price"[^>]*>(£[\d,.]+)</g))!==card.previous)return null;
  }else if(id==='watchnation'){
    const spec=JSON.parse(unique(body,/<div id="product-specs-data"[^>]*>([^<]+)<\/div>/g));
    const prices=pair(unique(body,/<price-list class="price-list price-list--product">(.*?)<\/price-list>/g));
    const button=unique(body,/(<button type="submit"[^>]*>)Add to cart/g);
    const copy=plain(body),gtin=spec.GTIN??spec.EAN??spec.gtin;
    // Some UK pages use a GTIN instead of the MPN.
    const match=spec.MPN!==undefined ? spec.MPN===ref
      : /^\d{12,14}$/.test(String(gtin))&&String(gtin)===String(p.gtin)&&title.endsWith(' '+ref);
    const newSupply=copy.includes('factory-fresh')||
      (copy.includes('Official UK Authorised Retailer')&&copy.includes('brand-new and unused condition')&&
        (copy.includes('purchase directly from the manufacturer')||copy.includes('authorised dealer for '+spec.Brand)));
    if(!newSupply||!button||/\bdisabled\b/.test(button)||title!==p.name||spec.Brand!==p.brand.name||!match||spec.SKU!==ref||
      !/Manufacturer['’]s Warranty/i.test(spec.Guarantee??spec.Warranty)||!body.includes('class="wn-delivery__stock">In stock</span>')||
      !body.includes('SKU: '+ref+'<')||
      pence(String(spec.RRP))!==card.previous||prices.previous!==card.previous||prices.price!==card.price)return null;
  }else return null;
  return cleanOffer({retailer,url,title,reference:ref,pricePence:card.price,rrpPence:card.previous,
    rrpEvidence:'RRP £'+(card.previous/100).toFixed(2)+' in the UK '+(id==='watchnation'?'product specification panel.':'selected variant and RRP fields.'),
    inStock:true,condition:'new',checkedAt});
}

// A restricted catalogue may later return a normal page. Only inspect clearly
// marked, same-store watch links, then require product-specific evidence. This
// fallback can create private review leads only, never a confirmed RRP offer.
function watchPaths(id:string,root:string,panel:string){
  const paths=new Set<string>();
  for(const link of panel.matchAll(/<a\b[^>]*\bhref="([^"]+)"[^>]*>(.*?)<\/a>/gi)){
    const href=link[1].startsWith(root+'/')?link[1].slice(root.length):link[1];
    const title=plain(link[2]);
    if(!/\b(?:smart)?watch\b/i.test(title)||excluded.test(title+' '+href))continue;
    if(id==='hugh-rice' ? !/^\/[a-z0-9-]+watch[a-z0-9-]*\.html$/i.test(href) : !pathRE.test(href))continue;
    paths.add(href);
  }
  return paths;
}
function candidateOnly(url:string,html:string,checkedAt:string):Candidate|null{
  const page=visible(html),body=main(page);
  if(canonical(page)!==url)return null;
  const product=singleProduct(html);
  const offer=Array.isArray(product?.offers)?(product.offers.length===1?product.offers[0]:null):product?.offers;
  const title=plain(unique(body,/<h1\b[^>]*>(.*?)<\/h1>/g));
  if(offer?.['@type']!=='Offer'||offer.priceCurrency!=='GBP'||!/^https?:\/\/schema\.org\/InStock$/.test(offer.availability)||
    (offer.priceValidUntil!==undefined&&(!/^\d{4}-\d\d-\d\d$/.test(offer.priceValidUntil)||offer.priceValidUntil<checkedAt.slice(0,10)))||
    (product.url!==url&&offer.url!==url)||typeof product.sku!=='string'||!product.sku||product.sku.length>100||
    !title||title.length>200||title!==product.name||!/\b(?:smart)?watch\b/i.test(title)||
    excluded.test(title+' '+url+' '+product.description))return null;
  const conditions=[product.itemCondition,offer.itemCondition].filter(x=>x!==undefined);
  if(!conditions.length||conditions.some(x=>!/^(?:https?:\/\/schema\.org\/)?NewCondition$/.test(x)))return null;
  const fromTitle=body.slice(body.indexOf('</h1>')+5);
  const button=/<button\b[^>]*>[^<]*(?:<span[^>]*>)?\s*Add to (?:cart|bag|basket)\b/i.exec(fromTitle);
  if(!button||/\bdisabled\b/i.test(button[0]))return null;
  const panel=plain(fromTitle.slice(0,button.index));
  if(excluded.test(panel)||!/\bin stock\b/i.test(panel))return null;
  const prices=[...panel.matchAll(/£\s*[\d,.]+/g)].map(m=>pence(m[0]));
  if(prices.length!==2||prices[0]!==pence(String(offer.price))||!qualifyingDiscount(prices[0],prices[1]))return null;
  if(!/\b(?:special|sale) price\s*£[\d,.]+\s+(?:regular price\s*)?£[\d,.]+/i.test(panel)&&
     !/\b(?:sale|now)\s*£[\d,.]+\s+£[\d,.]+/i.test(panel))return null;
  return {title,url,reference:product.sku,pricePence:prices[0],previousPence:prices[1]};
}

export async function scanExtraShop(id:string, read:RetailRead, checkedAt:string):Promise<RetailScan>{
  const shop=directory.find(d=>d.id===id);
  if(!shop||!supported.has(id))throw Error('RETAIL_UNKNOWN');
  const root=new URL(shop.url).origin;
  const url=shop.url;
  // A hosted scan may default to another delivery market. Request the UK
  // view independently on both collection and product pages. Keep canonical links clean.
  const market=id==='watchnation'||id==='francis-gaye'?'?country=GB':'';
  const offers:RetailOffer[]=[],candidates:Candidate[]=[];
  const result=(checked:number,issue:string):RetailScan=>({checked,offers,...(candidates.length?{candidates}:{}),complete:false,issue});
  const html=await read(url+market);
  const page=visible(html),panel=main(page);
  if(id!=='hugh-rice'&&!isUkJuraMarket(html)){
    return result(0,'The collection did not confirm a single UK delivery market and GBP pricing. Check manually or use an approved feed.');
  }
  if(canonical(page)!==url||!page.includes('<main')){
    return result(0,'The expected UK watch collection could not be verified. Check the source or use an approved feed.');
  }
  if(id==='gatward'||id==='hugh-rice'){
    const links=watchPaths(id,root,panel);
    let attempted=0,interrupted=false;
    for(const path of links){
      if(attempted>=10)break;
      attempted++;
      const link=root+path;
      let body:string;
      try{body=await read(link);}catch{interrupted=true;break;}
      try{
        const candidate=candidateOnly(link,body,checkedAt);
        if(candidate)candidates.push(candidate);
      }catch{continue;}
    }
    return result(links.size,'First page only. '+attempted+' watch checks attempted. Confirm UK RRP independently or use an approved feed.'+(interrupted?' Some pages were unavailable.':''));
  }
  const paths=new Set(Array.from(panel.matchAll(/href="(\/products\/[a-z0-9-]+)"/g),x=>x[1]).filter(x=>pathRE.test(x)));
  if(!paths.size)return result(0,'No product links found on the watch collection. Review the source and its layout.');
  if(id==='dmr'||id==='boodles'){
    const sale=/\b(?:RRP\b|sale price\b|recommended retail price\b|was £|save \d+%)/i.test(plain(panel))||/<(?:del|s|compare-at-price)\b/i.test(panel);
    return result(paths.size,sale?'Possible markdown on the watch collection. Verify RRP, condition and stock manually.':
      'First watch collection page only. No explicit sale prices with RRP. Enquiry-only items excluded.');
  }
  const cards=id==='francis-gaye'?francisCards(html):regularCards(panel);
  const seen=new Set<string>();
  let attempted=0,interrupted=false;
  for(const card of cards.sort((a,b)=>a.price/a.previous-b.price/b.previous)){
    if(seen.has(card.path)||!paths.has(card.path))continue;
    if(attempted>=12)break;
    seen.add(card.path);
    attempted++;
    const link=root+card.path;
    let body:string;
    try {body=await read(link+market);}
    catch (error) {
      interrupted=true;
      if(error instanceof Error&&error.message==='RETAIL_RESPONSE')continue;
      break;
    }
    try{
      const item=detail(id,card,link,shop.name,body,checkedAt);
      if(!item)continue;
      if('rrpPence' in item)offers.push(item);
      else candidates.push(item);
    }catch{continue;}
  }
  const reason=id==='berrys'?'Regular prices need independent UK RRP checks.':
    'Only matching UK RRP, new stock and price details qualify.';
  return result(paths.size,'First page only. '+attempted+' product checks attempted. '+reason+(interrupted?' Some pages were unavailable.':''));
}
