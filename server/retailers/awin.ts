import { directory } from './directory.js';
import { cleanOffer, pence, productLink, qualifyingDiscount } from './policy.js';
import type { RetailOffer, RetailScan } from './types.js';

// Legacy Awin Create-a-Feed, single approved UK advertiser, comma-delimited UTF-8.
// No credentials, fetches or permissions are handled here. The caller must verify
// intended commercial use, merchant ID and a UTC export before enabling the feed.
// https://help.awin.com/developers/docs/hosting-feeds
const required = ['merchant_id','merchant_product_id','merchant_deep_link','product_name','merchant_category',
  'search_price','rrp_price','currency','condition','in_stock','last_updated'];
const failed = (issue: string): RetailScan => ({ checked: 0, offers: [], complete: false, issue });
const badCSV = 'Check the Awin CSV format, columns and size. Use one authorised UK retailer per feed.';
const maxRows = 10_000;

// Read one record at a time. Ignore blank lines, preserve escaped quotes and
// quoted line breaks. Reject broken quoting rather than shifting price columns.
function* records(csv: string) {
  const input = csv.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n') + '\n';
  let row: string[] = [], cell = '', quoted = false, closed = false;
  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (cell.length > 65_536) throw Error('Awin cell limit');
    if (quoted) {
      if (ch !== '"') cell += ch;
      else if (input[i + 1] === '"') { cell += '"'; i++; }
      else { quoted = false; closed = true; }
    } else if (ch === ',' || ch === '\n') {
      row.push(cell.trim());
      if (row.length > 180) throw Error('Awin header limit');
      cell = '';
      closed = false;
      if (ch === '\n') {
        if (row.length > 1 || row[0]) yield row;
        row = [];
      }
    } else if (ch === '"' && !closed && !cell) quoted = true;
    else if (closed || ch === '"') throw Error('Awin quote');
    else cell += ch;
  }
  if (quoted) throw Error('Awin incomplete data');
}

function timestamp(raw: string): number {
  // Accept explicit UTC or UTC exports without the Z. A date alone cannot
  // confirm the check time. Round-tripping rejects normalised invalid dates.
  const m = /^(\d{4}-\d\d-\d\d)[ T](\d\d:\d\d:\d\d)(\.\d{3})?(?:Z|\+00:00)?$/.exec(raw);
  if (!m) return NaN;
  const iso = m[1] + 'T' + m[2] + (m[3] ?? '.000') + 'Z';
  const ms = Date.parse(iso);
  return Number.isFinite(ms) && new Date(ms).toISOString() === iso ? ms : NaN;
}

function directProduct(raw: string, host: string, id: string) {
  const link = productLink(raw);
  if (!link) return;
  const url = new URL(link);
  const path = url.pathname;
  if (url.hostname.replace(/^www\./, '') !== host || url.search || path.length > 512 ||
      !/^\/[a-z0-9][a-z0-9._+%/-]+$/i.test(path) || /%(?!2b|20|26|27|28|29)/i.test(path) ||
      /\/(?:login|account|bag|basket|checkout|cart|redirect|search|register)(?:\/|$)/i.test(path)) return;
  if (id === 'beaverbrooks' && !/^\/\d{6,10}\/[a-z0-9-]{2,220}\/p$/i.test(path)) return;
  return url;
}

const watch = /\b(?:wrist\s*)?watch(?:es)?\b/i;
const accessoryCategory = /\b(?:straps?|bands?|bracelets?|jewellery|jewelry|cufflinks?)$/i;
const excluded = /\b(?:pre\s*(?:owned|loved|order)|ex\s*(?:display|demo)|second\s*hand|restored|used|refurbished|reconditioned|display (?:model|stock)|shop soiled|open box|watch straps?(?: only)?$|straps? only|winders?|watch (?:box(?:es)?|rolls?|bands?|cases?|parts|tools?)|accessor(?:y|ies)|gift (?:cards?|vouchers?)|bracelet only|batter(?:y|ies)|replacement|bundles?|spares?|rent)\b/i;

export function readAwinFeed(csv: string, retailerId: string, merchantId: string, now = Date.now()): RetailScan {
  const source = directory.find(d => d.id === retailerId);
  if (!source || typeof merchantId !== 'string' || !/^[1-9]\d{0,11}$/.test(merchantId)) {
    return failed('Check the retailer and authorised Awin advertiser ID.');
  }
  if (typeof csv !== 'string' || Buffer.byteLength(csv) > 4_000_000 || /[\u0000\uFFFD]/.test(csv) ||
      !Number.isSafeInteger(now)) return failed(badCSV);
  const host = new URL(source.url).hostname.replace(/^www\./, '');
  const offers: RetailOffer[] = [];
  const ids = new Set<string>(), paths = new Set<string>();
  let checked = 0, uncertain = 0;
  try {
    const input = records(csv);
    const header = input.next().value;
    if (!header || new Set(header).size !== header.length || required.some(k => !header.includes(k))) {
      return failed(badCSV);
    }
    const columns = new Map(header.map((name, i) => [name, i]));
    for (const cells of input) {
      if (++checked > maxRows || cells.length !== header.length) return failed(badCSV);
      const get = (name: string) => cells[columns.get(name) ?? -1] ?? '';
      if (get('merchant_id') !== merchantId) return failed('The Awin feed does not match the configured advertiser.');
      const productId = get('merchant_product_id');
      if (!productId || productId.length > 75 || /[\u0000-\u001f\u007f]/.test(productId) || ids.has(productId)) {
        return failed('Check the Awin product identifiers for missing or duplicate entries.');
      }
      ids.add(productId);
      const title = get('product_name'), category = get('merchant_category');
      const kind = get('product_type');
      if (!watch.test(category) || accessoryCategory.test(category) || accessoryCategory.test(kind) ||
          [category, kind, title].some(s => excluded.test(s.replace(/[-_]+/g, ' '))) ||
          get('condition').toLowerCase() !== 'new' || get('currency') !== 'GBP' || get('in_stock') !== '1' ||
          !/^0?$/.test(get('pre_order')) || !/^1?$/.test(get('is_for_sale')) ||
          !/^(?:[1-9]\d*)?$/.test(get('stock_quantity')) ||
          !/^(?:in[ _-]?stock|available)?$/i.test(get('stock_status'))) continue;

      const updated = timestamp(get('last_updated'));
      if (!Number.isFinite(updated) || updated > now || now - updated >= 86_400_000 ||
          (get('valid_from') && !(timestamp(get('valid_from')) <= now)) ||
          (get('valid_to') && !(timestamp(get('valid_to')) > now))) {
        uncertain++; continue;
      }
      const url = directProduct(get('merchant_deep_link'), host, retailerId);
      const pricePence = pence(get('search_price')), rrpPence = pence(get('rrp_price'));
      if (!url || pricePence < 50 || rrpPence < 50) { uncertain++; continue; }
      if (excluded.test(url.pathname.replace(/[-_]|%20/g, ' '))) continue;
      const key = url.pathname.replace(/\/$/, '');
      if (paths.has(key)) return failed('The Awin feed contains a duplicate product URL.');
      paths.add(key);
      // Only the explicit recommended price column counts. Do not fall back
      // to product_price_old, display_price, savings or a rounded percentage.
      if (!qualifyingDiscount(pricePence, rrpPence)) continue;
      const offer = cleanOffer({
        retailer: source.name, url: url.href, title, reference: get('model_number') || undefined,
        pricePence, rrpPence, rrpEvidence: 'RRP £' + (rrpPence / 100).toFixed(2) + ' (Awin rrp_price)',
        condition: 'new', inStock: true, checkedAt: new Date(updated).toISOString(),
      });
      if (offer) offers.push(offer);
      else uncertain++;
    }
  } catch { return failed(badCSV); }
  if (!checked) return failed(badCSV);
  return uncertain
    ? { checked, offers, complete: false, issue: 'Some Awin entries lack a current UTC check, direct product link or price evidence.' }
    : { checked, offers, complete: true };
}
