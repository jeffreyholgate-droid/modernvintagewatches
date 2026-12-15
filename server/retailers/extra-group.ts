import {directory} from './directory.js';
import {cleanOffer, pence, qualifyingDiscount} from './policy.js';
import type {RetailRead} from './retail-read.js';
import type {RetailCandidate, RetailOffer, RetailScan} from './types.js';

type Card = RetailCandidate & {code:string};
const aurum = new Set(['wos','goldsmiths','mappin']);
const signet = new Set(['ernest-jones','h-samuel']);
const seikoModels = new Map([
  ['SRPG29K1','seiko-5-sports-field-collection-2'],
  ['SSC913P1','prospex-speedtimer-go-large-solar-chronograph-ssc913p1'],
  ['SSH177J1','astron-gps-solar-dual-time-chronograph-in-silvery-grey-ssh177'],
  ['SSJ013J1','astron-gps-solar-sapphire-blue-crystal-box-ssj013j1'],
]);
const plain=(s:string)=>s.replace(/<[^>]+>/g,' ').replaceAll('&amp;','&').replaceAll('&pound;','£').replaceAll('&#39;',"'").replace(/\s+/g,' ').trim();
const visible=(s:string)=>s.replace(/<!--[\s\S]*?-->|<(script|style|template)\b[^>]*>[\s\S]*?<\/\1>/gi,' ').replace(/\s+/g,' ');
const excluded=/\b(?:pre[ -]?(?:owned|order|loved)|ex[ -]?display|used|refurbished|damaged|unworn|like new|second[ -]?hand|sold out|out of stock|watch (?:box|winder|roll)|replacement strap|strap only|necklace|earrings|bracelet only)\b/i;
const single=(s:string,re:RegExp)=>{
  const matches=s.matchAll(re), first=matches.next().value;
  return first&&matches.next().done ? first[1] : '';
};
function product(html:string) {
  const items=[];
  for(const m of html.replace(/<!--[\s\S]*?-->/g,'').matchAll(/<script\b[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/gi)){
    const o=JSON.parse(m[1]);
    for(const n of o?.['@graph'] ?? (Array.isArray(o)?o:[o])) if(n?.['@type']==='Product') items.push(n);
  }
  return items.length===1?items[0]:null;
}

// These are previous retailer prices. They can rank leads, never set RRP.
function signetCards(html:string,base:string):Card[]{
  const data=JSON.parse(single(html,/<script id="ng-state" type="application\/json">([\s\S]*?)<\/script>/g));
  const results=data?.['cx-state']?.product?.search?.results;
  if(results?.categoryCanonicalURL!==base||!Array.isArray(results?.products))return [];
  const cards:Card[]=[];
  for(const p of results.products.slice(0,100)){
    if(!p||typeof p.name!=='string'||typeof p.url!=='string'||!/^\/[a-z0-9-]+\/p\/V-\d{5,10}$/i.test(p.url)||
        p.url.split('/').pop()!==p.code||p.code!=='V-'+p.firstVariant?.code||p.isPJForStartingAtPrice!==false||
        p.ampProductType!=='STANDARD'||p.moreOptions!==false||!/(?:smart)?watch\b/i.test(p.name)||
        !['','inStock'].includes(p.stockLevelStatus)) continue;
    const pricePence=pence(String(p.salePrice?.value)),previousPence=pence(String(p.price?.value));
    if(![p.salePrice,p.price].every(o=>typeof o?.formattedValue==='string'&&o.formattedValue.startsWith('£')&&
        pence(o.formattedValue)===pence(String(o.value))))continue;
    cards.push({url:new URL(p.url,base).href,code:p.firstVariant.code,title:p.name,pricePence,previousPence});
  }
  return cards;
}
function aurumCards(html:string,base:string):Card[]{
  const cards:Card[]=[];
  for(const m of visible(html).matchAll(/<div class="datalayer dataLayerProduct"([^>]+)><\/div>[^<]*<\/data-layer-product><a id="productTileLink-(\d+)" href="(\/[A-Za-z0-9+.,\-]+\/p\/\d+)"[^>]*>([\s\S]{0,7000}?)<\/a>/g)){
    const [,info,code,path,panel]=m;
    const prices=/class="productTilePrice salePrice[^"]*"> (£[\d,.]+) <span class="productTileWasPrice">(£[\d,.]+)<\/span>/.exec(panel);
    if(!prices||!path.endsWith('/p/'+code)||!info.includes('data-product-id="'+code+'"'))continue;
    const pricePence=pence(prices[1]),previousPence=pence(prices[2]);
    if(pricePence!==pence(single(info,/data-product-price="([^"]+)"/g))) continue;
    const title=plain(single(info,/data-product-brand="([^"]+)"/g)+' '+single(info,/data-product-name="([^"]+)"/g));
    if(!/watch\b/i.test(title))continue;
    cards.push({title,code,pricePence,previousPence,url:new URL(path,base).href});
  }
  return cards;
}
function fraserCards(html:string,base:string):Card[]{
  const cards:Card[]=[];
  for(const tile of visible(html).split('<div class="product-tile ').slice(1,101)){
    const info=/^" data-pid="([\d-]+)" data-cashprice="([\d,.]+)"/.exec(tile);
    const href=/<a class="figure" href="(\/[a-z0-9.%_-]+\/[\d-]+\.html)"/i.exec(tile)?.[1];
    if(!info||!href||!href.endsWith('/'+info[1]+'.html')||/%(?![a-f0-9]{2})|%(?:2f|5c)/i.test(href))continue;
    const gtm=JSON.parse((/data-gtm="([^"]+)"/.exec(tile)?.[1]||'{}').replaceAll('&quot;','"').replaceAll('&amp;','&'));
    const item=gtm?.ecommerce?.impressions?.[0];
    const previousPence=pence(single(tile,/class="strike-through list"> <span class="value" content="([\d,.]+)"/g));
    const pricePence=pence(single(tile,/class="sales discounted"> <span class="value" content="([\d,.]+)"/g));
    if(gtm?.ecommerce?.currencyCode!=='GBP'||item?.id!==info[1]||!/\bwatches\b/i.test(item.category)||
      typeof item.name!=='string'||pricePence!==pence(info[2])||pricePence!==pence(String(item.price)))continue;
    cards.push({title:item.name,code:item.id,pricePence,previousPence,url:new URL(href,base).href});
  }
  return cards;
}
function beaverCards(html:string,base:string):Card[]{
  const data=JSON.parse(single(html,/<script id="__NEXT_DATA__" type="application\/json"[^>]*>([\s\S]*?)<\/script>/g));
  const list=data?.props?.pageProps?.listerData?.searchPageData?.products;
  if(!Array.isArray(list))return [];
  const cards:Card[]=[];
  for(const p of list.slice(0,100)){
    if(!p||typeof p.url!=='string'||!/^\/\d{7}\/[a-z0-9.-]+\/p$/i.test(p.url)||p.url.split('/')[1]!==p.key||
      !['liveActive','discontinuedActive'].includes(p.webProductStatus)||p.retailOnly!==false||p.priceUponEnquiry!==false||
      typeof p.name!=='string'||typeof p.brand!=='string'||!/\bwatch\b/i.test(p.name)||
      ![p.price,p.wasPrice].every(v=>v?.currencyIso==='GBP'&&v.priceType==='BUY'&&
        pence(String(v.formattedValue))===pence(String(v.value))))continue;
    cards.push({title:p.brand+' '+p.name,url:new URL(p.url,base).href,code:p.key,
      pricePence:pence(String(p.price.value)),previousPence:pence(String(p.wasPrice.value))});
  }
  return cards;
}

// Hybris list tiles can report "Out of stock" even when the actual product
// page has a confirmed stock record. Require both the latter and live controls.
function detailCard(x:Card,html:string,isAurum:boolean):RetailCandidate|null{
  const {title,url,pricePence,previousPence,code}=x;
  const body=visible(html);
  let reference='';
  if(isAurum){
    const row=single(body,/(<div class="datalayer dataLayerProduct"[^>]+>)/g);
    const heading=single(body,/(<h1\b[^>]*>.*?<\/h1>)/g);
    const prices=[...body.matchAll(/class="productPrice salePrice[^"]*"> (£[\d,.]+) <span [^>]*class="productWasPrice">(£[\d,.]+)</g)];
    const buttons=[...body.matchAll(/<button [^>]*class="addToCartButton [^>]*>/g)];
    reference=plain(heading).split(' MPN: ')[1]||'';
    if(single(body,/<link rel="canonical" href="([^"]+)"/g)!==url||!heading.includes('data-code="'+code+'"')||
      plain(heading)!==title+' MPN: '+reference||!row.includes('data-product-id="'+code+'"')||
      !row.includes('data-product-stock-status="In Stock"')||!row.includes('data-product-type="Watches"')||
      pence(single(row,/data-product-price="([^"]+)"/g))!==pricePence||prices.length!==1||
      pence(prices[0][1])!==pricePence||pence(prices[0][2])!==previousPence||
      !buttons.length||buttons.some(m=>/\bdisabled\b/.test(m[0])||!/\binStock\b/.test(m[0])))return null;
  }else{
    const p=product(html), o=p?.offers;
    const signetWatch=!!p?.productID && p.productID==='V-'+code;
    if(p?.sku!==code||plain(String(p.name))!==plain(title)||o?.['@type']!=='Offer'||o.priceCurrency!=='GBP'||
       o.url!==(signetWatch?new URL(url).pathname:url)||pence(String(o.price))!==pricePence||
       !/^https?:\/\/schema\.org\/InStock$/.test(o.availability)||excluded.test(p.description||'')||
       !/^(?:https?:\/\/schema\.org\/)?NewCondition$/.test(p.itemCondition??o.itemCondition))return null;
    if(signetWatch){
      const refs=new Set([...body.matchAll(/>Model Number: <\/span> ([^<]+)<\/li>/g)].map(m=>m[1].trim()));
      if(refs.size===1)reference=[...refs][0];
    }else if(typeof p.mpn==='string') reference=p.mpn;
  }
  return {title,url,pricePence,previousPence,...(/^[A-Za-z0-9][A-Za-z0-9./+ -]{2,48}$/.test(reference)&&{reference})};
}
function seikoSource(x:RetailCandidate){
  const slug=seikoModels.get(x.reference||'');
  if(slug&&x.title.startsWith('Seiko ')&&x.url.includes('-'+x.reference+'/p/'))return 'https://www.seikoboutique.co.uk/product/'+slug+'/';
}
function seikoOffer(x:RetailCandidate,retailer:string,checkedAt:string,source:string,html:string){
  const p=product(html),o=p?.offers?.[0],spec=o?.priceSpecification?.[0];
  const body=visible(html),display=plain(single(body,/<p class="price">(.*?)<\/p>/g));
  if(p?.sku!==x.reference||p.mpn!==x.reference||p.url!==source||
    !Array.isArray(p.offers)||p.offers.length!==1||o?.['@type']!=='Offer'||o.url!==source||
    !Array.isArray(o.priceSpecification)||o.priceSpecification.length!==1||
    spec?.['@type']!=='UnitPriceSpecification'||spec.priceCurrency!=='GBP'||spec.valueAddedTaxIncluded!==true||
    pence(String(spec.price))!==x.previousPence||[o.priceValidUntil,spec.validThrough].some(d=>
      typeof d!=='string'||!/^\d{4}-\d\d-\d\d$/.test(d)||d<checkedAt.slice(0,10))||
    single(body,/<span class="sku">([^<]+)<\/span>/g)!==x.reference||!display.startsWith('£')||
    pence(display)!==x.previousPence)return null;
  return cleanOffer({...x,retailer,checkedAt,condition:'new',inStock:true,rrpPence:x.previousPence,
    rrpEvidence:'Seiko UK RRP £'+(x.previousPence/100).toFixed(2)+' · '+source});
}

export async function scanExtraGroup(id:string,read:RetailRead,checkedAt:string,readSeiko?:RetailRead):Promise<RetailScan>{
  const source=directory.find(d=>d.id===id);
  if(!source||!(aurum.has(id)||signet.has(id)||id==='fraser-hart'||id==='beaverbrooks'))throw Error('RETAIL_UNKNOWN');
  const base=id==='beaverbrooks'?'https://www.beaverbrooks.co.uk/sale/watches':source.url;
  const html=await read(base);
  let cards:Card[]=[];
  try{
    cards=aurum.has(id)?aurumCards(html,base):signet.has(id)?signetCards(html,base):
      id==='fraser-hart'?fraserCards(html,base):beaverCards(html,base);
  }catch{/* Changed or incomplete structured data never authorises an offer. */}
  const candidates:RetailCandidate[]=[],offers:RetailOffer[]=[];
  if(!cards.length)return {complete:false,offers,checked:0,issue:'Could not confirm any sale cards on the first watch page. Check the catalogue format.'};
  const eligible=cards.filter(x=>x.title.length<=200&&!excluded.test(x.title+' '+x.url)&&
    !/[<>\x00-\x1f]/.test(x.title)&&qualifyingDiscount(x.pricePence,x.previousPence));
  const mapped=(x:Card)=>Number([...seikoModels.keys()].some(ref=>x.url.includes('-'+ref+'/p/')));
  const rows=[...new Map(eligible.map(x=>[x.url,x])).values()]
    .sort((a,b)=>mapped(b)-mapped(a)||a.pricePence/a.previousPence-b.pricePence/b.previousPence).slice(0,12);
  let failed=0;
  for(const x of rows){
    const {code,...lead}=x;
    // The lister at Beaverbrooks does not confirm a reservable unit.
    if(id==='beaverbrooks'){candidates.push(lead); continue;}
    let confirmed:RetailCandidate|null;
    try{confirmed=detailCard(x,await read(x.url),aurum.has(id));}
    catch(e){failed++;if(e instanceof Error&&/^RETAIL_(DENIED|LIMIT|ROBOTS)$/.test(e.message))break;continue;}
    if(!confirmed)continue;
    const link=aurum.has(id)&&seikoSource(confirmed);
    if(link&&readSeiko){
      try{
        const offer=seikoOffer(confirmed,source.name,checkedAt,link,await readSeiko(link));
        if(offer){offers.push(offer);continue;}
      }catch{failed++;readSeiko=undefined;}
    }
    candidates.push(confirmed);
  }
  const reason=id==='beaverbrooks'?'Check stock, permission and UK RRP for every lead.':
    aurum.has(id)?'Only exact Seiko UK list matches can qualify automatically. Verify RRP for leads.':'Check UK RRP before approving any lead.';
  return {checked:cards.length,complete:false,offers,candidates,issue:
    'First watch sale page only. '+candidates.length+' leads based on prior prices. '+reason+
    (failed?' '+failed+' checks unavailable.':'')};
}
