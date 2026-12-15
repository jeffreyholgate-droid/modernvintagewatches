import { Category, PublishState } from '../types.js';
import { pricingForItem, type PricingQuote } from '../api/_lib/pricing.js';
import type { Settings, AppStateItem } from '../api/_lib/db.js';
import type { Operation } from '../api/_lib/order-operations.js';
import type { RetailQueue } from '../server/retailers/types.js';
import { checkDue } from '../server/retailers/policy.js';

export type CostSettings = Pick<Settings, 'marginPercent' | 'pricingPolicy'>;
export type InventoryWatch = Pick<AppStateItem, 'id' | 'category' | 'status' | 'publishStatus' | 'titleRaw' |
  'titleBoutique' | 'photoSelection' | 'priceGbp' | 'shippingGbp'> & { pricing?: PricingQuote | null };
type SummaryOrder = { status: string; operation: Pick<Operation, 'state'> | null; stripeSessionId: string | null };
export type Candidate = {
  id: string; title: string; sourceGbp: number; postageGbp: number; retailPence: number; rrpPence?: number;
};

export function orderSummary(orders: SummaryOrder[]) {
  const counts = { sourcing: 0, inspection: 0, dispatch: 0, refunds: 0, review: 0,
    pending: 0, unknown: 0, closed: 0 };
  for (const order of orders) {
    if (order.status === 'payment_review' || (order.status === 'pending_payment' && !order.stripeSessionId)) {
      counts.review++;
    } else if (order.status === 'pending_payment') counts.pending++;
    else if (order.status === 'expired') counts.closed++;
    else if (order.status === 'paid_awaiting_source') {
      switch (order.operation?.state ?? 'awaiting_source') {
        case 'awaiting_source': case 'purchase_in_progress': counts.sourcing++; break;
        case 'sourced': counts.inspection++; break;
        case 'inspected': counts.dispatch++; break;
        case 'refund_requested': counts.refunds++; break;
        case 'refunded': case 'dispatched': counts.closed++; break;
        default: counts.unknown++;
      }
    } else counts.unknown++;
  }
  return { ...counts, open: orders.length - counts.closed - counts.pending };
}

export function inventorySummary(items: InventoryWatch[]) {
  const watches = items.filter(item => item.category === Category.WATCH);
  const active = watches.filter(item => item.status === 'ACTIVE');
  const candidates: Candidate[] = [];
  for (const item of active) {
    if (!item.pricing || item.photoSelection?.decision === 'hold') continue;
    candidates.push({ id: 'used-' + item.id, title: item.titleBoutique || item.titleRaw,
      sourceGbp: item.priceGbp, postageGbp: item.shippingGbp, retailPence: item.pricing.retailPricePence });
  }
  return {
    active: active.length,
    published: active.filter(item => item.publishStatus === PublishState.PUBLISHED).length,
    drafts: active.filter(item => item.publishStatus === PublishState.DRAFT).length,
    photos: active.filter(item => item.photoSelection?.decision !== 'suitable').length,
    reserved: watches.filter(item => item.status === 'RESERVED').length,
    unpriced: active.filter(item => !item.pricing).length,
    candidates,
  };
}

export function retailSummary(queue: RetailQueue, now: number) {
  const offers = new Map(queue.offers.map(o => [o.id, o]));
  const selections = queue.newPreview?.selections;
  const candidates: Candidate[] = [];
  const recheck: string[] = [];
  let hidden = 0;
  let priority = 0;
  for (const selection of selections ?? []) {
    const offer = offers.get(selection.offerId);
    const time = Date.parse(offer?.checkedAt ?? '');
    const stale = !offer || offer.stale || !Number.isFinite(time) || time > now + 60000 ||
      now - time >= 24 * 3600_000;
    const blocked = stale || !selection.shown || !offer?.passesMargin || !!offer.rrpConflict ||
      !offer.inStock || !offer.retailPricePence;
    if (blocked || checkDue(offer?.checkedAt, now)) recheck.push(selection.reference);
    if (blocked || !offer || !offer.retailPricePence) { hidden++; continue; }
    if (offer.priority) priority++;
    candidates.push({ id: 'new-' + offer.id, title: selection.brand + ' ' + selection.model + ' · ' + selection.reference,
      sourceGbp: offer.pricePence / 100, postageGbp: 0, retailPence: offer.retailPricePence, rrpPence: offer.rrpPence });
  }
  const sources = queue.sources.filter(s => s.mode === 'scan');
  return { selected: selections?.length ?? null, hidden, priority, recheck, candidates,
    due: sources.filter(s => checkDue(s.checkedAt, now) || !!s.issue || s.complete === false).map(s => s.name),
    scanners: sources.length };
}

export function quoteScenario(watch: Candidate, settings: CostSettings, extra: string, margin: string) {
  if (!settings?.pricingPolicy || !settings.marginPercent || !watch) return { error: 'missing' } as const;
  const readAmount = (s: string) => /^\d{1,6}(?:\.\d{1,2})?$/.test(s) ? Number(s) : NaN;
  const add = extra === '' ? 0 : Math.round(readAmount(extra) * 100);
  const target = margin === '' ? settings.marginPercent.WATCH : readAmount(margin);
  if (!Number.isSafeInteger(add) || !Number.isFinite(target) || target < 5 || target > 60) {
    return { error: 'inputs' } as const;
  }
  try {
    const item = { category: Category.WATCH, priceGbp: watch.sourceGbp, shippingGbp: watch.postageGbp };
    const base = pricingForItem(item, settings);
    if (base.retailPricePence !== watch.retailPence) return { error: 'changed' } as const;
    const quote = pricingForItem(item, { ...settings, marginPercent: { ...settings.marginPercent, WATCH: target } });
    const contribution = quote.estimatedContributionPence - add;
    return { quote, contribution, rate: 100 * contribution / quote.retailPricePence, add,
      clearsDiscount: watch.rrpPence == null ? null : quote.retailPricePence * 100 <= watch.rrpPence * 85 };
  } catch { return { error: 'missing' } as const; }
}
