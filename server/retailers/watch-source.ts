import type { RetailOffer, RetailScan } from './types.js';

const origin = 'https://www.thewatchsource.co.uk';
const sale = '/luxury-watches-on-sale.html';
const warranty = '/pages/warranty.html';
const retailer = 'The Watch Source';
const pagePath = (n: number) => n === 1 ? sale : sale + '&page=' + n;
const newStock = /TheWatchSource\.co\.uk confirms all watches to be brand new\b/i;
const excluded = /\b(?:pre[- ]?(?:owned|loved)|second[- ]?hand|used|unworn|refurbished|ex[- ]?display|display model|open[- ]?box|like new|as new|pre[- ]?order|out of stock|sold out|awaiting stock|strap only|watch strap|watch winder)\b/i;

function text(fragment: string) {
  return fragment.replace(/<[^>]*>/g, ' ').replace(/&(?:pound|#163|#xa3);/gi, '£')
    .replace(/&nbsp;/gi, ' ').replace(/&amp;/gi, '&').replace(/&(?:apos|#39);/gi, "'")
    .replace(/&quot;/gi, '"').replace(/\s+/g, ' ').trim();
}

function sterling(value: string) {
  const match = /^£\s*((?:\d{1,3}(?:,\d{3})+|\d+))(?:\.(\d{2}))?$/.exec(value);
  if (!match) return 0;
  const pence = Number(match[1].replaceAll(',', '')) * 100 + Number(match[2] ?? 0);
  return Number.isSafeInteger(pence) && pence > 0 ? pence : 0;
}

function productPath(url: string) {
  if (!url.startsWith(origin + '/') || url.length > 500) return null;
  const path = url.slice(origin.length);
  // No query actions, tracking links, cart, other origins or redirects.
  if (!/^\/[a-z0-9_-]+\/[a-z0-9_.+%-]+\.html$/i.test(path) ||
      /^\/(?:pages|account|includes|preowned|pre-owned|images)\//i.test(path) ||
      /%(?!7e|20|28|29|26)/i.test(path) || path.includes('..')) return null;
  return path;
}

function pricePair(rrp: string, price: string) {
  // SAVE percentages are rounded. Only the labelled RRP counts.
  const amount = /^RRP:\s*(£[\d,.]+)(?:\s*\((?:SAVE|YOU SAVE)\s*[\d.]+%\))?$/i.exec(rrp)?.[1];
  const pricePence = sterling(price.replace(/^Sale Price:?\s*/i, ''));
  const rrpPence = sterling(amount ?? '');
  if (!pricePence || pricePence >= rrpPence) return null;
  return { pricePence, rrpPence, rrpEvidence: 'RRP: ' + amount };
}

function saleCard(card: string, checkedAt: string): RetailOffer | null {
  const link = /<a href="([^"]+)" title="([^"]+)"/i.exec(card);
  const model = /class="items-model" id="model_no-(\d+)">([^<]+)<\/div>/i.exec(card);
  const price = /class="items-price" id="price-(\d+)"[^>]*>([^<]+)<\/div>/i.exec(card);
  const rrp = /class="items-rrp">([^<]+)<\/div>/i.exec(card);
  if (!link || !model || !price || !rrp || model[1] !== price[1] || !productPath(link[1])) return null;
  if (!/<div class="instock-(?:47|next)"><\/div>/i.test(card)) return null;
  const title = text(link[2]);
  const reference = text(model[2]);
  if (!title || title.length > 200 || !reference || reference.length > 100 ||
      /[<>]/.test(title + reference) || excluded.test(text(card) + ' ' + title + ' ' + link[1])) return null;
  const prices = pricePair(text(rrp[1]), text(price[2]));
  if (!prices) return null;
  return { retailer, url: link[1], title, reference, ...prices, inStock: true, condition: 'new', checkedAt };
}

// The public in-stock sale is separate from the preowned and accessory ranges.
// Only accept the stock badges used by this catalogue, with its current warranty.
function catalogue(html: string, page: number, checkedAt: string) {
  const markup = html.replace(/<!--[\s\S]*?-->|<(?:script|style)\b[^>]*>[\s\S]*?<\/(?:script|style)>/gi, '')
    .replace(/\s+/g, ' ');
  if (!markup.includes('<title>Luxury Watches on Sale - Page ' + page + '</title>') ||
      !markup.includes('name="in_stock_special" value="1"')) throw Error('CATALOGUE');
  const pagination = /<ul class="pagination">(.+?)<\/ul>/i.exec(markup)?.[1];
  if (!pagination || !pagination.includes('class="active"')) throw Error('PAGINATION');
  const pages = [...pagination.matchAll(/href="\/luxury-watches-on-sale\.html&(?:amp;)?page=(\d+)"/gi)];
  const hasMore = pages.some(match => Number(match[1]) > page);
  const next = /<a href="([^"]+)"[^>]*rel="next"/i.exec(pagination)?.[1]?.replace('&amp;', '&');
  if (hasMore ? next !== pagePath(page + 1) : !!next) throw Error('PAGINATION');
  const grid = markup.split('id="items-thumbs">')[1]?.split('<nav class="items-pages">')[0];
  const cards = grid?.split('<div class="items-thumbs-main">').slice(1) ?? [];
  if (!cards.length || cards.length > 150 || !markup.includes('</html>')) throw Error('CATALOGUE');
  const offers: RetailOffer[] = [];
  for (const block of cards) {
    const card = block.split('<div class="items-buy">')[0];
    if (!card.includes('class="items-price"') || !card.includes('class="items-rrp"')) throw Error('CARD');
    const offer = saleCard(card, checkedAt);
    if (offer) offers.push(offer);
  }
  return { offers, checked: cards.length, hasMore };
}

async function read(path: string, deadline: number) {
  const remaining = deadline - Date.now();
  if (remaining < 1) throw Error('DEADLINE');
  const response = await fetch(origin + path, {
    method: 'GET', redirect: 'error', signal: AbortSignal.timeout(Math.min(remaining, 7000)),
    headers: { 'User-Agent': 'MVW/1.0 (private watch comparison)', Accept: 'text/html, text/plain' },
  });
  const type = path === '/robots.txt' ? 'text/plain' : 'text/html';
  if (!response.ok || !response.body || !response.headers.get('content-type')?.toLowerCase().startsWith(type))
    throw Error('UNAVAILABLE');
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let length = 0;
  let result = '';
  try {
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) return result + decoder.decode();
      length += chunk.value.length;
      if (length > 1_000_000) throw Error('PAGE_LIMIT');
      result += decoder.decode(chunk.value, { stream: true });
    }
  } finally { await reader.cancel().catch(() => {}); }
}

// Current policy uses simple disallows. Apply every block conservatively, and
// stop on an unsupported crawl delay or wildcard policy rather than ignoring it.
async function policy(deadline: number) {
  const robots = await read('/robots.txt', deadline);
  if (!/^User-agent:\s*\*/im.test(robots) || /^Crawl-delay:/im.test(robots)) throw Error('POLICY');
  const blocked = Array.from(robots.matchAll(/^[ \t]*Disallow:[ \t]*([^\s#]+)/gim), m => m[1]);
  return (path: string) => {
    if (blocked.some(rule => /[*$]/.test(rule) || path.startsWith(rule))) throw Error('POLICY');
    return read(path, deadline);
  };
}

export async function scanWatchSource(): Promise<RetailScan> {
  const deadline = Date.now() + 25000;
  const found = new Map<string, RetailOffer>();
  let checked = 0;
  try {
    const load = await policy(deadline);
    if (!newStock.test(text(await load(warranty)))) throw Error('CONDITION');
    for (let page = 1; page <= 15; page++) {
      const result = catalogue(await load(pagePath(page)), page, new Date().toISOString());
      checked += result.checked;
      for (const offer of result.offers) {
        const prior = found.get(offer.url);
        if (prior && (prior.pricePence !== offer.pricePence || prior.rrpPence !== offer.rrpPence ||
            prior.reference !== offer.reference)) {
          found.delete(offer.url);
          throw Error('CHANGED');
        }
        found.set(offer.url, offer);
      }
      if (!result.hasMore && found.size) return { checked, complete: true, offers: [...found.values()] };
      if (!result.hasMore) break;
    }
  } catch {
    // Do not return provider errors, HTML or URLs in an admin status message.
  }
  return { offers: [...found.values()], checked, complete: false,
    issue: 'The Watch Source sale could not be fully verified. Recheck stock and prices before shortlisting.' };
}

/** Optional second check of a particular watch, without accessing the basket.
 * The retailer's product JSON-LD can mislabel currency, so only the visible
 * GBP sale and RRP fields are price evidence. Never apply transfer discounts. */
export async function confirmWatchSource(offer: RetailOffer): Promise<boolean> {
  if (offer.retailer !== retailer || offer.condition !== 'new' || !offer.inStock ||
      !offer.reference || excluded.test(offer.title)) return false;
  const path = productPath(offer.url);
  if (!path) return false;
  try {
    const load = await policy(Date.now() + 12000);
    const page = (await load(path)).replace(/\s+/g, ' ');
    const title = /<title>([^<]*)<\/title>/i.exec(page)?.[1];
    if (!title || excluded.test(title) || !newStock.test(text(page)) ||
        !/"itemCondition"\s*:\s*"https?:\/\/schema\.org\/NewCondition"/i.test(page) ||
        !/"availability"\s*:\s*"https?:\/\/schema\.org\/InStock"/i.test(page)) return false;
    const mpn = /"mpn"\s*:\s*"([^"]+)"/i.exec(page)?.[1]?.replaceAll('\\/', '/');
    if (!mpn || mpn.toLowerCase() !== offer.reference.toLowerCase()) return false;
    const stock = /<table id="availability"[^>]*>(.+?)<\/table>/i.exec(page)?.[1];
    const pricing = /<div id="watch-pricing"[^>]*>(.+?)<form\b/i.exec(page)?.[1];
    if (!stock || !/^In Stock Yes\b/i.test(text(stock)) || !pricing) return false;
    const visible = text(pricing.replace(/<del\b[^>]*>.+?<\/del>/gi, ''));
    const match = /^Sale Price:\s*(£[\d,.]+)\s+(RRP:\s*£[\d,.]+)(?: YOU SAVE [\d.]+%)?$/i.exec(visible);
    if (!match) return false;
    const prices = pricePair(match[2], match[1]);
    return prices?.pricePence === offer.pricePence && prices?.rrpPence === offer.rrpPence;
  } catch { return false; }
}
