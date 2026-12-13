import type { RetailOffer, RetailScan } from './types.js';
import { directory } from './directory.js';

// Authorised server-side snapshots only. No outbound requests, redirects,
// linked images, browser inputs or website scraping. See docs/approved-retail-feed.md.
const hosts = new Map(directory.map(({ name, url }) => [name, new URL(url).hostname]));
const rrpLabel = /^(?:RRP|Recommended Retail Price)\s*:?\s*£\s*([1-9]\d{0,5}|[1-9]\d{0,2},\d{3})(?:\.(\d\d))?$/i;
const excluded = /\b(?:pre[ -]?(?:owned|loved|order)|second[ -]?hand|refurbished|ex[ -]?(?:display|demo)|display model|used|as new|like new|reconditioned|unworn|open[ -]?box|customer return|display stock|replica|parts only|damaged|bracelet only|out of stock|sold out|unavailable|back[ -]?order|strap only|watch (?:strap|winder|box)|replacement strap|gift (?:card|voucher))\b/i;
const invalid = (issue: string): RetailScan => ({ offers: [], complete: false, checked: 0, issue });
const evidenceIssue = 'The retailer feed has missing or conflicting product evidence.';
const dateIssue = 'Provide a verified retailer snapshot from the last 24 hours.';
function plain(value: unknown, max: number): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= max &&
    value === value.trim() && !/[<>\u0000-\u001f\u007f]/.test(value);
}

function parseDate(value: unknown, now: number): string | undefined {
  if (typeof value !== 'string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{3})?Z$/.test(value)) return;
  const timestamp = Date.parse(value);
  const iso = value.includes('.') ? value : value.slice(0, -1) + '.000Z';
  if (Number.isFinite(timestamp) && new Date(timestamp).toISOString() === iso &&
      timestamp <= now && now - timestamp < 86_400_000) return value;
}

function productKey(url: unknown, name: string, merchantDomains: Record<string, unknown>): string | undefined {
  if (!plain(url, 512) || !url.startsWith('https://')) return;
  const expected = hosts.get(name) ?? (Object.hasOwn(merchantDomains, name) ? merchantDomains[name] : undefined);
  if (!plain(expected, 150) || !/^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+(?:co\.uk|uk|com|net)$/i.test(expected)) return;
  let parsed: URL;
  try { parsed = new URL(url); } catch { return; }
  if (parsed.hostname.replace(/^www\./, '') !== expected.replace(/^www\./, '') ||
      url !== parsed.origin + parsed.pathname || parsed.port || parsed.username || parsed.password ||
      !/^\/[a-z0-9][a-z0-9_./+%-]+$/i.test(parsed.pathname) || /%(?!2b|20|26|27|28|29)/i.test(parsed.pathname) ||
      /\/(?:checkout|basket|cart|account|search|login|redirect|stock|bag)(?:\/|$)/i.test(parsed.pathname) ||
      excluded.test(parsed.pathname.replace(/[-_]|%20/g, ' '))) return;
  if (name === 'Beaverbrooks') {
    const match = /^\/(\d{6,10})\/[a-zA-Z0-9-]{2,220}\/p$/.exec(parsed.pathname);
    return match && parsed.hostname === 'www.beaverbrooks.co.uk' ? 'beaverbrooks.co.uk/' + match[1] : undefined;
  }
  return parsed.hostname.replace(/^www\./, '') + parsed.pathname.replace(/\/$/, '');
}

export function readApprovedFeed(raw: string | undefined, now = Date.now(), beaverbrooksOnly = false): RetailScan {
  const permissionIssue = beaverbrooksOnly
    ? 'Beaverbrooks requires commercial permission and a current authorised product feed.'
    : 'Connect an authorised retail feed with commercial permission.';
  if (!raw) return invalid(permissionIssue);
  if (raw.length > 500_000) return invalid(evidenceIssue);
  let feed: unknown;
  try { feed = JSON.parse(raw); } catch { return invalid(evidenceIssue); }
  if (!feed || typeof feed !== 'object' || !('commercialUseApproved' in feed) || feed.commercialUseApproved !== true) {
    return invalid(permissionIssue);
  }
  const checkedAt = parseDate('checkedAt' in feed && feed.checkedAt, now);
  if (!checkedAt) return invalid(dateIssue);
  const domains = 'merchantDomains' in feed ? feed.merchantDomains : {};
  if (!domains || typeof domains !== 'object' || Array.isArray(domains) ||
      !('offers' in feed) || !Array.isArray(feed.offers) || !feed.offers.length || feed.offers.length > 1000) {
    return invalid(evidenceIssue);
  }

  const offers: RetailOffer[] = [];
  const seen = new Set<string>();
  for (const row of feed.offers) {
    if (!row || row.category !== 'watch' || row.condition !== 'new' || row.currency !== 'GBP' ||
        typeof row.inStock !== 'boolean' || !plain(row.title, 200) ||
        (row.reference !== undefined && !plain(row.reference, 64)) ||
        excluded.test(row.title) || !plain(row.rrpEvidence, 80) ||
        !Number.isSafeInteger(row.pricePence) || row.pricePence < 50 || row.pricePence > 99_999_999) {
      return invalid(evidenceIssue);
    }
    const retailer = beaverbrooksOnly && row.retailer === undefined ? 'Beaverbrooks' : row.retailer;
    if (!plain(retailer, 80) || (beaverbrooksOnly && retailer !== 'Beaverbrooks')) return invalid(evidenceIssue);
    const product = productKey(row.url, retailer, domains as Record<string, unknown>);
    const label = rrpLabel.exec(row.rrpEvidence);
    if (!product || !label || seen.has(product)) return invalid(evidenceIssue);
    seen.add(product);
    const verified = row.checkedAt === undefined ? checkedAt : parseDate(row.checkedAt, now);
    if (!verified || Date.parse(verified) > Date.parse(checkedAt)) return invalid(dateIssue);
    const rrpPence = Number(label[1].replace(',', '')) * 100 + Number(label[2] ?? 0);
    if (rrpPence > 99_999_999 || (row.rrpPence !== undefined && row.rrpPence !== rrpPence)) return invalid(evidenceIssue);
    if (!row.inStock) continue;
    offers.push({
      retailer, title: row.title, url: row.url, pricePence: row.pricePence,
      ...(row.reference ? { reference: row.reference } : {}),
      rrpPence, rrpEvidence: row.rrpEvidence, inStock: true, condition: 'new', checkedAt: verified,
    });
  }
  return { offers, checked: seen.size, complete: true };
}

export async function scanApprovedFeed(): Promise<RetailScan> {
  return readApprovedFeed(process.env.MVW_RETAIL_FEED_JSON);
}
