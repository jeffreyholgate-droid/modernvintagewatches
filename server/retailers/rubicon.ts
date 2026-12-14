import { cleanOffer, pence, qualifyingDiscount } from './policy.js';
import type { RetailOffer } from './types.js';

// Only renew reviewed Rotary Lumen offers. Rubicon's collection cards use
// collection-specific URLs, but the item, SKU and variant must be canonical.
export function recheckRubicon(previous: RetailOffer, html: string): RetailOffer | null {
  const checked = cleanOffer(previous);
  if (!checked || checked.rrpConflict || previous.retailer !== 'Rubicon Watches' ||
      !qualifyingDiscount(previous.pricePence, previous.rrpPence) || typeof html !== 'string') return null;
  const { reference, title, pricePence, rrpPence, url } = previous;
  if (!reference || !/^RGB100\d{2}\/\d{2}$/.test(reference) ||
      title !== 'Rotary Gents Lumen Automatic 40mm Sports Watch ' + reference ||
      url !== 'https://www.rubiconwatches.com/products/' + title.toLowerCase().replace(/[ /]/g, '-') ||
      previous.rrpEvidence !== 'RRP £' + (rrpPence / 100).toFixed(2)) return null;

  const source = html.replace(/<!--[\s\S]*?-->/g, '');
  const scripts = [...source.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/gi)];
  if (scripts.length !== 1 || !source.includes('Shopify.country = "GB";') ||
      !source.includes('Shopify.currency = {"active":"GBP"')) return null;
  let product;
  try { product = JSON.parse(scripts[0][1]); } catch { return null; }
  const offer = Array.isArray(product?.offers) && product.offers.length === 1 && product.offers[0];
  const sku = reference + '-NEW';
  if (!offer || product['@type'] !== 'Product' || product.name !== title || product.url !== url ||
      product.brand?.name !== 'Rotary' || product.sku !== sku || offer.sku !== sku ||
      offer['@type'] !== 'Offer' || offer.priceCurrency !== 'GBP' || pence(String(offer.price)) !== pricePence ||
      !/^https?:\/\/schema\.org\/InStock$/.test(offer.availability) ||
      [product, offer].some(item => item.itemCondition !== undefined &&
        !/^(?:https?:\/\/schema\.org\/)?NewCondition$/.test(item.itemCondition)) ||
      /\b(?:used|refurbished|pre[ -]?owned|ex[ -]?display|open[ -]?box|shop soiled)\b/i.test(product.description)) return null;

  const page = source.replace(/<(?:script|style)\b[^>]*>[\s\S]*?<\/(?:script|style)>/gi, '').replace(/\s+/g, ' ');
  // Trending items in the header have their own prices and RRPs.
  const sections = page.split('<h1 class="wt-product__name">');
  if (sections.length !== 2 || !sections[1].startsWith(title + '</h1>')) return null;
  const [head, body] = sections;
  const canonical = [...head.matchAll(/<link rel="canonical" href="([^"]+)"/g)];
  if (canonical.length !== 1 || canonical[0][1] !== url ||
      !head.includes('property="og:url" content="' + url + '"') ||
      !head.includes('property="og:price:currency" content="GBP"') ||
      pence(/property="og:price:amount" content="([\d.]+)"/.exec(head)?.[1] ?? '') !== pricePence ||
      !body.includes('<span>Code: </span>' + reference + '</p>') ||
      !body.includes('Model Number</td> <td class="product-specs__value">' + reference + '</td>')) return null;

  const prices = [...body.matchAll(/<span class="price-item price-item--(regular|sale) [^"]*wt-product__price__final[^"]*"> (£[\d,.]+) <\/span>/g)];
  const rrps = [...body.matchAll(/<span class="product-rrp__rrp">([^<]+)<\/span>/g)];
  if (prices.length !== 2 || prices[0][1] !== 'regular' || prices[1][1] !== 'sale' ||
      prices.some(match => pence(match[2]) !== pricePence) ||
      rrps.length !== 1 || rrps[0][1] !== previous.rrpEvidence) return null;

  // This theme always includes a hidden sold-out badge. Check the inventory
  // status and enabled buy button for the actual variant instead.
  const stock = [...body.matchAll(/<span class="product__inventory-status">([\s\S]*?)<\/span>/g)];
  const variant = /<input type="hidden" name="id" value="(\d+)"\s*>/.exec(body)?.[1];
  const button = /<button [^>]*name="add"[^>]*>/.exec(body)?.[0];
  if (stock.length !== 1 || stock[0][1].replace(/<[^>]*>/g, '').trim() !== 'In Stock' ||
      !variant || offer.url !== url + '?variant=' + variant || !button ||
      !button.includes('aria-label="Add to Cart ') || /\bdisabled\b/.test(button)) return null;
  return { ...previous, checkedAt: new Date().toISOString() };
}
