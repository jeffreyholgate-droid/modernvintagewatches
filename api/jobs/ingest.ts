import { json, methodNotAllowed, readJson } from '../_lib/respond.js';
import { requireAdmin } from '../_lib/auth.js';
import { retailHandler } from '../_lib/retail.js';
import { getItemById, getSettings, listItems, upsertItems, withdrawSourceItems, log } from '../_lib/db.js';
import { Category, PublishState } from '../../types.js';
import { EbayClient } from '../../server/ebay.js';
import { planInventoryRefresh } from '../../server/inventory-refresh.js';
import { discoveryIds, discoveryQueries, hasReviewPhotos } from '../../server/watch-discovery.js';

export default async function handler(req: any, res: any) {
  if (req.method !== 'POST' && req.method !== 'GET') {
    return methodNotAllowed(res, ['GET', 'POST']);
  }

  const ok = await requireAdmin(req, res);
  if (!ok) return;
  if (req.query?.channel !== undefined) {
    if (req.query.channel !== 'retail') return json(res, 400, { error: 'BAD_REQUEST' });
    return retailHandler(req, res);
  }

  // A single, read-only seller lookup while selecting photos. The browser
  // cannot choose an arbitrary eBay ID or trigger a refresh through this path.
  if (req.method === 'GET') {
    const id = req.query?.itemId;
    if (typeof id !== 'string' || !id || id.length > 100) return json(res, 400, { error: 'BAD_REQUEST' });
    let item;
    try { item = await getItemById(id); }
    catch { return json(res, 503, { error: 'INVENTORY_UNAVAILABLE' }); }
    if (!item || item.status !== 'ACTIVE' || item.category !== Category.WATCH) {
      return json(res, 404, { error: 'NOT_FOUND' });
    }
    const checkedAt = new Date().toISOString();
    try {
      const source = await new EbayClient().getSourceItem(item.ebayItemId, Category.WATCH);
      if (!source) return json(res, 200, { status: 'unavailable', checkedAt });
      const photosChanged = JSON.stringify(source.imageUrls) !== JSON.stringify(item.imageUrls);
      const priceChanged = source.priceGbp !== item.priceGbp || source.shippingGbp !== item.shippingGbp;
      const changed = photosChanged || priceChanged || item.sellerName !== source.sellerName || item.titleRaw !== source.titleRaw;
      return json(res, 200, { status: changed ? 'changed' : 'current', photosChanged, priceChanged, checkedAt });
    } catch {
      return json(res, 200, { status: 'unknown', checkedAt });
    }
  }

  let body: any;
  try { body = await readJson(req); }
  catch { return json(res, 400, { error: 'INVALID_JSON' }); }
  // An explicit action also fails closed on older deployments, where every
  // named action is rejected. Never let a diagnostic fall through to import.
  const checkOnly=body?.action==='checkDiscovery';
  if (body?.action !== undefined && !checkOnly) return json(res, 400, { error: 'BAD_REQUEST' });
  try {
    const settings = await getSettings();
    const priceMin = Number(body?.overrides?.priceMin?.WATCH ?? settings.priceMin.WATCH);
    const priceMax = Number(body?.overrides?.priceMax?.WATCH ?? settings.priceMax.WATCH);
    if (!Number.isFinite(priceMin) || !Number.isFinite(priceMax) || priceMin < 0 || priceMax < priceMin) {
      return json(res, 400, { error: 'INVALID_PRICE_RANGE' });
    }
    const policy = { ...settings, priceMin: { ...settings.priceMin, WATCH: priceMin }, priceMax: { ...settings.priceMax, WATCH: priceMax } };
    const ebay = new EbayClient();
    if(!checkOnly) await log('INFO', 'INGEST: refreshing stored source offers and searching current watches');
    const [existing, pages] = await Promise.all([
      listItems({ publishedOnly: false }),
      Promise.all(discoveryQueries().map(q=>ebay.searchItems(Category.WATCH, priceMin, priceMax, q))),
    ]);
    const known=new Set(existing.map(item=>item.ebayItemId));
    const candidates = discoveryIds(pages,known,policy);
    if(checkOnly) return json(res,200,{readOnly:true,searches:pages.length,
      summaries:pages.reduce((n,page)=>n+page.length,0),discovered:candidates.length});
    const plan = await planInventoryRefresh({
      existing,
      candidateIds: candidates,
      policy,
      getSourceItem: async (id, category) => {
        const discovery=!known.has(id);
        const item=await ebay.getSourceItem(id,category,discovery);
        if (discovery && item && !hasReviewPhotos(item)) throw new Error('EBAY_ITEM_INELIGIBLE');
        return item;
      },
    });
    // Withdraw first: a policy-change withdrawal is guarded by the timestamp
    // from before this scan's source update. Orders/newer scans still win.
    const withdrawn = await withdrawSourceItems(plan.withdrawals);
    const count = await upsertItems([...plan.sourceUpdates, ...plan.newItems].map(item => ({
      ...item, publishStatus: PublishState.UNPUBLISHED, score: 0,
    })));
    await log('INFO', `INGEST: complete; new=${count}; refreshed=${plan.sourceUpdates.length}; withdrawn=${withdrawn}; sourceUnknown=${plan.unknown.length}`);
    return json(res, 200, {
      ok: true, discovered: candidates.length, inserted: count, upserted: count,
      checkedExisting: existing.filter(item => /^v1\|\d+\|\d+$/.test(item.ebayItemId) && item.status === 'ACTIVE').length,
      refreshed: plan.sourceUpdates.length, withdrawn, sourceUnknown: plan.unknown.length,
    });
  } catch {
    return json(res, 503, { error: 'INVENTORY_REFRESH_UNAVAILABLE' });
  }
}

