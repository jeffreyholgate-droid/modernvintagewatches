import {directory} from './directory.js';
import {pence, productLink, qualifyingDiscount} from './policy.js';
import {retailerReader, type RetailRead} from './retail-read.js';
import {scanExtraShop} from './extra-shop.js';
import {scanExtraGroup} from './extra-group.js';
import {scanExtraSpecial} from './extra-special.js';
import type {RetailCandidate, RetailScan} from './types.js';

const shop=['dmr','berrys','francis-gaye','watchnation','gatward','boodles','hugh-rice'];
const group=['wos','goldsmiths','mappin','ernest-jones','h-samuel','beaverbrooks','fraser-hart'];
const special=['th-baker','jewel-hut','laings','rox','baker-brothers','bucherer'];
export const additionalRetailers=[...shop,...group,...special,'john-lewis','chisholm','first-class'];

const cleanText=(s:unknown,length:number):s is string=>typeof s==='string' && !!s.trim() &&
  s.length<=length&&!/[<>\x00-\x1f]/.test(s);
const forbidden=/\b(?:ex[ -]?display|display model|used|unworn|pre[ -]?(?:owned|order|loved)|out of stock|sold out|reconditioned|refurbished|second[ -]?hand|winder|bracelet only|strap only|handbag|necklace|earrings|accessories|jewellery|parts only|replica)\b/i;

// Former prices are never supplied to the verified RRP parser. Keep a small,
// short-lived research list strictly separate from stock and retail offers.
export function reviewCandidates(id:string,rows:RetailCandidate[]|undefined) {
  const source=directory.find(s=>s.id===id);
  if(!source||!Array.isArray(rows))return [];
  const origin=new URL(source.url).origin;
  const entries=new Map<string,RetailCandidate>(),conflicts=new Set<string>();
  for(const r of rows){
    const url=productLink(r?.url);
    if(!url||new URL(url).origin!==origin||/[?]|%2f|%5c|\/(?:cart|login|admin|checkout|basket|account|orders|add-to-cart)(?:\/|$)/i.test(url)
      ||!cleanText(r.title,200)||r.title.trim().length<3||forbidden.test(r.title+' '+url)
      ||(r.reference!==undefined&&!cleanText(r.reference,100))||!qualifyingDiscount(r.pricePence,r.previousPence))continue;
    const old=entries.get(url);
    if(old&&(old.pricePence!==r.pricePence||old.previousPence!==r.previousPence||old.reference!==r.reference))conflicts.add(url);
    entries.set(url,{url,title:r.title.trim(),pricePence:r.pricePence,previousPence:r.previousPence,
      ...(r.reference?{reference:r.reference.trim()}:{})});
  }
  return [...entries.values()].filter(r=>!conflicts.has(r.url))
    .sort((a,b)=>a.pricePence/a.previousPence-b.pricePence/b.previousPence||b.pricePence-a.pricePence).slice(0,12);
}

export function readJohnLewis(html:string):RetailScan {
  const data=/<script\b[^>]*\bid=["']__NEXT_DATA__["'][^>]*>([\s\S]*?)<\/script>/i.exec(html)?.[1];
  const rows:RetailCandidate[]=[];
  let products;
  try { products=JSON.parse(data||'{}')?.props?.pageProps?.productListingData?.products; } catch { products=null; }
  if(!Array.isArray(products)||!products.length) return {offers:[],checked:0,complete:false,issue:'No recognisable John Lewis watch cards. Check catalogue access.'};
  for(const p of products){
    if(p?.type!=='product'||p.outOfStock!==false||p.isAvailableToOrder!==true||p.isInStoreOnly||p.isOutlet||
       p.multiSku||p.isProductSet||!cleanText(p.title,200)||!/\bwatch\b/i.test(p.title)||!/^\/[a-zA-Z0-9-]+\/p\d+$/.test(p.url)||
       !p.url.endsWith('/p'+p.productId))continue;
    const price=p.variantPriceRange,was=price?.reductionHistory?.[0]?.display,now=price?.display;
    if(!now||!was||price.for!=='ITEM'||price.reductionHistory.length!==1||now.max!==now.min||was.max!==was.min||
       ![now.min,was.min].every(n=>typeof n==='string'&&n.startsWith('£')))continue;
    const pricePence=pence(now.min),previousPence=pence(was.min);
    if(!qualifyingDiscount(pricePence,previousPence))continue;
    rows.push({title:p.title,url:'https://www.johnlewis.com'+p.url,pricePence,previousPence});
  }
  return {offers:[],checked:products.length,candidates:reviewCandidates('john-lewis',rows),complete:false,
    issue:'Special offers page only. Previous prices require separate RRP evidence.'};
}

// Both sites can restrict access. Never switch identities or retry a denial.
// If access becomes available, inspect only recognised, same-origin sale
// product links. Explicit RRP, identity and stock must be confirmed together.
async function salePages(id:string,read:RetailRead,checkedAt:string):Promise<RetailScan>{
  const source=directory.find(x=>x.id===id)!;
  const origin=new URL(source.url).origin;
  const pattern=id==='first-class'?/^\/[a-z0-9-]+-p-\d+\/?$/i:/^\/[a-z0-9-]+watch[a-z0-9-]*\.html$/i;
  const html=await read(source.url);
  const links=new Set<string>();
  for(const m of html.matchAll(/<a\b[^>]*\shref=["']([^"']+)["']/ig)){
    let u:URL;try{u=new URL(m[1],origin)}catch{continue}
    if(u.origin!==origin||u.username||u.password||u.search||u.hash||!pattern.test(u.pathname)||forbidden.test(u.pathname))continue;
    links.add(u.href);
    if(links.size===10)break;
  }
  if(!links.size)return {offers:[],checked:0,complete:false,issue:'No verifiable sale product links. An authorised feed may be needed.'};
  const offers:RetailScan['offers']=[];
  let checked=0;
  for(const url of links){
    let page;
    try{page=await read(url)}catch(e){if(checked===0)throw e;break}
    checked++;
    const matches=[];
    for(const m of page.matchAll(/<script\b[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/ig)){
      try {
        const data=JSON.parse(m[1]),nodes=data?.['@graph']??(Array.isArray(data)?data:[data]);
        if(Array.isArray(nodes))matches.push(...nodes.filter(x=>x?.['@type']==='Product'));
      } catch {matches.push(null)}
    }
    if(matches.length!==1)continue;
    const product=matches[0],o=Array.isArray(product?.offers)&&product.offers.length===1?product.offers[0]:product?.offers;
    if(o?.['@type']!=='Offer'||o.priceCurrency!=='GBP'||!/^https?:\/\/schema\.org\/InStock$/.test(o.availability)||
      !/^https?:\/\/schema\.org\/NewCondition$/.test(o.itemCondition)||productLink(o.url??product.url)!==url||
      !cleanText(product.name,200)||!/\bwatch\b/i.test(product.name)||forbidden.test(product.name)||
      !cleanText(product.mpn,100))continue;
    const visible=page.replace(/<(script|style|template)\b[^>]*>[\s\S]*?<\/\1>/gi,' ').replace(/<[^>]*>/g,' ').replace(/&pound;|&#163;/g,'£').replace(/&nbsp;|\s+/g,' ');
    const labels=[...visible.matchAll(/\b(?:RRP|Recommended Retail Price)\s*[:\-]?\s*£\s*([\d,]+(?:\.\d{1,2})?)/gi)];
    if(labels.length!==1||!visible.toLowerCase().includes(product.mpn.toLowerCase()))continue;
    const pricePence=pence(String(o.price)),rrpPence=pence(labels[0][1]);
    if(!qualifyingDiscount(pricePence,rrpPence))continue;
    offers.push({title:product.name,reference:product.mpn,url,retailer:source.name,pricePence,rrpPence,
      rrpEvidence:'Product RRP £'+labels[0][1],condition:'new',inStock:true,checkedAt});
  }
  return {offers,complete:false,checked,issue:'Sample of sale links only. Requires matching new stock and a single explicit RRP.'};
}

export async function additionalScan(id:string,reader=retailerReader):Promise<RetailScan>{
  if(!additionalRetailers.includes(id))throw Error('RETAIL_UNKNOWN');
  const checkedAt=new Date().toISOString();
  try {
    const read=reader(id);
    const result=shop.includes(id)?await scanExtraShop(id,read,checkedAt):
      group.includes(id)?await scanExtraGroup(id,read,checkedAt,['wos','goldsmiths','mappin'].includes(id)?reader('seiko-uk'):undefined):
      special.includes(id)?await scanExtraSpecial(id,read,checkedAt):
      id==='john-lewis'?readJohnLewis(await read(directory.find(s=>s.id===id)!.url)):await salePages(id,read,checkedAt);
    const verified=new Set(result.offers.map(r=>r.url));
    const candidates=reviewCandidates(id,result.candidates).filter(r=>!verified.has(r.url));
    return {...result,candidates};
  }catch(error){
    const code=error instanceof Error?error.message:'';
    const issue=code==='RETAIL_DENIED'||code==='RETAIL_ROBOTS'?'Access restricted. Use an authorised feed or a verified manual import.':
      code==='RETAIL_LIMIT'?'Time limit reached. No products confirmed.': 'Catalogue unavailable or format unrecognised. Check the source before relying on it.';
    return {offers:[],checked:0,complete:false,issue};
  }
}
