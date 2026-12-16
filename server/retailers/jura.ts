import type { RetailOffer, RetailScan } from './types.js';
import { cleanOffer, pence, qualifyingDiscount } from './policy.js';

const domain = 'https://www.jurawatches.co.uk';
const sale = '/collections/watch-sale';
// The same GBP prices vary by delivery market. Pin each request, then
// independently check the market returned by the shop before reading prices.
export function isUkJuraMarket(html: string) {
  // One matching declaration cannot clear an otherwise conflicting market.
  const page=html.replace(/<!--[\s\S]*?-->/g,'');
  const countries=new Set(Array.from(page.matchAll(/\bShopify\.country\s*=\s*["']([A-Z]{2})["']\s*;/g),m=>m[1]));
  const currencies=new Set(Array.from(page.matchAll(/\bShopify\.currency\s*=\s*\{\s*["']active["']\s*:\s*["']([A-Z]{3})["']/g),m=>m[1]));
  return countries.size===1&&countries.has('GB')&&currencies.size===1&&currencies.has('GBP');
}
const ignored = /(?:pre[- ]?(?:owned|loved|order)|used watch|ex[- ]?display|second[- ]?hand|shop soiled|open box|refurbish|strap only|watch strap|winder|trade in)/i;
function plain(html: string) {
  return html.replace(/<[^>]*>/g, ' ').replace(/&amp;/gi, '&').replace(/&nbsp;/g,' ')
    .replace(/&pound;|&#163;/gi, '£').replace(/&#39;/g, "'").replace(/\s+/g, ' ').trim();
}
type SaleCard = { path: string; pricePence: number; rrpPence: number };
type SeenCard = SaleCard & { title: string };
export function juraCards(html: string, seen = new Map<string, SeenCard | null>()) {
  const max = Number(/data-maxpage="(\d+)"/.exec(html)?.[1]);
  const parts = html.split(/<div class="product\s+/).slice(1);
  if (!max || !parts.length) throw Error('SALE_FORMAT');
  const pending = new Map<string, SaleCard>();
  for (const part of parts) {
    const item = /product__info__title__link[^>]+href="(\/products\/[a-zA-Z0-9_-]+)"[^>]*>([^<]*)</.exec(part);
    if (!item) continue;
    const path = item[1], prior = seen.get(path);
    if (prior === null) continue;
    const title = plain(item[2]);
    const detail = plain(part.slice(part.indexOf('product__info__price'), part.indexOf('</p></div><span class="product__instock') + 200));
    const pair = /Now\s*(£[\d,.]+)\s*\/\s*RRP\s*(£[\d,.]+)\s+In Stock\b/i.exec(detail);
    const pricePence = pence(pair?.[1] ?? ''), rrpPence = pence(pair?.[2] ?? '');
    // Overlapping pages can repeat a product. Any conflicting or ineligible
    // copy rules it out for this pass, even if a later copy matches again.
    if (!part.startsWith('in-stock ') || !part.includes('product__label--sale') ||
        ignored.test(path + ' ' + title) || !qualifyingDiscount(pricePence,rrpPence) ||
        (prior && (prior.title !== title || prior.pricePence !== pricePence || prior.rrpPence !== rrpPence))) {
      seen.set(path, null);
      pending.delete(path);
      continue;
    }
    if (!prior) {
      const card = {path, pricePence, rrpPence};
      seen.set(path, {...card, title});
      pending.set(path, card);
    }
  }
  const cards = [...pending.values()].sort((a,b) => a.pricePence/a.rrpPence - b.pricePence/b.rrpPence);
  return { cards, max, checked: parts.length };
}

// Confirm price, currency and immediate availability on the product itself as
// well as the sale card. Titles and paths marked as used or ex-display fail.
export function juraDetail(card: SaleCard, html: string, checkedAt: string) {
  const url = domain + card.path;
  if (!/Buy Your New Watch From Jura Watches/i.test(html) ||
      !/product-item__stock__value__text--instock[^>]*>\s*In Stock/i.test(html)) return null;
  const labels = html.match(/<p class="product-item__price">[\s\S]{1,680}?<\/p><\/div>/)?.[0];
  if (!labels) return null;
  const pair = /^(£[\d,.]+)\s*RRP\s*(£[\d,.]+)/.exec(plain(labels));
  if (!pair || pence(pair[1]) !== card.pricePence || pence(pair[2]) !== card.rrpPence) return null;
  for (const [, json] of html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/gi)) {
    let product;
    try { product = JSON.parse(json); } catch { continue; }
    if (product?.['@type'] !== 'Product' || product.url !== url || !Array.isArray(product.offers) ||
        product.offers.length !== 1 || typeof product.name !== 'string' || !product.sku ||
        ignored.test([url,product.name,product.description].join(' '))) continue;
    const offer = product.offers[0];
    if (offer?.priceCurrency !== 'GBP' || pence(String(offer.price)) !== card.pricePence ||
        !/^https?:\/\/schema\.org\/InStock$/.test(offer.availability) ||
        (offer.itemCondition && !/\/NewCondition$/.test(offer.itemCondition))) continue;
    const matchPrice = /Price Match Request.{0,260}?RRP\s*(£[\d,.]+)/i.exec(plain(html));
    const rrpConflict = !!matchPrice && pence(matchPrice[1]) !== card.rrpPence;
    const caution = rrpConflict
      ? ' on sale and product pages. Price match form gives a different figure (' + matchPrice[1] + '). Verify with the manufacturer.' : '';
    return cleanOffer({ retailer: 'Jura Watches', title: plain(product.name), url, reference: product.sku,
      pricePence: card.pricePence, rrpPence: card.rrpPence, rrpEvidence:'RRP ' + pair[2] + caution,
      inStock:true, condition:'new', checkedAt, rrpConflict });
  }
  return null;
}

export async function scanJura(): Promise<RetailScan> {
  const seen = new Map<string, SeenCard | null>();
  const verified: RetailOffer[] = [];
  let checked = 0;
  // Later cards may invalidate an earlier detail check, including on a timeout.
  const result = (complete: boolean, issue?: string): RetailScan => ({
    offers: verified.filter(offer => seen.get(new URL(offer.url).pathname)),
    checked, complete, ...(issue && {issue})
  });
  const deadline = Date.now() + 40_000;
  const read = async (path: string) => {
    if (Date.now() >= deadline) throw Error('TIME');
    const url = new URL(path, domain);
    if (path !== '/robots.txt') url.searchParams.set('country','GB');
    const response = await fetch(url, {redirect:'error', headers: { 'user-agent':'MVW Watch Selection/1.0 (UK price research)', 'accept-language':'en-GB,en;q=0.9' },
      signal:AbortSignal.timeout(Math.max(1,Math.min(9000, deadline - Date.now()))) });
    if (!response.ok || Number(response.headers.get('content-length')) > 2_000_000) throw Error('UNAVAILABLE');
    const body = await response.text();
    if (body.length > 2_000_000) throw Error('TOO_LARGE');
    if (path !== '/robots.txt' && !isUkJuraMarket(body)) throw Error('UK_MARKET');
    return body;
  };
  try {
    const robots = (await read('/robots.txt')).split(/User-agent:\s*\*/i)[1]?.split(/User-agent:/i)[0];
    if (!robots || /Disallow:\s*\/(?:collections\/?|collections\/watch-sale|products\/?)?\s*$/im.test(robots)) throw Error('NO_ACCESS');
    let max = 1;
    for (let page=1; page<=max; page++) {
      if (page>8) throw Error('LIMIT');
      const batch = juraCards(await read(sale + (page>1 ? '?page='+page : '')), seen);
      max = batch.max;
      checked += batch.checked;
      for (const card of batch.cards) {
        const offer = juraDetail(card,await read(card.path),new Date().toISOString());
        if (offer) verified.push(offer);
      }
    }
    return result(true);
  } catch (error) {
    if (error instanceof Error && error.message === 'UK_MARKET') {
      return result(false,'Jura could not confirm the UK price. Check the delivery country and RRP.');
    }
    return result(false,'Jura Watches could not be checked in full. Recheck the sale and stock.');
  }
}
