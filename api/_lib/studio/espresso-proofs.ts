import type { CoverProof } from '../../../lib/matte-portraits.js';
import { watchPhotoUrls } from '../../../lib/watch-photos.js';
import { Category, PublishState } from '../../../types.js';
import { listItems, type AppStateItem } from '../db.js';
import { json } from '../respond.js';
import { assertOperatorProofAvailable } from './espresso-rejection.js';
import { checkPhotoStorage } from './gallery.js';
import { pendingEspresso } from './pending-espresso.js';
import { portraitStorage } from './portraits.js';
import { creamShopPreview, loadCoverRelease } from './preview-collection.js';

type Bucket = Awaited<ReturnType<typeof portraitStorage>>;
type Selection = { proof: CoverProof; creamPath?: string; masterPath?: string };

async function selectProof(item: AppStateItem, cover: { sourceUrl: string; outputSha256: string },
  bucket: Bucket): Promise<Selection> {
  const sources = watchPhotoUrls(item.imageUrls);
  const proof: CoverProof = {
    itemId: item.id, title: item.titleBoutique || item.titleRaw, sourceUrl: null,
    creamUrl: null, proofUrl: null, qualityNote: null, status: 'source-changed',
  };
  if (!sources.includes(cover.sourceUrl)) return { proof };
  proof.sourceUrl = cover.sourceUrl;
  const creamPath = `v1/${item.id}/${cover.outputSha256}.png`;
  const pending = await pendingEspresso(item.id, bucket).catch(error => {
    if (error.message === 'ESPRESSO_PROOF_UNAVAILABLE') return null;
    throw error;
  });
  if (!pending) {
    proof.status = 'held';
    proof.qualityNote = 'A complete espresso proof has not been staged for this watch.';
    return { proof, creamPath };
  }
  const { record } = pending;
  if (!sources.includes(record.url)) return { proof, creamPath };
  proof.sourceUrl = record.url;
  try {
    await assertOperatorProofAvailable(item.id, record.outputSha256, bucket);
  } catch (error) {
    if (error.message !== 'ESPRESSO_PROOF_UNAVAILABLE') throw error;
    proof.status = 'rejected';
    return { proof, creamPath };
  }
  proof.status = 'ready';
  proof.qualityNote = typeof record.qualityNote === 'string' ? record.qualityNote.trim().slice(0, 500) || null : null;
  return { proof, creamPath, masterPath: `${item.id}/${record.outputSha256}.png` };
}

// Credentials and object paths never come from the request. A signed URL is
// read-only. Opening and approving still require the separate Studio checks.
async function sign(bucket: Bucket, paths: string[]) {
  const urls = new Map<string, string>();
  if (!paths.length) return urls;
  const { data, error } = await bucket.createSignedUrls(paths, 900);
  if (error || !data) throw Error('STUDIO_STORAGE_UNAVAILABLE');
  for (const file of data) {
    if (!file.error && file.path && file.signedUrl) urls.set(file.path, file.signedUrl);
  }
  return urls;
}

export async function serveEspressoProofs(req: any, res: any) {
  if (req.query.espressoProofs !== '1' || !creamShopPreview()) return json(res, 404, { error: 'NOT_FOUND' });
  try {
    const [bucket, masters, items] = await Promise.all([
      portraitStorage(), checkPhotoStorage(), listItems({ publishedOnly: false }),
    ]);
    const covers = await loadCoverRelease(bucket);
    const eligible = items.filter(item => item.category === Category.WATCH && item.status === 'ACTIVE' &&
      [PublishState.DRAFT, PublishState.PUBLISHED].includes(item.publishStatus) && covers.has(item.id));
    const selections = await Promise.all(eligible.map(item => selectProof(item, covers.get(item.id)!, bucket)));
    const [cream, espresso] = await Promise.all([
      sign(bucket, selections.flatMap(row => row.creamPath ? [row.creamPath] : [])),
      sign(masters, selections.flatMap(row => row.masterPath ? [row.masterPath] : [])),
    ]);
    const proofs = selections.map(({ proof, creamPath, masterPath }) => {
      if (creamPath) proof.creamUrl = cream.get(creamPath) ?? null;
      if (masterPath) {
        proof.proofUrl = espresso.get(masterPath) ?? null;
        if (!proof.proofUrl) {
          proof.status = 'held';
          proof.qualityNote = 'The espresso photograph could not be loaded.';
        }
      }
      return proof;
    });
    return json(res, 200, { proofs });
  } catch {
    return json(res, 503, { error: 'STUDIO_STORAGE_UNAVAILABLE' });
  }
}
