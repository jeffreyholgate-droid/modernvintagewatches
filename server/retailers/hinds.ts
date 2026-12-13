import type { RetailOffer, RetailScan } from './types.js';

const origin = 'https://www.fhinds.co.uk';
const sale = '/sale-and-offers/sale-and-offer-watches';
const reject = /\b(?:pre[\s-]?(?:owned|loved|order)|used|unworn|ex[\s-]?display|display model|second[\s-]?hand|refurbished|sold out|out of stock|watch strap only|watch winder|gift set)\b/i;
const pound = /<span class="price">\s*(?:£|&#163;|&pound;)([\d,.]+)\s*<\/span>\s*<span class="rrp-price">RRP(?:\s|&nbsp;)+(?:£|&#163;|&pound;)([\d,.]+)\s*<\/span>/i;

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

function watchCards(page: string) {
  const cards = page.split('<div class="product-display-box ').slice(1);
  return cards.flatMap(card => {
    const tile = card.split('<div class="product-actions">')[0];
    const link = /<a class="image-hover-zoom-wrapper" href="(\/[a-z0-9-]+-(W\d{3,8}))"/i.exec(tile);
    const amounts = prices(tile);
    // Product URL paths are limited to the site's watch SKUs. Never fetch
    // arbitrary links, images, basket actions or filtered list variants.
    if (!link || !amounts || reject.test(tile) || !/watch/i.test(link[1])) return [];
    return [{ ...amounts, path: link[1], sku: link[2] }];
  });
}

function verified(card: ReturnType<typeof watchCards>[number], html: string): RetailOffer | null {
  const url = origin + card.path;
  const priceArea = html.split('<div class="prices-and-rating">')[1]?.split('<div class="product-rating')[0];
  const visible = prices(priceArea ?? '');
  if (!visible || visible.pricePence !== card.pricePence || visible.rrpPence !== card.rrpPence) return null;
  for (const script of html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/gi)) {
    let graph;
    try { graph = JSON.parse(script[1]); } catch { continue; }
    const products = [graph].flat().filter(row => row?.['@type'] === 'Product' && row.sku === card.sku);
    if (products.length !== 1) continue;
    const product = products[0];
    const offer = Array.isArray(product.offers) && product.offers.length === 1 && product.offers[0];
    if (typeof product.name !== 'string' || product.name.length > 230 || /[<>]/.test(product.name) ||
        !/\bwatch\b/i.test(product.name) || reject.test(product.name) ||
        !offer || offer.url !== url || offer.priceCurrency !== 'GBP' ||
        !/^(?:https?:\/\/schema\.org\/)?NewCondition$/.test(offer.itemCondition) ||
        !/^https?:\/\/schema\.org\/InStock$/.test(offer.availability) ||
        pence(String(offer.price)) !== visible.pricePence) return null;
    const title = product.name.replace(/\s+-\s+W\d+$/i, '').trim();
    return { retailer: 'F.Hinds', title, url, ...visible, checkedAt: new Date().toISOString(), inStock: true, condition: 'new' };
  }
  return null;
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
    const seen = new Set<string>();
    for (const row of rows.slice(0, 12)) {
      if (seen.has(row.path)) continue;
      seen.add(row.path);
      const detail = await load(row.path);
      checked++;
      const item = verified(row, detail);
      if (item) offers.push(item);
    }
    if (offers.length) return { offers, checked, complete: false, issue: 'First F.Hinds sale page only. Stock, new condition and both prices checked individually.' };
  } catch { /* Never disclose retailer HTML or errors to the queue. */ }
  return { offers, checked, complete: false, issue: 'F.Hinds checks are incomplete. Only confirmed offers are included.' };
}
