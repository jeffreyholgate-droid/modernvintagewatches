import type { EbayItem } from '../../types.js';
import { meetsSellerPolicy, type SellerEvidence, type SellerPolicy } from '../../server/inventory-refresh.js';
import type { OrderLine } from './orders.js';
import { checkSource, type SourceCheck } from './order-operations.js';

type Listing = Pick<EbayItem,'sellerName'|'titleRaw'|'ebayItemId'|'imageUrls'|'priceGbp'|'shippingGbp'|'category'>;
type Evidence = {
  policy: SellerPolicy;
  snapshot: (id: string) => Promise<(Listing & {id:string; url:string}) | null>;
  live: (ebayItemId:string) => Promise<(Listing & SellerEvidence)|null>;
};

function exactPence(value: number, expected: number) {
  return Number.isSafeInteger(expected) && expected >= 0 && Number.isFinite(value) &&
    Math.abs(value * 100 - expected) < 0.000001;
}

/** Use the private saved listing. A paid watch is already hidden from the public shop. */
export async function reviewOffer(line: OrderLine, evidence: Evidence): Promise<SourceCheck> {
  try {
    const [saved, offer] = await Promise.all([evidence.snapshot(line.itemId),evidence.live(line.ebayItemId)]);
    const result = await checkSource(line,async()=>offer);
    if (result.status !== 'available' || !offer) return result;
    if (!saved || !line.pricing || !saved.sellerName || !saved.titleRaw || !saved.imageUrls?.length) {
      return {...result, match: 'unverified'};
    }
    if (saved.id !== line.itemId || saved.url !== line.sourceUrl || saved.ebayItemId !== line.ebayItemId ||
        offer.ebayItemId !== line.ebayItemId || saved.category !== 'WATCH' || offer.category !== 'WATCH' ||
        offer.titleRaw !== saved.titleRaw || saved.sellerName !== offer.sellerName ||
        JSON.stringify(offer.imageUrls) !== JSON.stringify(saved.imageUrls)) return {...result, match:'listing_changed'};
    // Never accept a postage change that happens to offset a change in the item price.
    const {sourceItemPence, sourceShippingPence} = line.pricing;
    const unchanged = [saved,offer].every(row =>
      exactPence(row.priceGbp,sourceItemPence) && exactPence(row.shippingGbp,sourceShippingPence));
    if (!unchanged) return {...result, match:'cost_changed'};
    // Paid watches are excluded from inventory refresh, so check the seller again now.
    return {...result, match: meetsSellerPolicy(offer, evidence.policy) ? 'matched' : 'unverified'};
  } catch { return {status:'unknown', checkedAt:new Date().toISOString()}; }
}

export async function sourcingCheck(lines:OrderLine[], evidence:Evidence) {
  if (!lines.length || lines.length > 20) return 'SOURCE_UNVERIFIED';
  const results = await Promise.all(lines.map(line=>reviewOffer(line,evidence)));
  for (const result of results) {
    if (result.status === 'unavailable') return 'SOURCE_UNAVAILABLE';
    if (result.status !== 'available') return 'SOURCE_UNVERIFIED';
    if (result.match === 'listing_changed') return 'SOURCE_LISTING_CHANGED';
    if (result.match === 'cost_changed') return 'SOURCE_COST_CHANGED';
    if (result.match !== 'matched') return 'SOURCE_UNVERIFIED';
  }
  return null;
}
