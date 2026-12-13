import { Category, PublishState } from '../../../types.js';
import { oakSourceUrl, photoHashPattern, studioItemPattern, watchPhotoUrls } from '../../../lib/watch-photos.js';
import { signStudioProof, verifyStudioProof, signEspressoApproval, verifyEspressoApproval } from '../auth.js';
import { getItemById, getSupabase, saveOakPhoto } from '../db.js';
import { suitable, withPhotoSelections, matchesPublishedCover } from '../photo-selection.js';
import { json } from '../respond.js';
import { digest, loadSource } from './images.js';
import type { PhotographManifest } from './photograph.js';
import { creamShopPreview } from './preview-collection.js';
import { catalogueWebp, espressoPath, espressoStorage } from './espresso-storage.js';
import { assertOperatorProofAvailable } from './espresso-rejection.js';

const bucketName = 'mvw-oak-study';
const objectPath = (itemId: string, hash: string) => `${itemId}/${hash}.png`;

function photoStorage() {
  const client = getSupabase();
  if (!client) throw new Error('STUDIO_STORAGE_UNAVAILABLE');
  return client.storage;
}

export async function inventoryStudioSource(itemId: unknown, url: unknown) {
  if (typeof itemId !== 'string' || !studioItemPattern.test(itemId) || typeof url !== 'string') {
    throw new Error('INVALID_STUDIO_LISTING');
  }
  const item = await getItemById(itemId);
  if (!item || item.category !== Category.WATCH || item.status !== 'ACTIVE' || !watchPhotoUrls(item.imageUrls).includes(url)) {
    throw new Error('SOURCE_CHANGED');
  }
  return { item, url, source: { url: oakSourceUrl(url) } };
}

export async function checkPhotoStorage() {
  const storage = photoStorage();
  const { data, error } = await storage.getBucket(bucketName);
  if (error || data?.public !== false) throw new Error('STUDIO_STORAGE_UNAVAILABLE');
  return storage.from(bucketName);
}

export async function stageOakPhoto(itemId: string, url: string, png: Buffer, manifest: PhotographManifest) {
  const path = objectPath(itemId, manifest.outputSha256);
  const { error } = await photoStorage().from(bucketName).upload(path, png, {
    contentType: 'image/png', upsert: true, cacheControl: '0',
  });
  if (error) throw new Error('STUDIO_STORAGE_UNAVAILABLE');
  return signStudioProof({ itemId, url, sourceSha256: manifest.sourceSha256, outputSha256: manifest.outputSha256,
    ...(manifest.model === 'mvw-leather-v2' ? { model: manifest.model, width: manifest.width, height: manifest.height } : {}),
    ...(manifest.stylePreset === 'espresso-leather' ? { stylePreset: 'espresso-leather' as const } : {}) });
}

async function readProof(proof: unknown) {
  if (typeof proof !== 'string' || proof.length > 6_000) throw new Error('STUDIO_REVIEW_EXPIRED');
  const { itemId, url, sourceSha256, outputSha256, stylePreset, operatorStaged, qualityHold,
    model, width, height } = await verifyStudioProof(proof);
  if (typeof sourceSha256 !== 'string' || !photoHashPattern.test(sourceSha256) ||
      typeof outputSha256 !== 'string' || !photoHashPattern.test(outputSha256) ||
      (stylePreset !== undefined && stylePreset !== 'espresso-leather') ||
      (qualityHold !== undefined && (qualityHold !== true || operatorStaged !== true)) ||
      (operatorStaged !== undefined && (operatorStaged !== true || stylePreset !== 'espresso-leather'))) {
    throw new Error('STUDIO_REVIEW_EXPIRED');
  }
  const linked = await inventoryStudioSource(itemId, url);
  if (operatorStaged) await assertOperatorProofAvailable(linked.item.id, outputSha256);
  return { linked, sourceSha256, outputSha256, stylePreset, operatorStaged, qualityHold, model, width, height };
}

export async function approveStudioPhoto(proof: unknown): Promise<{ previewApproval?: string }> {
  const { linked, sourceSha256, outputSha256, stylePreset, operatorStaged, qualityHold, model, width, height } = await readProof(proof);
  if (qualityHold) throw Error('REVIEW_REQUIRED');
  if (stylePreset === 'espresso-leather') {
    if (!creamShopPreview()) throw Error('INVALID_STUDIO_LISTING');
    if ((await loadSource(linked.source)).sha256 !== sourceSha256) throw Error('SOURCE_CHANGED');
    const master = await readOakPhoto(linked.item.id, outputSha256);
    const web = await catalogueWebp(master, model === 'mvw-leather-v2' && width === height && typeof width === 'number');
    const webSha256 = digest(web);
    const bucket = await espressoStorage();
    const { error } = await bucket.upload(espressoPath(linked.item.id, webSha256), web, {
      upsert: true, contentType: 'image/webp', cacheControl: '31536000',
    });
    if (error) throw Error('STUDIO_STORAGE_UNAVAILABLE');
    if (![PublishState.DRAFT, PublishState.PUBLISHED].includes(linked.item.publishStatus) ||
        !linked.item.titleBoutique?.trim() || !linked.item.description?.trim()) return {};
    return { previewApproval: await signEspressoApproval({
      itemId: linked.item.id, url: linked.url, sourceSha256, outputSha256, webSha256, stylePreset,
      previousWebSha256: linked.item.espressoRelease?.webSha256 ?? null,
      ...(operatorStaged ? { operatorStaged: true } : {}),
    }) };
  }
  const previous = linked.item.oakPhotoReview?.find(photo => photo.url === linked.url)?.oak;
  if (previous?.outputSha256 === outputSha256 && previous.sourceSha256 === sourceSha256) return {};
  if ((await loadSource(linked.source)).sha256 !== sourceSha256) throw new Error('SOURCE_CHANGED');
  if (!await saveOakPhoto(linked.item, {
    url: linked.url, tone: 'original', oak: { itemId: linked.item.id, outputSha256, sourceSha256 },
  })) throw new Error('LISTING_CHANGED');
  return {};
}

export async function releaseEspressoCover(approval: unknown) {
  if (!creamShopPreview()) throw Error('INVALID_STUDIO_LISTING');
  if (typeof approval !== 'string' || approval.length > 6000) throw Error('STUDIO_REVIEW_EXPIRED');
  const { itemId, url, sourceSha256, outputSha256, webSha256, previousWebSha256, stylePreset, operatorStaged, qualityHold } = await verifyEspressoApproval(approval);
  if (qualityHold) throw Error('REVIEW_REQUIRED');
  if (stylePreset !== 'espresso-leather' || typeof sourceSha256 !== 'string' || !photoHashPattern.test(sourceSha256) ||
      typeof outputSha256 !== 'string' || !photoHashPattern.test(outputSha256) ||
      typeof webSha256 !== 'string' || !photoHashPattern.test(webSha256) ||
      (operatorStaged !== undefined && operatorStaged !== true) ||
      (previousWebSha256 !== null && (typeof previousWebSha256 !== 'string' || !photoHashPattern.test(previousWebSha256))))
    throw Error('STUDIO_REVIEW_EXPIRED');
  const linked = await inventoryStudioSource(itemId, url);
  if (![PublishState.DRAFT, PublishState.PUBLISHED].includes(linked.item.publishStatus) ||
      !linked.item.titleBoutique?.trim() || !linked.item.description?.trim()) throw Error('INVALID_STUDIO_LISTING');
  if (!suitable((await withPhotoSelections([linked.item]))[0], linked.url)) throw Error('REVIEW_REQUIRED');
  if ((await loadSource(linked.source)).sha256 !== sourceSha256) throw Error('SOURCE_CHANGED');
  const current = linked.item.espressoRelease;
  if (current?.webSha256 === webSha256 && current.sourceSha256 === sourceSha256 &&
      current.masterSha256 === outputSha256 && current.sourceUrl === url) {
    if (operatorStaged) await assertOperatorProofAvailable(linked.item.id, outputSha256);
    return;
  }
  if ((current?.webSha256 ?? null) !== previousWebSha256) throw Error('LISTING_CHANGED');
  const bucket = await espressoStorage();
  const stored = await bucket.download(espressoPath(linked.item.id, webSha256));
  if (stored.error || !stored.data || stored.data.size > 4_300_000 ||
      digest(Buffer.from(await stored.data.arrayBuffer())) !== webSha256) throw Error('STUDIO_STORAGE_UNAVAILABLE');
  if (operatorStaged) await assertOperatorProofAvailable(linked.item.id, outputSha256);
  const db = getSupabase();
  if (!db) throw Error('STUDIO_STORAGE_UNAVAILABLE');
  const record = { sourceUrl: linked.url, sourceSha256, masterSha256: outputSha256, webSha256 };
  const update = db.from('items').update({ espresso_preview_cover: record })
    .eq('id', linked.item.id).eq('category', Category.WATCH).eq('status','ACTIVE')
    .in('publish_state', [PublishState.DRAFT, PublishState.PUBLISHED]).eq('image_urls', JSON.stringify(linked.item.imageUrls))
    .eq('title_boutique', linked.item.titleBoutique).eq('description', linked.item.description);
  const guarded = current ? update.eq('espresso_preview_cover', JSON.stringify(current)) : update.is('espresso_preview_cover', null);
  const { data, error } = await guarded.select('id');
  if (error) throw Error('STUDIO_STORAGE_UNAVAILABLE');
  if (data?.length !== 1) throw Error('LISTING_CHANGED');
}

async function readOakPhoto(itemId: string, hash: string) {
  const { data, error } = await photoStorage().from(bucketName).download(objectPath(itemId, hash));
  if (error || !data || data.size > 4_300_000) throw new Error('STUDIO_STORAGE_UNAVAILABLE');
  const png = Buffer.from(await data.arrayBuffer());
  if (digest(png) !== hash) throw new Error('STUDIO_STORAGE_UNAVAILABLE');
  return png;
}

export async function resumeOakPhoto(proof: unknown) {
  const { linked, sourceSha256, outputSha256, stylePreset, operatorStaged, qualityHold, model, width, height } = await readProof(proof);
  if ((await loadSource(linked.source)).sha256 !== sourceSha256) throw new Error('SOURCE_CHANGED');
  const png = await readOakPhoto(linked.item.id, outputSha256);
  return { png, manifest: { itemId: linked.item.id, url: linked.url, sourceSha256, outputSha256,
    ...(qualityHold ? { qualityHold: true } : {}),
    ...(model === 'mvw-leather-v2' || model === 'mvw-leather-v1' ? { model, width, height } : {}),
    ...(stylePreset ? { stylePreset } : {}), ...(operatorStaged ? { operatorStaged: true } : {}) } };
}

export async function serveOakPhoto(itemId: unknown, hash: unknown, admin: boolean, res: any) {
  if (typeof itemId !== 'string' || !studioItemPattern.test(itemId) ||
      typeof hash !== 'string' || !photoHashPattern.test(hash)) return json(res, 404, { error: 'NOT_FOUND' });
  try {
    const item = await getItemById(itemId);
    const published = item?.category === Category.WATCH && item.status === 'ACTIVE' &&
      item.publishStatus === PublishState.PUBLISHED && item.photoReview?.some(photo =>
        photo.oak?.itemId === itemId && photo.oak.outputSha256 === hash);
    const internal = admin && item?.oakPhotoReview?.some(photo =>
      photo.oak?.itemId === itemId && photo.oak.outputSha256 === hash);
    if (!published && !internal) return json(res, 404, { error: 'NOT_FOUND' });
    if (!admin && (!item || !matchesPublishedCover((await withPhotoSelections([item]))[0]))) {
      return json(res, 404, { error: 'NOT_FOUND' });
    }
    const png = await readOakPhoto(itemId, hash);
    res.statusCode = 200;
    res.setHeader('Content-Type', 'image/png');
    return res.end(png);
  } catch {
    return json(res, 503, { error: 'STUDIO_STORAGE_UNAVAILABLE' });
  }
}
