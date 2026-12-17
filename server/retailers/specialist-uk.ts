import { directory } from './directory.js';
import { DEFAULT_PRICING_POLICY } from '../../api/_lib/pricing.js';
import { cleanOffer, pence, qualifyingDiscount } from './policy.js';
import type { RetailRead } from './retail-read.js';
import type { RetailOffer, RetailScan } from './types.js';

type Pair = { pricePence: number; rrpPence: number };
type Card = Pair & { url: string; sku?: string };
type Source = 'watcho' | 'chapelle' | 'watchshop';
const exclude = /\b(?:pre[ -]?(?:owned|loved|order)|second[ -]?hand|used|refurbished|ex[ -]?(?:display|demo)|display (?:stock|model)|unworn|open[ -]?box|shop soiled|strap only|watch (?:band|strap|winder|box|roll)|spare part|sold out|out of stock|gift set|replica)\b/i;
const text = (s: string) => s.replace(/<[^>]+>/g,' ').replace(/&(?:pound|#163);/gi,'£')
  .replace(/&nbsp;/gi,' ').replace(/&amp;/gi,'&').replace(/&(?:apos|#39|#x27);/gi,"'").replace(/\s+/g,' ').trim();
const strip = (s:string) => s.replace(/<!--[\s\S]*?-->|<(script|style|template)\b[^>]*>[\s\S]*?<\/\1>/gi,'');
const same = (a: Pair, b?: Pair) => b && a.pricePence === b.pricePence && a.rrpPence === b.rrpPence;

// WatchShop's UK storefront names its ticket-price field in its localisation
// data. Require that exact label on both pages, the rendered amounts in pounds,
// and the matching pair of structured GBP amounts on the product page.
function ticketLabel(s:string) {
  return s.includes('\\"ticketPriceLabel\\":\\"RRP\\"');
}
function pair(id: Source, html: string): Pair | undefined {
  if (id === 'watchshop') {
    const value = /data-testid="price" data-testvalue="(\d+)">\s*<span[^>]*>(£[\d,.]+)<\/span>[^<]*<span[^>]*><span[^>]*data-testid="ticket-price" data-testvalue="(\d+)">(£[\d,.]+)<\/span>/.exec(html);
    if (value && Number(value[1]) === pence(value[2]) && Number(value[3]) === pence(value[4]))
      return { pricePence: Number(value[1]), rrpPence: Number(value[3]) };
    return;
  }
  if (id === 'chapelle') {
    // Some cards include a separate "Was" amount. Remove it only when it
    // sits between a labelled current price and a labelled RRP. A previous
    // price on its own is never the price a buyer would pay today.
    if (/was-price/i.test(html)) {
      const triple=/<span class="price">\s*(?:£|&pound;|&#163;)[\d,.]+\s*<\/span>\s*(<span class="was-price">\s*(?:£|&pound;|&#163;)[\d,.]+\s*<\/span>)\s*<span class="rrp-price">\s*RRP\b/i.exec(html);
      if(!triple || !pence(text(triple[1])) || (html.match(/was-price/gi)??[]).length!==1) return;
      html=html.replace(triple[1],' ');
    }
    const m = /^(£[\d,.]+)\s+RRP\s+(£[\d,.]+)$/.exec(text(html));
    if (m) return { pricePence:pence(m[1]), rrpPence:pence(m[2]) };
    return;
  }
  const price = /<span data-product-price-with-tax [^>]*>\s*(£[\d,.]+)\s*<\/span>/.exec(html);
  const rrp = /\bRRP\s*<span data-product-rrp-with-tax [^>]*>\s*(£[\d,.]+)\s*<\/span>/.exec(html);
  if (price && rrp) return { pricePence:pence(price[1]), rrpPence:pence(rrp[1]) };
}

function saleCards(id: Source, page: string, origin: string, cards=new Map<string,Card>(), ambiguous=new Set<string>()) {
  let checked = 0;
  function add(path: string, prices?: Pair, sku?: string) {
    checked++;
    const url=origin+path;
    const prior=cards.get(url);
    if (ambiguous.has(url) || !prices || !qualifyingDiscount(prices.pricePence,prices.rrpPence) ||
        exclude.test(path) || (prior && (prior.sku!==sku || !same(prior,prices)))) {
      cards.delete(url);
      ambiguous.add(url);
      return;
    }
    cards.set(url,{url,...prices,sku});
  }
  const html = strip(page);
  if (id === 'chapelle') {
    for (const tile of html.split('<div class="product-display-box ').slice(1)) {
      const section = tile.split('<div class="product-actions">')[0];
      const m = /class="image-hover-zoom-wrapper" href="(\/[a-z0-9-]+-(W\d{3,8}))"/i.exec(section);
      if (!m || !/watch/i.test(m[1]) || exclude.test(text(section))) continue;
      add(m[1],pair(id,section.split('<div class="product-prices">')[1] ?? ''),m[2]);
    }
  } else if (id === 'watchshop') {
    if (ticketLabel(page)) for (const part of html.split('data-testid="product-card" ').slice(1)) {
      const tile = part.split('</a>')[0];
      const m = /^href="(\/[a-z0-9-]+-(\d{6}))#colcode=(\d{8})"/i.exec(tile);
      if (!m || !m[3].startsWith(m[2]) || !/\bwatch\b/i.test(text(tile)) || exclude.test(text(tile))) continue;
      add(m[1],pair(id,tile),m[3]);
    }
  } else {
    for (const tile of html.split('<article class="relative card ').slice(1)) {
      const section = tile.split('</article>')[0];
      const url = /data-product-url="(https:\/\/www\.watcho\.co\.uk\/[a-z0-9_./-]+)"/i.exec(section)?.[1];
      if (!url || !url.startsWith(origin+'/') || url.includes('..') ||
          !/^\/watches?\//i.test(url.slice(origin.length))) continue;
      if (!/watch/i.test(text(section)) || exclude.test(text(section))) {
        ambiguous.add(url);
        cards.delete(url);
        continue;
      }
      add(url.slice(origin.length),pair(id,section));
    }
  }
  return {checked, cards:[...cards.values()].sort((a,b)=>a.pricePence/a.rrpPence-b.pricePence/b.rrpPence)};
}

// Apply the same checks on discovery and renewal. Never select the first
// available variant if the page has contradictory or repeated offer evidence.
function consistentWatcho(page:string,pricePence:number,reference:string) {
  for (const field of ['<h1 class="productView-title', 'data-product-brand=', 'data-copy-ref=',
    'property="og:url"', 'property="product:price:amount"', 'property="product:price:currency"',
    'data-product-price-with-tax ', 'data-product-rrp-with-tax ', 'itemprop="availability"',
    'itemprop="itemCondition"', 'class="add-to-cart-in-stock']) {
    if (page.indexOf(field) !== page.lastIndexOf(field)) return false;
  }
  if (/itemprop="(?:currency|priceCurrency)"\s+content="(?!GBP")|itemprop="addressCountry"\s+content="(?!GB")/.test(page)) return false;
  for (const [,amount] of page.matchAll(/itemprop="price"\s+content="([^"]*)"/g)) {
    if (pence(amount) !== pricePence) return false;
  }
  if (page.includes('data-product-mpn') &&
      /data-copy-ref="[^"]+">\s*Ref:\s*([^<]+)<\/span>/.exec(page)?.[1].trim() !== reference) return false;
  return true;
}

function detail(id: Source, retailer:string, card: Card, page: string): RetailOffer | null {
  const html = strip(page);
  const amount = 'RRP £'+(card.rrpPence/100).toFixed(2);
  const base = { retailer, pricePence:card.pricePence, rrpPence:card.rrpPence, url:card.url, condition:'new',
    inStock:true, checkedAt:new Date().toISOString(), rrpEvidence:amount };
  if (id === 'watcho') {
    const brand = text(/<div class="productView relative"\s+data-product-brand="([^"]+)"/.exec(html)?.[1] ?? '');
    const title = text(/<h1 class="productView-title[^>]*>([^<]+)/.exec(html)?.[1] ?? '');
    const reference = /data-copy-ref="([^"]+)"/.exec(html)?.[1];
    const section = html.split('<h1 class="productView-title')[1]?.slice(0,85000) ?? '';
    if (!brand || !title || !/\bwatch\b/i.test(title) || exclude.test(title) || !reference ||
        !consistentWatcho(html,card.pricePence,reference) ||
        !html.includes('property="og:url" content="'+card.url+'"') ||
        !same(card,pair(id,section)) || !section.includes('itemprop="currency" content="GBP"') ||
        !section.includes('itemprop="addressCountry" content="GB"') ||
        !/itemprop="availability"[^>]*content="https?:\/\/schema\.org\/InStock"/.test(section) ||
        !/itemprop="itemCondition"[^>]*content="https?:\/\/schema\.org\/NewCondition"/.test(section) ||
        !/<span class="add-to-cart-in-stock[^>]*>\s*✓ In stock\s*<\/span>/.test(html) ||
        !html.includes('property="product:price:currency" content="GBP"') ||
        pence(/property="product:price:amount" content="([\d.]+)"/.exec(html)?.[1] ?? '') !== card.pricePence) return null;
    // Keep the manufacturer and reference, without reusing WATCHO's copy.
    return cleanOffer({...base,title:brand+' watch '+reference,reference});
  }
  if (id === 'chapelle') {
    const zone = html.split('<div class="prices-and-rating">')[1]?.split('<div class="product-rating')[0] ?? '';
    if (!same(card,pair(id,zone)) || !html.includes('Delivery to UK')) return null;
  } else {
    const data = page.replace(/\\"/g,'"');
    const value = (n:number) => '{"value":{"centAmount":'+n+',"currency":"GBP"}}';
    if (!ticketLabel(page) || !same(card,pair(id,html)) ||
        !data.includes('"price":'+value(card.pricePence)+',"ticketPrice":'+value(card.rrpPence))) return null;
    base.rrpEvidence+=' (UK ticketPriceLabel = RRP on product and sale pages)';
  }
  for (const script of page.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/gi)) {
    let result;
    try { result=JSON.parse(script[1]); } catch { continue; }
    for (const item of [result].flat()) {
      if (item?.['@type']!=='Product' || item.sku!==card.sku || typeof item.name!=='string' ||
          !/\bwatch\b/i.test(item.name) || exclude.test(item.name)) continue;
      const offer = Array.isArray(item.offers) ? item.offers.length===1 && item.offers[0] : item.offers;
      if (!offer || offer.url!==card.url || offer.priceCurrency!=='GBP' ||
          !/^(?:https?:\/\/schema\.org\/)?NewCondition$/.test(offer.itemCondition) ||
          !/^https?:\/\/schema\.org\/InStock$/.test(offer.availability) ||
          pence(String(offer.price))!==card.pricePence) continue;
      if (id==='watchshop' && (offer.shippingDetails?.shippingDestination?.addressCountry!=='GB' ||
          offer.sku!==card.sku || item.url!==card.url || item.itemCondition!==offer.itemCondition)) continue;
      return cleanOffer({...base,title:text(item.name).replace(/\s+-\s+W\d+$/i,'')});
    }
  }
  return null;
}

// A reviewed watch may have moved off the first sale page. Only renew its
// timestamp when the original product still matches the reviewed facts.
export function recheckWatcho(previous: RetailOffer, html: string): RetailOffer | null {
  const row = cleanOffer(previous);
  if (!row || row.rrpConflict || previous.retailer !== 'WATCHO' || !previous.reference ||
      !qualifyingDiscount(row.pricePence, row.rrpPence) || row.url !== previous.url ||
      !/^https:\/\/www\.watcho\.co\.uk\/[Ww]atches\/(?:[a-zA-Z0-9_-]+\/)*[a-zA-Z0-9_-]+(?:\/?\.html|\/?)$/.test(row.url) ||
      typeof html !== 'string') return null;

  const page = strip(html);
  // The stored title is deliberately just brand + reference. For these
  // pages the URL slug also records the full model, size and colour.
  const heading = /<h1 class="productView-title[^>]*>([^<]+)<(?:\/h1>|dd [^>]*data-product-mpn>)/.exec(page)?.[1];
  const slug = row.url.replace(/\/?\.html$|\/$/, '').split('/').at(-1);
  if (!heading || text(heading).toLowerCase().replace(/[^a-z0-9]+/g, '-') !== slug?.toLowerCase()) return null;
  const fresh = detail('watcho', row.retailer, row, page);
  if (!fresh || fresh.title !== previous.title || fresh.reference !== previous.reference ||
      fresh.rrpEvidence !== previous.rrpEvidence) return null;
  return { ...previous, checkedAt: fresh.checkedAt };
}

function scan(id:Source) {
  return async (read: RetailRead): Promise<RetailScan> => {
    const source=directory.find(x=>x.id===id)!;
    const origin=new URL(source.url).origin;
    const seen=new Map<string,Card>(), ambiguous=new Set<string>();
    let html=await read(source.url);
    let {cards,checked}=saleCards(id,html,origin,seen,ambiguous);
    let pages=1;
    if (id==='watcho') {
      // Only follow the shop's exact next-page link. Reserve at least twelve
      // requests for detail checks under the shared 25-request ceiling.
      while (pages<13) {
        const next=source.url+'?page='+(pages+1);
        if (!strip(html).includes('<link rel="next" href="'+next+'"')) break;
        html=await read(next);
        pages++;
        const batch=saleCards(id,html,origin,seen,ambiguous);
        checked+=batch.checked;
        cards=batch.cards;
        if(!batch.checked)break;
      }
      // Prioritise discounts that survive delivery. The current settings
      // still determine the final price and margin after verification.
      const ratio=(card:Card)=>(card.pricePence+DEFAULT_PRICING_POLICY.deliveryAllowancePence)/card.rrpPence;
      if (pages>1) cards.sort((a,b)=>ratio(a)-ratio(b));
    }
    const offers: RetailOffer[]=[];
    let visited=0;
    for (const card of cards.slice(0,Math.min(18,25-pages))) {
      try {
        const row=detail(id,source.name,card,await read(card.url));
        visited++;
        if (row) offers.push(row);
      } catch (error) {
        if (!visited) throw error;
        break;
      }
    }
    return {offers, checked, complete:false, issue: !checked ? 'Could not confirm the UK sale page and RRP labels.' :
      (pages===1?'First page only. ':pages+' sale pages. ')+visited+' of '+cards.length+
      (pages===1?' candidates checked individually, largest discounts first.':' candidates checked individually, allowing for delivery when prioritising discounts.')};
  };
}


// The clearance catalogue often consists entirely of ex-display watches.
// Decide from each current badge and never infer RRP from a deleted price.
async function banksLyon(read:RetailRead):Promise<RetailScan> {
  const source=directory.find(s=>s.id==='banks-lyon')!;
  const page=await read(source.url);
  const offers:RetailOffer[]=[];
  const cards: Card[]=[];
  let checked=0, excluded=0;
  if (/<html lang="en-GB"/i.test(page) && /gtm4wp_currency\s*=\s*"GBP"/.test(page)) {
    const tiles=strip(page).split('<p class="stock in-stock">In stock</p>').slice(1);
    for (const tile of tiles) {
      const row = /data-gtm4wp_product_data='([^']+)'/.exec(tile)?.[1];
      if (!row) continue;
      let item;
      try { item=JSON.parse(row); } catch { continue; }
      if (item?.stockstatus!=='instock' ||
          !/^https:\/\/www\.bankslyon\.co\.uk\/[a-z0-9-]+\/$/.test(item.productlink)) continue;
      checked++;
      const summary=text(tile.split('Add to wishlist')[0].slice(0,9000));
      if (exclude.test(summary) || exclude.test(item.productlink) || !/\bwatches?\b/i.test(item.item_category)) { excluded++; continue; }
      const label=/\b(?:RRP|recommended retail price)\s*:?\s*£\s*([\d,.]+)/i.exec(summary);
      if (!label) continue;
      const pricePence=pence(String(item.price)), rrpPence=pence(label[1]);
      if (!qualifyingDiscount(pricePence,rrpPence)) continue;
      cards.push({pricePence,rrpPence,sku:item.sku,url:item.productlink});
    }
  }
  cards.sort((a,b)=>a.pricePence/a.rrpPence-b.pricePence/b.rrpPence);
  for (const card of cards.slice(0,18)) {
    const detail=await read(card.url);
    const summary=text(strip(detail));
    const label=/\b(?:RRP|recommended retail price)\s*:?\s*£\s*([\d,.]+)/i.exec(summary);
    if (!label || pence(label[1])!==card.rrpPence || !/<html lang="en-GB"/i.test(detail)) continue;
    for(const script of detail.matchAll(/<script type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/gi)) {
      let graph;
      try { graph=JSON.parse(script[1]); } catch { continue; }
      const product=[graph].flat().find(x=>x?.['@type']==='Product' && x.mpn===card.sku);
      const offer=product?.offers;
      if (!offer || typeof product.name!=='string' || exclude.test(product.name) ||
          offer.url!==card.url || offer.priceCurrency!=='GBP' || pence(String(offer.price))!==card.pricePence ||
          !/^(?:https?:\/\/schema\.org\/)?InStock$/i.test(offer.availability) ||
          !/^(?:https?:\/\/schema\.org\/)?NewCondition$/.test(offer.itemCondition)) continue;
      const row=cleanOffer({...card,retailer:source.name,reference:card.sku,title:product.name,condition:'new',
        inStock:true,rrpEvidence:'RRP £'+label[1],checkedAt:new Date().toISOString()});
      if (row) offers.push(row);
      break;
    }
  }
  return {checked,offers,complete:false, issue:!checked?'Could not confirm UK clearance cards.':
    'First clearance page. '+excluded+' excluded by condition or product type. New condition and explicit RRP required.'};
}

export const specialistUK: Record<string,(read:RetailRead)=>Promise<RetailScan>> = {
  'watcho':scan('watcho'), 'chapelle':scan('chapelle'), 'watchshop':scan('watchshop'), 'banks-lyon':banksLyon
};
