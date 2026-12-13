import { matchesPhotographSettings, type QuarterTurns } from '../../../lib/virtual-studio.js';
import { photoHashPattern, studioItemPattern, watchPhotoUrls } from '../../../lib/watch-photos.js';
import { signStudioProof } from '../auth.js';
import { prepareWatch } from './ai.js';
import { inventoryStudioSource } from './gallery.js';
import { digest, loadSource, pngUrl } from './images.js';
import { portraitStorage } from './portraits.js';
import { creamShopPreview } from './preview-collection.js';
import { assertOperatorProofAvailable } from './espresso-rejection.js';

type Pending = {
  itemId: string; url: string; sourceSha256: string; outputSha256: string; maskSha256: string;
  width: number; height: number; sourceScale: number; quarterTurns: QuarterTurns; protectedPixelCount: number;
  qualityNote?: string; model?: string; qualityHold?: boolean; previousSha256?: string;
};

// Read only the operator-staged record for this item. Request parameters can
// select an inventory ID, but cannot supply source URLs, images or manifests.
export async function pendingEspresso(itemId: unknown, checkedBucket?: Awaited<ReturnType<typeof portraitStorage>>) {
  if (!creamShopPreview() || typeof itemId !== 'string' || !studioItemPattern.test(itemId)) {
    throw Error('ESPRESSO_PROOF_UNAVAILABLE');
  }
  const bucket = checkedBucket ?? await portraitStorage();
  const prefix = `v1/espresso-pending/${itemId}`;
  const { data, error } = await bucket.download(prefix + '/latest.json');
  if (error || !data || data.size > 16_384) throw Error('ESPRESSO_PROOF_UNAVAILABLE');
  let record: Pending;
  try { record = JSON.parse(await data.text()); }
  catch { throw Error('ESPRESSO_PROOF_UNAVAILABLE'); }
  if (record?.itemId !== itemId || !watchPhotoUrls([record.url]).length ||
      ![record.sourceSha256, record.maskSha256, record.outputSha256].every(hash => typeof hash === 'string' && photoHashPattern.test(hash)) ||
      ![0, 1, 2, 3].includes(record.quarterTurns) ||
      (record.qualityHold !== undefined && typeof record.qualityHold !== 'boolean') ||
      !matchesPhotographSettings({ ...record, stylePreset: 'espresso-leather' }, 'espresso-leather', record.quarterTurns) ||
      !(record.sourceScale > 0 && Number.isFinite(record.sourceScale)) ||
      !Number.isSafeInteger(record.protectedPixelCount) || record.protectedPixelCount < 1 ||
      record.protectedPixelCount > record.width * record.height) throw Error('ESPRESSO_PROOF_UNAVAILABLE');
  return { bucket, prefix, record };
}

export async function openEspressoProof(itemId: unknown) {
  const { bucket, prefix, record } = await pendingEspresso(itemId);
  await assertOperatorProofAvailable(record.itemId, record.outputSha256, bucket);
  const linked = await inventoryStudioSource(itemId, record.url);
  const [source, maskFile] = await Promise.all([
    loadSource(linked.source), bucket.download(prefix + '/' + record.maskSha256 + '.png'),
  ]);
  if (source.sha256 !== record.sourceSha256) throw Error('SOURCE_CHANGED');
  if (maskFile.error || !maskFile.data || maskFile.data.size > 3_000_000) throw Error('ESPRESSO_PROOF_UNAVAILABLE');
  const mask = Buffer.from(await maskFile.data.arrayBuffer());
  if (digest(mask) !== record.maskSha256) throw Error('ESPRESSO_PROOF_UNAVAILABLE');
  const prepared = await prepareWatch(source, pngUrl(mask));
  const { width, height, quarterTurns, sourceScale, protectedPixelCount, sourceSha256, outputSha256 } = record;
  const fixed = record.model === 'mvw-leather-v1' || record.model === 'mvw-leather-v2';
  const review = {
    ...(record.qualityHold ? { qualityHold: true as const } : {}),
    ...(fixed ? { model: record.model } : {}),
  };
  const proof = await signStudioProof({itemId: record.itemId, url: record.url, sourceSha256, outputSha256,
    stylePreset: 'espresso-leather', operatorStaged: true, width, height, ...review });
  return { itemId, url: record.url, prepared, proof, manifest: {
    renderMode: 'source-matched-scene', stylePreset: 'espresso-leather', width, height, quarterTurns, sourceScale,
    sourceSha256, outputSha256, maskSha256: prepared.analysis.maskSha256, protectedPixelCount, protectedRgbVerified: true,
    productGenerated: false, reviewRequired: true,
    ...review, backgroundGenerated: !fixed,
  } };
}

export async function rejectEspressoProof(itemId: unknown, outputSha256: unknown) {
  const { bucket, prefix, record } = await pendingEspresso(itemId);
  if (record.outputSha256 !== outputSha256) throw Error('ESPRESSO_PROOF_UNAVAILABLE');
  const { error } = await bucket.upload(`${prefix}/rejected/${record.outputSha256}.json`,
    Buffer.from(JSON.stringify({ rejectedAt: new Date().toISOString() })), { contentType: 'application/json', upsert: true });
  if (error) throw Error('STUDIO_STORAGE_UNAVAILABLE');
}
