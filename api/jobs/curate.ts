import { json, methodNotAllowed, readJson } from '../_lib/respond.js';
import { requireAdmin } from '../_lib/auth.js';
import { updateItem, log } from '../_lib/db.js';
import { reviewedItem, suitable } from '../_lib/photo-selection.js';
import { buildCurationDraft } from '../_lib/curation.js';
import { OpenAIService } from '../../server/openai.js';

export default async function handler(req: any, res: any) {
  if (req.method !== 'POST') return methodNotAllowed(res, ['POST']);
  const ok = await requireAdmin(req, res);
  if (!ok) return;

  const body = await readJson(req);
  const id = (body?.id ?? '').toString();
  if (!id) return json(res, 400, { error: 'BAD_REQUEST' });

  let item;
  try { item = await reviewedItem(id); }
  catch { return json(res, 503, { error: 'INVENTORY_UNAVAILABLE' }); }
  if (!item) return json(res, 404, { error: 'NOT_FOUND' });
  if (item.status !== 'ACTIVE' || !suitable(item)) return json(res, 409, { error: 'PHOTO_SELECTION_REQUIRED' });

  await log('INFO', `CURATE: start id=${id}`);

  const ai = new OpenAIService();
  try {
    const normalized = await ai.normalizeListing(item.category, item.titleRaw, 'N/A');
    const copy = await ai.generateCopy(item.category, normalized);

    await updateItem(id, buildCurationDraft(normalized, copy));

    await log('INFO', `CURATE: draft ready for review id=${id}`);
    const updated = await reviewedItem(id);
    return json(res, 200, { ok: true, item: updated });
  } catch {
    // Provider error messages may include request details; do not persist or return them.
    await log('ERROR', `CURATE: failed id=${id}`);
    return json(res, 500, { error: 'CURATE_FAILED' });
  }
}

