import type { RetailOffer } from './types.js';

// Both thresholds are inclusive, independent of display rounding.
export function priorityDiscount(pricePence: number, rrpPence: number) {
  return qualifyingDiscount(pricePence,rrpPence) && pricePence * 100 <= rrpPence * 60;
}

type RankedOffer = { stale:boolean; pricePence:number; rrpPence:number; passesMargin:boolean; rrpConflict?:boolean };
export function priorityOrder(a: RankedOffer, b: RankedOffer) {
  return Number(a.stale) - Number(b.stale)
    || Number(priorityDiscount(b.pricePence,b.rrpPence)) - Number(priorityDiscount(a.pricePence,a.rrpPence))
    || Number(b.passesMargin) - Number(a.passesMargin)
    || Number(!!a.rrpConflict) - Number(!!b.rrpConflict)
    || a.pricePence / a.rrpPence - b.pricePence / b.rrpPence;
}

export const refreshIntervalMs = 12 * 3600_000;
export function checkDue(checkedAt?:string, now=Date.now()) {
  return !checkedAt || !Number.isFinite(Date.parse(checkedAt)) || now-Date.parse(checkedAt)>=refreshIntervalMs;
}

export const qualifyingDiscount = (pricePence: number, rrpPence: number) =>
  [pricePence, rrpPence].every(p => Number.isSafeInteger(p) && p >= 50 && p <= 99_999_999)
  && pricePence * 100 <= rrpPence * 85;

export function pence(text: string) {
  const amount = /^(?:£\s*)?((?:\d{1,3}(?:,\d{3})+|\d+))(?:\.(\d{1,2}))?$/.exec(text.trim());
  if (!amount) return 0;
  const n = Number(amount[1].replaceAll(',', '')) * 100 + Number((amount[2] ?? '').padEnd(2, '0'));
  return Number.isSafeInteger(n) && n <= 99_999_999 ? n : 0;
}

const excluded = /\b(?:pre[\s-]?(?:owned|loved|order)|used|second[\s-]?hand|ex[\s-]?display|refurbished|reconditioned|open[\s-]?box|display (?:model|stock)|like new|as new|out of stock|sold out|strap only|bracelet only|watch winder|replica|parts only|damaged)\b/i;
const plain = (s: unknown, min: number, max: number): s is string =>
  typeof s === 'string' && s.trim().length >= min && s.length <= max && !/[<>\x00-\x1f]/.test(s);

export function productLink(raw: unknown) {
  if (!plain(raw, 8, 2048) || /\s/.test(raw)) return null;
  try {
    const url = new URL(raw);
    if (url.protocol !== 'https:' || url.username || url.password || url.port || url.pathname === '/' ||
        !/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(url.hostname) || /\.(?:local|internal|localhost)$/i.test(url.hostname)) return null;
    // User-supplied product links are for human review. No network request is made.
    url.hash = '';
    for (const key of [...url.searchParams.keys()]) if (/^(utm_|gclid|fbclid|awc|affid)/i.test(key)) url.searchParams.delete(key);
    url.searchParams.sort();
    return url.href;
  } catch { return null; }
}


export function cleanOffer(value: unknown): RetailOffer | null {
  const row = value as RetailOffer;
  if (!row || row.condition !== 'new' || row.inStock !== true || !plain(row.title, 3, 200) ||
      !plain(row.retailer, 2, 80) || !plain(row.rrpEvidence, 3, 240) ||
      (row.reference !== undefined && !plain(row.reference, 1, 100)) ||
      !Number.isSafeInteger(row.pricePence) || !Number.isSafeInteger(row.rrpPence) ||
      row.pricePence < 50 || row.rrpPence < 50 || row.pricePence > 99_999_999 || row.rrpPence > 99_999_999 ||
      typeof row.checkedAt !== 'string' || !Number.isFinite(Date.parse(row.checkedAt)) ||
      Date.parse(row.checkedAt) > Date.now() + 60_000) return null;
  const url = productLink(row.url);
  const words = (row.title + ' ' + (url ? new URL(url).pathname : '')).replace(/[-_]|%20/g, ' ');
  if (!url || excluded.test(words) ||
      /\b(?:ex demo|unworn|back order|unavailable|customer return|shop soiled|watch (?:box|roll|winder)|replacement strap|gift (?:card|voucher)|spare parts|handbag|necklace|earrings)\b/i.test(words)) return null;
  // A previous price, a percentage and a struck-through amount are not RRP evidence.
  const label = /\b(?:RRP|recommended retail price)\b\s*[:=–-]?\s*(?:GBP\s*)?(£?\s*[\d,.]+)/i.exec(row.rrpEvidence);
  if (!label || pence(label[1]) !== row.rrpPence ||
      /\b(?:not|no|without|estimated|unverified|unknown|assumed|approx(?:imate)?|USD|EUR)\b|[$€]/i.test(row.rrpEvidence)) return null;
  return { retailer: row.retailer.trim(), url, title: row.title.trim(),
    ...(row.reference ? {reference: row.reference.trim()} : {}), pricePence: row.pricePence,
    rrpPence: row.rrpPence, rrpEvidence: row.rrpEvidence.trim(), condition: 'new',
    ...(row.rrpConflict || /different figure/i.test(row.rrpEvidence) ? {rrpConflict:true} : {}),
    inStock: true, checkedAt: new Date(row.checkedAt).toISOString() };
}

const headings = 'retailer,url,title,reference,price_gbp,rrp_gbp,rrp_evidence,in_stock,condition';
export function readRetailCSV(contents: unknown, checkedAt: string) {
  if (typeof contents !== 'string' || !contents) throw Error('RETAIL_INVALID_CSV');
  if (Buffer.byteLength(contents) > 3_000_000) throw Error('RETAIL_TOO_MANY');
  const rows: string[][] = [];
  let row: string[] = [], cell = '', quoted = false, closed = false;
  const text = contents.replace(/^\uFEFF/, '').replace(/\r\n?/g,'\n') + '\n';
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"') {
        if (text[i+1] === '"') { cell += '"'; i++; }
        else { quoted = false; closed = true; }
      } else cell += ch;
    } else if (ch === ',' || ch === '\n') {
      row.push(cell.trim()); cell = ''; closed = false;
      if (row.length > 9) throw Error('RETAIL_INVALID_CSV');
      if (ch === '\n') {
        if (row.some(Boolean)) rows.push(row);
        row = [];
        if (rows.length > 3001) throw Error('RETAIL_TOO_MANY');
      }
    } else if (ch === '"' && !cell && !closed) quoted = true;
    else if (closed || ch === '"') throw Error('RETAIL_INVALID_CSV');
    else cell += ch;
  }
  if (quoted || rows.length < 2 || rows[0].length !== 9 || rows[0].join(',') !== headings ||
      rows.some(r => r.length !== 9)) throw Error('RETAIL_INVALID_CSV');
  return rows.slice(1).map(([retailer,url,title,reference,price,rrp,rrpEvidence,stock,condition]) => ({
    retailer, url, title, ...(reference ? {reference} : {}), pricePence: pence(price), rrpPence: pence(rrp),
    rrpEvidence, inStock: stock.toLowerCase() === 'true', condition: condition.toLowerCase(), checkedAt,
  }));
}
