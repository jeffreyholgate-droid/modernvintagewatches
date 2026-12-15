import type { RetailOffer, RetailScan } from './types.js';
import { cleanOffer, qualifyingDiscount } from './policy.js';

const origin = 'https://www.fhinds.co.uk';
const sale = '/sale-and-offers/sale-and-offer-watches';
const reject = /\b(?:pre[\s-]?(?:owned|loved|order)|used|unworn|ex[\s-]?display|display model|second[\s-]?hand|refurbished|sold out|out of stock|watch strap only|watch winder|gift set)\b/i;
// Both shops sometimes display a previous price between the sale price and RRP.
// The previous price must never be used to calculate the discount.
const pound = /<span class="price">\s*(?:£|&#163;|&pound;)([\d,.]+)\s*<\/span>\s*(?:<span class="was-price">\s*(?:£|&#163;|&pound;)[\d,.]+\s*<\/span>\s*)?<span class="rrp-price">RRP(?:\s|&nbsp;)+(?:£|&#163;|&pound;)([\d,.]+)\s*<\/span>/i;

function pence(value: string) {
  if (!/^(?:\d+|\d{1,3}(?:,\d{3})+)\.\d{2}$/.test(value)) return 0;
  const n = Number(value.replace(/[,.]/g, ''));
  return Number.isSafeInteger(n) && n > 0 ? n : 0;
}

function prices(section: string) {
  const match = pound.exec(section);
  if (!match) return null;
  const pricePence = pence(match[1]);
  const rrpPence = pence(match[2]);
  if (!pricePence || pricePence >= rrpPence) return null;
  return { pricePence, rrpPence, rrpEvidence: 'RRP £' + match[2] };
}

const active = (html:string) => html.replace(/<!--[\s\S]*?-->|<(template|style)\b[^>]*>[\s\S]*?<\/\1>/gi,'');
const visible = (html:string) => active(html).replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,'');

function watchCards(page: string) {
  type Card = NonNullable<ReturnType<typeof prices>> & {path:string; sku:string};
  const bySku = new Map<string, Card | null>();
  for (const card of visible(page).split('<div class="product-display-box ').slice(1)) {
    const tile = card.split('<div class="product-actions">')[0];
    const link = /<a class="image-hover-zoom-wrapper" href="(\/[a-z0-9-]+-(W\d{3,8}))"/i.exec(tile);
    // Product URL paths are limited to the site's watch SKUs. Never fetch
    // arbitrary links, images, basket actions or filtered list variants.
    if (!link || !/watch/i.test(link[1])) continue;
    const [, path, sku] = link;
    const amounts = prices(tile);
    const prior = bySku.get(sku);
    // Missing, conflicting or sub-threshold cards cannot consume a detail
    // slot, even if another copy of the same SKU looks eligible.
    if (prior === null || !amounts || reject.test(tile) ||
        !qualifyingDiscount(amounts.pricePence, amounts.rrpPence) ||
        (prior && (prior.path !== path || prior.pricePence !== amounts.pricePence || prior.rrpPence !== amounts.rrpPence))) {
      bySku.set(sku, null);
      continue;
    }
    bySku.set(sku, { ...amounts, path, sku });
  }
  return [...bySku.values()].filter((item):item is Card => !!item)
    .sort((a,b) => a.pricePence/a.rrpPence - b.pricePence/b.rrpPence);
}

function verified(card: ReturnType<typeof watchCards>[number], html: string, retailer = 'F.Hinds', visiblePage = visible(html)): RetailOffer | null {
  const url = (retailer === 'Chapelle' ? 'https://www.chapelle.co.uk' : origin) + card.path;
  const sections = visiblePage.split('<div class="prices-and-rating">');
  if (sections.length !== 2) return null;
  const priceArea = sections[1].split('<div class="product-rating')[0];
  if (priceArea.split('class="price"').length !== 2 || priceArea.split('class="rrp-price"').length !== 2) return null;
  const visible = prices(priceArea);
  if (!visible || visible.pricePence !== card.pricePence || visible.rrpPence !== card.rrpPence) return null;
  let result: RetailOffer | null = null;
  for (const script of html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/gi)) {
    let graph;
    try { graph = JSON.parse(script[1]); } catch { continue; }
    const products = [graph].flat().filter(row => row?.['@type'] === 'Product' && row.sku === card.sku);
    if (!products.length) continue;
    if (products.length !== 1 || result) return null;
    const product = products[0];
    const offer = Array.isArray(product.offers) && product.offers.length === 1 && product.offers[0];
    if ((product.url !== undefined && product.url !== url) ||
        typeof product.name !== 'string' || product.name.length > 230 || /[<>]/.test(product.name) ||
        !/\bwatch\b/i.test(product.name) || reject.test(product.name) ||
        !offer || offer.url !== url || offer.priceCurrency !== 'GBP' ||
        !/^(?:https?:\/\/schema\.org\/)?NewCondition$/.test(offer.itemCondition) ||
        !/^https?:\/\/schema\.org\/InStock$/.test(offer.availability) ||
        pence(String(offer.price)) !== visible.pricePence) return null;
    const title = product.name.replace(/\s+-\s+W\d+$/i, '').trim();
    result = { retailer, title, url, ...visible, checkedAt: new Date().toISOString(), inStock: true, condition: 'new' };
  }
  return result;
}

// Reconfirm a reviewed product against the same public page. Never silently
// change the approved watch or its pricing when a seller updates the listing.
export function recheckHinds(previous: RetailOffer, html: string): RetailOffer | null {
  const shop = previous.retailer === 'F.Hinds' ? origin :
    previous.retailer === 'Chapelle' ? 'https://www.chapelle.co.uk' : null;
  if (!shop || !cleanOffer(previous) || previous.rrpConflict ||
      !qualifyingDiscount(previous.pricePence, previous.rrpPence) ||
      !previous.url.startsWith(shop + '/') || !previous.reference ||
      !previous.title.split(/\s+/).includes(previous.reference)) return null;
  const path = previous.url.slice(shop.length);
  const sku = /^\/[a-z0-9-]+-(W\d{3,8})$/i.exec(path)?.[1];
  if (!sku || !/-watch(?:-|$)/i.test(path)) return null;
  const page = active(html);
  const view = visible(page);
  const headings = [...view.matchAll(/<h1\b[^>]*>([^<>]*)<\/h1>/gi)];
  if (headings.length !== 1 || headings[0][1].trim() !== previous.title + ' - ' + sku) return null;
  const fresh = verified({ ...previous, path, sku }, page, previous.retailer, view);
  if (!fresh || fresh.title !== previous.title || fresh.url !== previous.url) return null;
  return { ...previous, checkedAt: fresh.checkedAt };
}

// Only the public, unfiltered sale and direct product pages are read.
// One page per scan limits traffic. Each offer requires a second independent
// stock/condition check, since the sale itself includes unavailable products.
export async function scanHinds(): Promise<RetailScan> {
  const offers: RetailOffer[] = [];
  let checked = 0;
  const deadline = Date.now() + 18000;
  const blocked: RegExp[] = [];
  async function load(path: string) {
    const remaining = deadline - Date.now();
    if (remaining <= 0 || blocked.some(re => re.test(path))) throw Error('STOP');
    const response = await fetch(origin + path, {
      method: 'GET', redirect: 'error', signal: AbortSignal.timeout(Math.min(remaining, 5500)),
      headers: { 'User-Agent': 'MVW/1.0 (private watch comparison)', Accept: 'text/html, text/plain' },
    });
    const expected = path === '/robots.txt' ? 'text/plain' : 'text/html';
    if (!response.ok || !response.body || !response.headers.get('content-type')?.startsWith(expected)) throw Error('UNAVAILABLE');
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let html = '', total = 0;
    try {
      for (;;) {
        const chunk = await reader.read();
        if (chunk.done) return html + decoder.decode();
        total += chunk.value.length;
        if (total > 1_000_000) throw Error('OVERSIZE');
        html += decoder.decode(chunk.value, { stream: true });
      }
    } finally { await reader.cancel().catch(() => {}); }
  }
  try {
    const robots = await load('/robots.txt');
    if (!/^User-agent:\s*\*/im.test(robots)) throw Error('POLICY');
    for (const group of robots.split(/\r?\n\s*\r?\n/)) {
      if (!/^User-agent:[ \t]*(?:\*|MVW(?:\/1\.0)?)[ \t]*$/im.test(group)) continue;
      if (/^Crawl-delay:/im.test(group)) throw Error('POLICY');
      for (const [, rule] of group.matchAll(/^[ \t]*Disallow:[ \t]*([^\s#]+)/gim)) {
        const path = rule.split('*').map(part => part.replace(/[.?+^$(){}|[\]\\]/g, '\\$&')).join('.*');
        blocked.push(new RegExp('^' + path, 'i'));
      }
    }
    const page = await load(sale);
    const rows = watchCards(page);
    for (const row of rows.slice(0, 12)) {
      const detail = await load(row.path);
      checked++;
      const item = verified(row, active(detail));
      if (item) offers.push(item);
    }
    if (checked) return { offers, checked, complete: false,
      issue: 'First F.Hinds sale page only. '+checked+' of '+rows.length+' qualifying cards checked individually, largest discounts first.' };
  } catch { /* Never disclose retailer HTML or errors to the queue. */ }
  return { offers, checked, complete: false, issue: 'F.Hinds checks are incomplete. Only confirmed offers are included.' };
}
