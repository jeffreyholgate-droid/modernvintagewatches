import { json, methodNotAllowed } from './_lib/respond.js';
import { listItems, getSettings, publicWatchGallery } from './_lib/db.js';
import { verifyAdminToken } from './_lib/auth.js';
import { pricedItem } from './_lib/pricing.js';
import { matchesPublishedCover, withPhotoSelections } from './_lib/photo-selection.js';
import { creamShopPreview, previewShopItems } from './_lib/studio/preview-collection.js';
import { stockPhotos } from './_lib/stock-photos.js';
import { newWatchCollection } from './_lib/retail.js';

export default async function handler(req: any, res: any) {
  if (req.method !== 'GET') return methodNotAllowed(res, ['GET']);
  res.setHeader('Cache-Control', 'no-store');

  const header = req.headers?.authorization || req.headers?.Authorization;
  const token = typeof header === 'string' && header.startsWith('Bearer ') ? header.slice(7) : '';

  let isAdmin = false;
  if (token) {
    try {
      await verifyAdminToken(token);
      isAdmin = true;
    } catch {
      return json(res, 401, { error: 'UNAUTHORIZED' });
    }
  }

  const preview = !isAdmin && creamShopPreview();
  if(req.query?.collection==='new'){
    try {
      return json(res,200,{watches:await stockPhotos(await newWatchCollection())});
    } catch {
      return json(res,503,{error:'INVENTORY_UNAVAILABLE'});
    }
  }
  const publishedOnly = !isAdmin && !preview;
  try {
    const [items, settings] = await Promise.all([listItems({ publishedOnly }).then(withPhotoSelections), getSettings()]);
    const visible = isAdmin ? items : preview ? await previewShopItems(items)
      : items.filter(matchesPublishedCover).map(publicWatchGallery);
    return json(res, 200, { items: visible.map(item => pricedItem(item, settings, isAdmin)) });
  } catch {
    return json(res, 503, { error: 'INVENTORY_UNAVAILABLE' });
  }
}

