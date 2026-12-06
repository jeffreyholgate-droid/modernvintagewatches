import { Category, PublishState } from '../../../types.js';
import { photoHashPattern, studioItemPattern, watchPhotoUrls } from '../../../lib/watch-photos.js';
import { publicWatchGallery, type AppStateItem } from '../db.js';
import { portraitStorage } from './portraits.js';

type Cover = { itemId: string; sourceUrl: string; outputSha256: string };

export function creamShopPreview() {
  return process.env.VERCEL_ENV === 'preview' && process.env.MVW_CREAM_STOREFRONT === '1';
}

export function readCoverRelease(value: unknown): Map<string, Cover> {
  const release = value as { version?: number; records?: Cover[] } | null;
  if (release?.version !== 1 || !Array.isArray(release.records)) throw Error('Invalid preview cover release');
  const covers = new Map<string, Cover>();
  for (const row of release.records) {
    if (!row || !studioItemPattern.test(row.itemId) || covers.has(row.itemId) ||
        typeof row.outputSha256 !== 'string' || !photoHashPattern.test(row.outputSha256) ||
        !watchPhotoUrls([row.sourceUrl]).length) throw Error('Invalid preview cover record');
    covers.set(row.itemId, row);
  }
  return covers;
}

export function selectShopCovers(items: AppStateItem[], covers: Map<string, Cover>) {
  return items.filter(item => item.category === Category.WATCH && item.status === 'ACTIVE')
    .flatMap(item => {
      const cover = covers.get(item.id);
      const eligible = item.publishStatus === PublishState.PUBLISHED || item.publishStatus === PublishState.DRAFT;
      if (eligible && cover && item.imageUrls.includes(cover.sourceUrl)) {
        return [{ item, cover, path: `v1/${item.id}/${cover.outputSha256}.png` }];
      }
      return item.publishStatus === PublishState.PUBLISHED ? [{ item, cover: undefined, path: '' }] : [];
    });
}

// Only this separate release can put a proof on the preview shop. Studio review
// records and production publication state remain independent.
export async function previewShopItems(items: AppStateItem[]): Promise<AppStateItem[]> {
  if (!creamShopPreview()) throw Error('Preview storefront unavailable');
  const bucket = await portraitStorage();
  const release = await bucket.download('v1/storefront.json');
  if (release.error || !release.data || release.data.size > 1_000_000) throw Error('Preview release unavailable');
  const selected = selectShopCovers(items, readCoverRelease(JSON.parse(await release.data.text())));
  const paths = selected.flatMap(row => row.path ? [row.path] : []);
  const urls = new Map<string, string>();
  if (paths.length) {
    const signed = await bucket.createSignedUrls(paths, 14400);
    if (signed.error || !signed.data) throw Error('Preview covers unavailable');
    for (const entry of signed.data) {
      if (entry.error || !entry.path || !entry.signedUrl) throw Error('Preview cover unavailable');
      urls.set(entry.path, entry.signedUrl);
    }
  }
  return selected.map(({ item, cover, path }) => {
    const visible = publicWatchGallery(item);
    if (!cover) return visible;
    const imageUrl = urls.get(path);
    if (!imageUrl) throw Error('Preview cover unavailable');
    return { ...visible, photoReview: null, imageUrls: [cover.sourceUrl],
      creamCover: { sourceUrl: cover.sourceUrl, imageUrl } };
  });
}
