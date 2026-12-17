import test from 'node:test';
import assert from 'node:assert/strict';
import { Category, PublishState } from '../types.js';
import { getItemById, upsertItems, getSettings, getLogs, type AppStateItem } from '../api/_lib/db.js';
import { signAdminToken } from '../api/_lib/auth.js';
import { authoritativeLines } from '../api/_lib/checkout.js';
import { reviewedItem } from '../api/_lib/photo-selection.js';
import { saleItem, selectShopCovers } from '../api/_lib/studio/preview-collection.js';
import collection from '../api/items.js';
import product from '../api/item/[id].js';
import curate from '../api/jobs/curate.js';
import ingest from '../api/jobs/ingest.js';
import { EbayClient } from '../server/ebay.js';
import { pricingForItem } from '../api/_lib/pricing.js';

process.env.NODE_ENV = 'test';
process.env.ALLOW_IN_MEMORY_DB = 'true';
process.env.ADMIN_JWT_SECRET = 'local-secret-for-testing-photo-selection';
for (const key of ['VERCEL', 'VERCEL_ENV', 'SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY']) delete process.env[key];

const source = 'https://i.ebayimg.com/images/g/photo/s-l1600.jpg';
const detail = 'https://i.ebayimg.com/images/g/detail/s-l1600.jpg';
const date = '2026-11-01T00:00:00Z';
test('admin discovery checks do not refresh, withdraw, log an import or expose source data',async t=>{
  const {item,call}=await fixture(86);
  const before=await getItemById(item.id);
  const count=(await getLogs()).length;
  const old=process.env.ALLOW_MOCK_EBAY;
  process.env.ALLOW_MOCK_EBAY='true';
  t.after(()=>{if(old===undefined)delete process.env.ALLOW_MOCK_EBAY;else process.env.ALLOW_MOCK_EBAY=old});
  const query=t.mock.method(EbayClient.prototype,'searchItems',async()=>[item]);
  const detailLookup=t.mock.method(EbayClient.prototype,'getSourceItem',async()=>null);
  const body={action:'checkDiscovery'};
  assert.equal((await call(ingest,'POST',body)).status,401);
  assert.equal(query.mock.callCount(),0);
  const result=await call(ingest,'POST',body,true);
  assert.equal(result.readOnly,true);
  assert.equal(result.searches,7);
  assert.equal(result.discovered,0);
  assert.equal(result.summaries,7);
  assert.equal(detailLookup.mock.callCount(),0);
  assert.equal((await getLogs()).length,count);
  assert.deepEqual(await getItemById(item.id),before);
});
async function fixture(n: number) {
  const item: AppStateItem = {
    id: 'test-photo-' + n, ebayItemId: 'v1|' + (100 + n) + '|0', url: 'https://www.ebay.co.uk/itm/' + (100 + n),
    titleRaw: 'Test watch', titleBoutique: 'Reviewed title', description: 'Reviewed description',
    priceGbp: 2000, shippingGbp: 0, sellerName: 'test', sellerFeedbackScore: 500, sellerFeedbackPercent: 100,
    category: Category.WATCH, locationCountry: 'GB', imageUrls: [source, detail], status: 'ACTIVE',
    lastSeenAt: date, firstSeenAt: date, publishStatus: PublishState.PUBLISHED, score: 90,
  };
  await upsertItems([item]);
  const token = await signAdminToken({ role: 'admin' });
  async function call(handler: typeof product, method = 'GET', body?: unknown, admin = false) {
    let output = '';
    const res = { statusCode: 0, setHeader() {}, end(value: string) { output = value; } };
    await handler({ method, headers: admin ? { authorization: 'Bearer ' + token } : {}, query: { id: item.id, itemId: item.id }, body }, res);
    return { status: res.statusCode, ...JSON.parse(output) };
  }
  const choose = async (photoSelection: unknown) => call(product, 'PATCH', { photoSelection }, true);
  const version = (await call(product, 'GET', undefined, true)).item.photoSelection.version;
  const suitable = { decision: 'suitable', sourceUrl: source, note: 'private editorial comment', version };
  return { item, call, choose, suitable };
}

test('new sources stay private before review, including direct links, curation, publish and checkout', async () => {
  const { item, call } = await fixture(1);
  assert.equal((await call(product)).status, 404);
  assert.equal((await call(collection)).items.some((row: any) => row.id === item.id), false);
  assert.equal((await call(curate, 'POST', { id: item.id }, true)).error, 'PHOTO_SELECTION_REQUIRED');
  assert.equal((await getLogs()).length, 0);
  assert.equal((await call(product, 'PATCH', { publishStatus: 'PUBLISHED' }, true)).error, 'PHOTO_SELECTION_REQUIRED');
  await assert.rejects(authoritativeLines([{ id: item.id, qty: 1, expectedAmountPence: 200000 }], {
    getSettings, getItem: saleItem, getSourceOffer: async () => { throw Error('No eBay call expected'); },
  }), { code: 'ITEM_UNAVAILABLE' });
});

test('only an admin may select a current image, independently from publication', async () => {
  const { call, choose, suitable } = await fixture(2);
  assert.equal((await call(product, 'PATCH', { photoSelection: suitable })).status, 401);
  assert.equal((await call(product, 'PATCH', { photoSelection: suitable, publishStatus: 'PUBLISHED' }, true)).status, 400);
  for (const invalid of [{ sourceUrl: null }, { sourceUrl: 'https://example.org/unrelated.jpg' }, { decision: 'accepted' },
    { note: 'x'.repeat(241) }, { decision: 'hold', note: '  ' }]) {
    assert.equal((await choose({ ...suitable, ...invalid })).error, 'PHOTO_SELECTION_INVALID');
  }
  const saved = await choose(suitable);
  assert.equal(saved.status, 200);
  assert.equal(saved.item.photoSelection.note, suitable.note);
  assert.equal((await choose(suitable)).error, 'PHOTO_SELECTION_CHANGED');
  assert.equal((await call(product, 'PATCH', { publishStatus: 'PUBLISHED', oakCoverUrl: detail }, true)).error, 'PHOTO_SELECTION_REQUIRED');
  assert.equal((await call(product, 'PATCH', { publishStatus: 'PUBLISHED', oakCoverUrl: source }, true)).error, 'OAK_STUDIO_REVIEW_REQUIRED');
  const visible = await call(product);
  assert.equal(visible.status, 200);
  assert.equal('photoSelection' in visible.item, false);
  assert.ok(!JSON.stringify(await call(collection)).includes(suitable.note));
});

test('a hold immediately removes the listing but keeps all its work, and can be reversed', async () => {
  const { item, call, choose, suitable } = await fixture(3);
  const saved = await choose(suitable);
  assert.ok(await saleItem(item.id));
  const held = await choose({ decision: 'hold', sourceUrl: null, version: saved.item.photoSelection.version, note: 'Glare' });
  assert.equal(held.item.photoSelection.decision, 'hold');
  assert.equal(await saleItem(item.id), null);
  assert.deepEqual(await getItemById(item.id), item);
  assert.equal((await call(product)).status, 404);
  assert.equal((await call(collection)).items.some((row: any) => row.id === item.id), false);
  assert.equal((await choose({ ...suitable, version: held.item.photoSelection.version })).status, 200);
  assert.ok(await saleItem(item.id));
});

test('changing a selected source cannot expose a different cover and a changed seller album requires a fresh review', async () => {
  const { item, choose, suitable, call } = await fixture(4);
  const saved = await choose({ ...suitable, sourceUrl: detail });
  const covers = new Map([[item.id, { itemId: item.id, sourceUrl: source, outputSha256: 'a'.repeat(64) }]]);
  assert.deepEqual(selectShopCovers([saved.item], covers), []);
  assert.equal((await call(product)).status, 404);
  assert.equal(await saleItem(item.id), null);
  await upsertItems([{ ...item, priceGbp: 2010, lastSeenAt: '2026-11-02T00:00:00Z' }]);
  assert.equal((await reviewedItem(item.id))?.photoSelection?.decision, 'suitable');
  await upsertItems([{ ...item, imageUrls: [detail, source], lastSeenAt: '2026-11-03T00:00:00Z' }]);
  const latest = await reviewedItem(item.id);
  assert.equal(latest?.photoSelection?.decision, 'unreviewed');
  assert.equal(latest?.photoSelection?.sourceUrl, null);
  assert.equal((await choose(saved.item.photoSelection)).error, 'PHOTO_SELECTION_CHANGED');
});

test('single listing check is private, read-only and separates changed, unavailable and unknown sources', async t => {
  const { item, call } = await fixture(5);
  const prior = process.env.ALLOW_MOCK_EBAY;
  process.env.ALLOW_MOCK_EBAY = 'true';
  t.after(() => { if (prior === undefined) delete process.env.ALLOW_MOCK_EBAY; else process.env.ALLOW_MOCK_EBAY = prior; });
  let seen: AppStateItem | null = item;
  const lookup = t.mock.method(EbayClient.prototype, 'getSourceItem', async () => seen);
  const check = () => call(ingest, 'GET', undefined, true);
  assert.equal((await call(ingest)).status, 401);
  assert.equal(lookup.mock.callCount(), 0);
  assert.equal((await check()).status, 'current');
  seen = { ...item, imageUrls: [detail], shippingGbp: 15 };
  const changed = await check();
  assert.equal(changed.status, 'changed');
  assert.ok(changed.photosChanged && changed.priceChanged);
  seen = null;
  assert.equal((await check()).status, 'unavailable');
  lookup.mock.mockImplementation(() => { throw Error('Unknown provider detail'); });
  assert.equal((await check()).status, 'unknown');
  assert.deepEqual(await getItemById(item.id), item);
});

test('checkout rejects seller album changes since the last import even with a current price', async () => {
  const { item, choose, suitable } = await fixture(6);
  await choose(suitable);
  const expectedAmountPence = pricingForItem(item, await getSettings()).retailPricePence;
  const lines = [{ id: item.id, qty: 1 as const, expectedAmountPence }];
  const quote = (source: AppStateItem) => authoritativeLines(lines, { getSettings, getItem: saleItem, getSourceOffer: async () => source });
  await assert.rejects(quote({ ...item, imageUrls: [detail] }), { code: 'ITEM_CHANGED' });
  assert.equal((await quote(item)).length, 1);
});
