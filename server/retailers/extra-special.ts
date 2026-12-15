import {directory} from './directory.js';
import {cleanOffer, pence, qualifyingDiscount} from './policy.js';
import type {RetailRead} from './retail-read.js';
import type {RetailCandidate, RetailOffer, RetailScan} from './types.js';

const sites = new Set(['rox','baker-brothers','bucherer','th-baker','jewel-hut','laings']);
const strip = (s:string) => s.replace(/<!--[\s\S]*?-->|<(script|style|template|svg)\b[^>]*>[\s\S]*?<\/\1>/gi,' ');
const text = (s:string) => s.replace(/<[^>]+>/g,' ').replace(/&(?:nbsp|#x20|#32);/gi,' ')
  .replace(/&amp;/gi,'&').replace(/&(?:#39|apos|#x27);/gi,"'").replace(/&(?:pound|#163);/gi,'£')
  .replace(/\s+/g,' ').trim();
const reject = /\b(?:pre[ -]?(?:owned|order|loved)|(?:ex|shop)[ -]?(?:display|demo|soiled)|refurbished|used|second[ -]?hand|open[ -]?box|unworn|like new|as new|damaged|display (?:stock|model)|out of stock|sold out|unavailable|back[ -]?order|replica|watch (?:strap|roll|band|box|winder)|(?:bracelet|strap) only|spare parts|replacement|gift set|earrings?|necklace|pendant|ring|jewellery)\b/i;
type Card = RetailCandidate & {productId:string; explicit:boolean};

function prices(part:string){
  // Scope both labels and both machine values to a single Magento product ID.
  const box = /\bdata-product-id="(\d+)"\s+data-price-box="product-id-\1"[^>]*>([\s\S]{1,2800}?)<\/div>/.exec(part);
  if(!box) return;
  const sale = /class="price-label">\s*Special Price\s*<\/span>\s*<span\s+id="product-price-(\d+)"\s+data-price-amount="([\d.]+)"\s+data-price-type="finalPrice"[^>]*>\s*<span class="price">(£[\d,.]+)<\/span>/i.exec(box[2]);
  const compare = /class="price-label">\s*(was|regular price|rrp|recommended retail price)\s*<\/span>\s*<span\s+id="old-price-(\d+)"\s+data-price-amount="([\d.]+)"\s+data-price-type="oldPrice"[^>]*>\s*<span class="price">(£[\d,.]+)<\/span>/i.exec(box[2]);
  if(!sale||!compare||sale[1]!==box[1]||compare[2]!==box[1])return;
  if((box[2].match(/data-price-type="(?:oldPrice|finalPrice)"/g)||[]).length!==2)return;
  const pricePence=pence(sale[2]),previousPence=pence(compare[3]);
  if(pricePence!==pence(sale[3])||previousPence!==pence(compare[4])||!qualifyingDiscount(pricePence,previousPence))return;
  return {pricePence,previousPence,productId:box[1],explicit:/^(?:rrp|recommended retail price)$/i.test(compare[1])};
}

function discover(s:string, origin:string, cards:Map<string,Card>, checked:Set<string>){
  const parts=s.split('class="product-item-link"');
  for (const raw of parts.slice(1,201)){
    const part=raw.slice(0,6500).split('</li>')[0];
    const link=/^\s*href="([^"]{1,800})"[^>]*>([\s\S]{1,460}?)<\/a>/.exec(part);
    if(!link)continue;
    const path=link[1].startsWith(origin+'/')?link[1].slice(origin.length):link[1];
    if(!/^\/(?:[a-z0-9_-]+\/)*[a-z0-9_-]{6,}(?:\.html)?\/?$/i.test(path)||
        /(?:^|\/)(?:admin|login|checkout|account|cart|add-to-cart|basket|orders|api|wishlist|logout|customer|search)(?:\/|$)/i.test(path))continue;
    const url=origin+path;
    const title=text(link[2]);
    const pair=prices(part);
    const prior=cards.get(url);
    // Repeated pages can overlap while the sort order changes. If the same
    // URL has inconsistent cards, withhold both versions for this pass.
    if(checked.has(url)){
      if(!pair||!prior||prior.title!==title||prior.pricePence!==pair.pricePence||
        prior.previousPence!==pair.previousPence||prior.productId!==pair.productId||
        prior.explicit!==pair.explicit)cards.delete(url);
      continue;
    }
    checked.add(url);
    if(!pair||title.length<4||title.length>190||reject.test(title+' '+path.replace(/[_-]/g,' ')))continue;
    cards.set(url,{url,title,...pair});
  }
}

// Some ROX descriptions contain literal line breaks inside their JSON-LD.
// Never evaluate page scripts or accept an offer for another product.
function singleOffer(html:string,url:string,pricePence:number){
  const products=[];
  try{
    for(const match of html.replace(/<!--[\s\S]*?-->/g,'').matchAll(/<script\b[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/gi)){
      const value=JSON.parse(match[1].replace(/[\r\n\t]/g,' '));
      for(const item of value?.['@graph']??(Array.isArray(value)?value:[value])){
        if(item?.['@type']==='Product')products.push(item);
      }
    }
  }catch{return false;}
  if(products.length!==1)return false;
  const offer=products[0].offers;
  return offer?.['@type']==='Offer'&&offer.url===url&&offer.priceCurrency==='GBP'&&
    pence(String(offer.price))===pricePence&&/^https?:\/\/schema\.org\/NewCondition$/.test(offer.itemCondition)&&
    /^https?:\/\/schema\.org\/InStock$/.test(offer.availability);
}

// ROX labels the comparator "was", Baker Brothers uses "Regular Price".
// Deal research therefore stays outside the RRP-qualified offers. Check the
// stock message, currency, reference and BOTH prices before recording a lead.
function verify(id:string, card:Card, page:string) {
  const s=strip(page);
  const title=text(/<h1 class="page-title"[^>]*>([\s\S]{1,750}?)<\/h1>/.exec(s)?.[1]||'');
  const normal=(v:string)=>v.toLowerCase().replace(/[^a-z0-9]/g,'');
  if(!title||normal(title)!==normal(card.title)||reject.test(title)||
    (s.match(/property="og:url"/g)||[]).length!==1||(s.match(/property="product:price:amount"/g)||[]).length!==1||
    (s.match(/property="product:price:currency"/g)||[]).length!==1||
    !s.includes('property="og:url" content="'+card.url+'"')||
    !/property="product:price:currency"\s+content="GBP"/.test(s)||
    pence(/property="product:price:amount"\s+content="([\d.]+)"/.exec(s)?.[1]||'')!==card.pricePence)return;
  const primary=s.split('class="product-item-link"')[0];
  const pair=prices(primary);
  if(!pair||pair.productId!==card.productId||pair.pricePence!==card.pricePence||pair.previousPence!==card.previousPence)return;
  let reference:string|undefined;
  let newCondition=false;
  if(id==='baker-brothers'){
    if(!/class="stock available"[^>]*>\s*<span>\s*In stock\s*<\/span>/i.test(primary)||
      !/Watch Collection/.test(primary)||!/Free UK Delivery/i.test(text(primary))||
      !primary.includes('itemprop="priceCurrency" content="GBP"')||
      pence(/itemprop="price" content="([\d.]+)"/.exec(primary)?.[1]||'')!==pair.pricePence)return;
    reference=/data-th="Supplier(?:&#x20;| )Code">\s*([A-Z0-9./-]{3,50})\s*<\/td>/i.exec(primary)?.[1];
    // A new-watch category on its own is insufficient for automatic approval.
    newCondition=/itemprop="itemCondition"[^>]*(?:content|href)="https?:\/\/schema\.org\/NewCondition"/.test(primary);
  }else{
    if(!singleOffer(page,card.url,pair.pricePence)||
      !/\bwatch\b/i.test(title)||!primary.includes('class="stock available"'))return;
    newCondition=true;
    if(id==='rox'){
      if(!/class=['"]estimatedDeliveryDate message success['"]>\s*IN STOCK\s*\|/i.test(primary))return;
      reference=/Watch Reference<\/span>\s*<span class="prod-spec-area-item-value">\s*([A-Z0-9./-]{3,50})\s*<\/span>/i.exec(primary)?.[1];
    }else{
      // Other Magento shops are eligible only if public access is allowed and
      // their schema and customer-facing controls independently agree.
      if(!/class="stock available"[^>]*>\s*<span>\s*In stock\s*<\/span>/i.test(primary))return;
      reference=/itemprop="mpn"[^>]*>\s*([A-Z0-9./-]{3,50})\s*<\//i.exec(primary)?.[1];
    }
  }
  if(!reference||!/\d/.test(reference))return;
  // A title and technical specification sometimes name different variants.
  const labels=[title,/<title>([^<]+)<\/title>/i.exec(s)?.[1],/name="description"\s+content="([^"]+)"/i.exec(s)?.[1]].join(' ');
  if(reject.test(labels))return;
  const tokens=labels.slice(0,1700).match(/\b(?=[A-Z0-9./-]{7,}\b)(?=[A-Z0-9./-]*\d{3})[A-Z0-9]+(?:[./-][A-Z0-9]+)*\b/gi)||[];
  if(tokens.some(t=>normal(t)!==normal(reference!)))return;
  return {reference,explicit:newCondition&&pair.explicit&&card.explicit};
}

export async function scanExtraSpecial(id:string,read:RetailRead,checkedAt:string):Promise<RetailScan>{
  const source=directory.find(x=>x.id===id);
  if(!sites.has(id)||!source)throw Error('RETAIL_UNKNOWN');
  const origin=new URL(source.url).origin;
  if(id==='bucherer'){
    // The UK range index currently disclaims availability. Check each time
    // without treating an enquiry catalogue as inventory.
    const page=strip(await read(origin+'/uk/en/rolex/watches'));
    const collections=new Set([...page.matchAll(/href="\/uk\/en\/rolex\/watches\/([a-z0-9-]+)"/gi)].map(m=>m[1]));
    const issue=/do not represent stock availability/i.test(text(page))
      ? 'UK index lists '+collections.size+' watch collections but disclaims stock availability. No offers verified.'
      : 'UK watch index needs review. No confirmed in-stock sale feed.';
    return {checked:0,offers:[],complete:false,issue};
  }
  const first=strip(await read(source.url));
  const checked=new Set<string>(),cards=new Map<string,Card>();
  discover(first,origin,cards,checked);
  let interrupted=false;
  if(id==='rox'&&first.includes('href="'+source.url+'?p=2"')){
    try{discover(strip(await read(source.url+'?p=2')),origin,cards,checked);}
    catch(e){if(e instanceof Error && ['RETAIL_DENIED','RETAIL_ROBOTS'].includes(e.message))throw e;interrupted=true;}
  }
  if(!checked.size)return {checked:0,offers:[],complete:false,issue:'UK sale page returned no recognised watch cards. Check access or provide a feed.'};
  const candidates:RetailCandidate[]=[],offers:RetailOffer[]=[];
  const sorted=[...cards.values()].sort((a,b)=>a.pricePence/a.previousPence-b.pricePence/b.previousPence);
  for(const card of sorted.slice(0,16)){
    let page:string;
    try{page=await read(card.url);}
    catch(e){
      if(e instanceof Error&&['RETAIL_DENIED','RETAIL_ROBOTS'].includes(e.message))throw e;
      interrupted=true;
      if(e instanceof Error&&e.message==='RETAIL_LIMIT')break;
      continue;
    }
    const result=verify(id,card,page);
    if(!result)continue;
    const {title,url,pricePence,previousPence}=card;
    const entry={title,url,pricePence,reference:result.reference};
    if(result.explicit){
      const offer=cleanOffer({...entry,rrpPence:previousPence,retailer:source.name,condition:'new',inStock:true,checkedAt,
        rrpEvidence:'RRP £'+(previousPence/100).toFixed(2)+' on UK sale card and product page'});
      if(offer)offers.push(offer);
    }else if(candidates.length<12)candidates.push({...entry,previousPence});
  }
  return {checked:checked.size,candidates,offers,complete:false,
    issue:'Partial UK sale scan. '+candidates.length+' price drops need RRP and condition review.'+(interrupted?' Some checks could not finish.':'')};
}
