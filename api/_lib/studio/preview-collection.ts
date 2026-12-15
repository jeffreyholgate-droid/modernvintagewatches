import { Category, PublishState } from '../../../types.js';
import { photoHashPattern, studioItemPattern, watchPhotoUrls } from '../../../lib/watch-photos.js';
import { publicWatchGallery, type AppStateItem } from '../db.js';
import { matchesPublishedCover, reviewedItem, suitable } from '../photo-selection.js';
import { portraitStorage } from './portraits.js';
import { espressoPath, espressoStorage } from './espresso-storage.js';

type Cover = { itemId: string; sourceUrl: string; outputSha256: string };

import { approvedPortrait, sandboxApproval } from './sandbox-portrait.js';
import {creamShopPreview} from '../preview-scope.js';
export {creamShopPreview};

export function readCoverRelease(value: unknown): Map<string, Cover> {
  const release = value as { version?: number; records?: Cover[] } | null;
  if (release?.version !== 1 || !Array.isArray(release.records)) throw Error('Invalid preview cover release');
  const covers = new Map<string, Cover>();
  for (const row of release.records) {
    if (!row || typeof row.itemId !== 'string' || !studioItemPattern.test(row.itemId) || covers.has(row.itemId) ||
        typeof row.outputSha256 !== 'string' || !photoHashPattern.test(row.outputSha256) ||
        !watchPhotoUrls([row.sourceUrl]).length) throw Error('Invalid preview cover record');
    covers.set(row.itemId, row);
  }
  return covers;
}

export async function loadCoverRelease(bucket: Awaited<ReturnType<typeof portraitStorage>>) {
  const release = await bucket.download('v1/storefront.json');
  if (release.error || !release.data || release.data.size > 1_000_000) throw Error('Preview release unavailable');
  return readCoverRelease(JSON.parse(await release.data.text()));
}

export function selectShopCovers(items: AppStateItem[], covers: Map<string, Cover>) {
  return items.filter(item => item.category === Category.WATCH && item.status === 'ACTIVE' && suitable(item))
    .flatMap<{ item: AppStateItem; cover?: Cover; path: string; espresso?: true }>(item => {
      const cover = covers.get(item.id);
      const eligible = item.publishStatus === PublishState.PUBLISHED || item.publishStatus === PublishState.DRAFT;
      const approved = item.espressoRelease;
      if (eligible && approved && item.imageUrls.includes(approved.sourceUrl) &&
          suitable(item, approved.sourceUrl)) {
        return [{item, espresso: true, path: espressoPath(item.id, approved.webSha256),
          cover: {itemId: item.id, sourceUrl: approved.sourceUrl, outputSha256: approved.webSha256}}];
      }
      if (eligible && cover && item.imageUrls.includes(cover.sourceUrl) &&
          suitable(item, cover.sourceUrl)) {
        return [{ item, cover, path: `v1/${item.id}/${cover.outputSha256}.png` }];
      }
      return item.publishStatus === PublishState.PUBLISHED && matchesPublishedCover(item)
        ? [{ item, cover: undefined, path: '' }] : [];
    });
}

// Re-read the same selection and cover as the catalogue for each new sale.
// Do not touch existing orders, reservations or payment reconciliation.
export async function saleItem(id: string): Promise<(AppStateItem & { sandboxCoverHash?: string }) | null> {
  const item = await reviewedItem(id);
  if (!item || item.status !== 'ACTIVE' ||
      item.category !== Category.WATCH || !suitable(item)) return null;
  if (!creamShopPreview()) return item.publishStatus === PublishState.PUBLISHED && matchesPublishedCover(item) ? item : null;
  const covers = await loadCoverRelease(await portraitStorage());
  const [selected] = selectShopCovers([item], covers);
  if (!selected) return null;
  if (item.publishStatus === PublishState.PUBLISHED) return item;
  if (item.publishStatus !== PublishState.DRAFT || !selected.cover ||
      !approvedPortrait(selected.cover, await sandboxApproval())) return null;
  return { ...item, sandboxCoverHash: selected.cover.outputSha256 };
}

// Only this separate release can put a proof on the preview shop. Studio review
// records and production publication state remain independent.
export async function previewShopItems(items: AppStateItem[]): Promise<AppStateItem[]> {
  if (!creamShopPreview()) throw Error('Preview storefront unavailable');
  const bucket = await portraitStorage();
  const [covers, approval] = await Promise.all([loadCoverRelease(bucket), sandboxApproval()]);
  const selected = selectShopCovers(items, covers);
  const creamPaths = selected.filter(row => row.path && !row.espresso).map(row => row.path);
  const espressoPaths = selected.filter(row => row.espresso).map(row => row.path);
  const urls = new Map<string, string>();
  async function sign(paths: string[], storage: typeof bucket) {
    const signed = await storage.createSignedUrls(paths, 14400);
    if (signed.error || !signed.data) throw Error('Preview covers unavailable');
    for (const entry of signed.data) {
      if (entry.error || !entry.path || !entry.signedUrl) throw Error('Preview cover unavailable');
      urls.set(entry.path, entry.signedUrl);
    }
  }
  await Promise.all([
    creamPaths.length && sign(creamPaths, bucket),
    espressoPaths.length && espressoStorage().then(storage => sign(espressoPaths, storage)),
  ]);
  return selected.map(({ item, cover, path, espresso }) => {
    const visible = publicWatchGallery(item);
    if (!cover) return visible;
    const imageUrl = urls.get(path);
    if (!imageUrl) throw Error('Preview cover unavailable');
    // Approval covers just this portrait and its source. The seller album may
    // include documents, identifiers or other photographs awaiting review.
    const portrait = { sourceUrl: cover.sourceUrl, imageUrl };
    return { ...visible, photoReview: null, imageUrls: [cover.sourceUrl],
      ...(item.publishStatus === PublishState.DRAFT && approvedPortrait(cover, approval) ? { previewCheckout: true } : {}),
      ...(espresso ? { espressoCover: portrait } : { creamCover: portrait }) };
  });
}
