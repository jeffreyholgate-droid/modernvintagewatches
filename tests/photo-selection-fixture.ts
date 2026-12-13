import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';

/** Respond only to a lookup for this listing's current photo selection. */
export function selectedPhotoResponse(
  request: URL,
  row: { id: string; ebay_item_id: string; image_urls: string[] },
  sourceUrl: string,
) {
  const id = 'photo-selection:' + row.id;
  assert.equal(request.searchParams.get('id'), 'in.(' + id + ')');
  assert.ok(row.image_urls.includes(sourceUrl));
  const gallery = createHash('sha256')
    .update(JSON.stringify([row.id, row.ebay_item_id, row.image_urls])).digest('hex');
  return Response.json([{ id, data: {
    decision: 'suitable', sourceUrl, note: '', gallery, revision: 'a8f5ced3-bd0c-46a7-a60e-f43b5501728f',
  } }]);
}
