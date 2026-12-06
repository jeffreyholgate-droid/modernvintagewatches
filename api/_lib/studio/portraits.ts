import { Category, PublishState } from '../../../types.js';
import type { MattePortrait } from '../../../lib/matte-portraits.js';
import { photoHashPattern, studioItemPattern, watchPhotoUrls } from '../../../lib/watch-photos.js';
import { getItemById, getSupabase, listItems, type AppStateItem } from '../db.js';
import { json } from '../respond.js';
import { digest } from './images.js';

const bucketName = 'mvw-matte-portraits';
type Selection = Pick<MattePortrait, 'itemId' | 'sourceUrl' | 'sourcePhotoIndex' | 'outputSha256' | 'qualityNote'>;

export async function portraitStorage() {
  const storage = getSupabase()?.storage;
  if (!storage) throw new Error('Portrait storage unavailable');
  const { data, error } = await storage.getBucket(bucketName);
  if (error || data?.public !== false) throw new Error('Private portrait bucket required');
  return storage.from(bucketName);
}

async function selections(bucket: Awaited<ReturnType<typeof portraitStorage>>) {
  const { data, error } = await bucket.download('v1/index.json');
  if (error || !data || data.size > 1_000_000) throw new Error('Portrait index unavailable');
  const manifest = JSON.parse(await data.text());
  if (manifest?.version !== 1 || !Array.isArray(manifest.records)) throw new Error('Invalid portrait index');
  const byId = new Map<string, Selection>();
  for (const record of manifest.records) {
    if (!record || typeof record.itemId !== 'string' || !studioItemPattern.test(record.itemId) ||
        byId.has(record.itemId) || typeof record.qualityNote !== 'string' ||
        (record.sourceUrl !== null && (typeof record.sourceUrl !== 'string' ||
          !Number.isSafeInteger(record.sourcePhotoIndex) || record.sourcePhotoIndex < 1)) ||
        (record.sourceUrl === null && (record.sourcePhotoIndex !== null || record.outputSha256 !== null)) ||
        (record.outputSha256 !== null && (typeof record.outputSha256 !== 'string' ||
          !photoHashPattern.test(record.outputSha256)))) throw new Error('Invalid portrait record');
    byId.set(record.itemId, record);
  }
  return byId;
}

function currentPortrait(item: AppStateItem, selection?: Selection): MattePortrait {
  const entry: MattePortrait = {
    itemId: item.id, title: item.titleBoutique || item.titleRaw,
    published: item.publishStatus === PublishState.PUBLISHED, sourceUrl: null,
    sourcePhotoIndex: null, outputSha256: null, qualityNote: selection?.qualityNote || '',
    status: 'needs-source',
  };
  if (!selection?.sourceUrl) return entry;
  const index = watchPhotoUrls(item.imageUrls).indexOf(selection.sourceUrl);
  if (index === -1) return { ...entry, status: 'source-changed', qualityNote: 'The selected photograph has left the seller gallery. A new selection is needed.' };
  return { ...entry, sourceUrl: selection.sourceUrl, sourcePhotoIndex: index + 1,
    outputSha256: selection.outputSha256, status: selection.outputSha256 ? 'ready' : 'selected' };
}

export async function servePortraitReview(req: any, res: any) {
  const { portrait: id, hash } = req.query;
  if (id !== undefined && (typeof id !== 'string' || !studioItemPattern.test(id) ||
      typeof hash !== 'string' || !photoHashPattern.test(hash))) return json(res, 404, { error: 'NOT_FOUND' });
  try {
    const bucket = await portraitStorage();
    const manifest = await selections(bucket);
    if (id === undefined) {
      const items = await listItems({ publishedOnly: false });
      const portraits = items.filter(item => item.status === 'ACTIVE' && item.category === Category.WATCH && manifest.has(item.id))
        .map(item => currentPortrait(item, manifest.get(item.id)));
      return json(res, 200, { portraits });
    }
    const item = await getItemById(id);
    if (!item || item.status !== 'ACTIVE' || item.category !== Category.WATCH ||
        currentPortrait(item, manifest.get(id)).outputSha256 !== hash) return json(res, 404, { error: 'NOT_FOUND' });
    const { data, error } = await bucket.download(`v1/${id}/${hash}.png`);
    if (error || !data || data.size > 4_300_000) throw new Error('Portrait unavailable');
    const bytes = Buffer.from(await data.arrayBuffer());
    if (digest(bytes) !== hash || !bytes.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'))) {
      throw new Error('Invalid portrait');
    }
    res.statusCode = 200;
    res.setHeader('Content-Type', 'image/png');
    return res.end(bytes);
  } catch {
    return json(res, 503, { error: 'PORTRAIT_REVIEW_UNAVAILABLE' });
  }
}
