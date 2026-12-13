import test from 'node:test';
import assert from 'node:assert/strict';
import type { AppStateItem } from '../api/_lib/db.js';
import { creamShopPreview, readCoverRelease, selectShopCovers } from '../api/_lib/studio/preview-collection.js';
import { storefrontPhotos } from '../lib/watch-photos.js';
import { Category, PublishState } from '../types.js';

const itemId = '11111111-2222-4444-8888-111111111111';
const sourceUrl = 'https://i.ebayimg.com/images/g/test/s-l500.jpg';
const proof = { itemId, sourceUrl, outputSha256: 'a'.repeat(64) };
const release = (records: unknown[]) => readCoverRelease({ version: 1, records });
const item = (overrides: Partial<AppStateItem> = {}) => ({
  id: itemId, category: Category.WATCH, publishStatus: PublishState.DRAFT,
  status: 'ACTIVE', imageUrls: [sourceUrl],
  photoSelection: { decision: 'suitable', sourceUrl, version: 'fixture', note: '' }, ...overrides,
} as AppStateItem);

test('only an explicitly enabled Vercel preview can show a cream cover release', () => {
  const saved = [process.env.VERCEL_ENV, process.env.MVW_CREAM_STOREFRONT];
  try {
    for (const [environment, flag, expected] of [
      ['preview', '1', true], ['production', '1', false], ['development', '1', false], ['preview', '', false],
    ] as const) {
      process.env.VERCEL_ENV = environment;
      process.env.MVW_CREAM_STOREFRONT = flag;
      assert.equal(creamShopPreview(), expected);
    }
  } finally {
    for (const [i, name] of ['VERCEL_ENV', 'MVW_CREAM_STOREFRONT'].entries()) {
      if (saved[i] === undefined) delete process.env[name];
      else process.env[name] = saved[i];
    }
  }
});

test('the release only links current, eligible watches to their selected source', () => {
  const selected = release([proof]);
  const draft = item();
  const [visible] = selectShopCovers([draft], selected);
  assert.equal(visible.item.publishStatus, PublishState.DRAFT);
  assert.equal(visible.path, `v1/${itemId}/${proof.outputSha256}.png`);
  for (const denied of [item({status:'SOLD'}), item({status:'RESERVED'}), item({category:Category.HANDBAG}),
    item({imageUrls:[]}), item({publishStatus:PublishState.UNPUBLISHED}), item({id:'different-item'})]) {
    assert.equal(selectShopCovers([denied], selected).length, 0);
  }
  assert.deepEqual(selectShopCovers([item({publishStatus:PublishState.PUBLISHED,imageUrls:[]})], selected), []);
  assert.deepEqual(selectShopCovers([item({photoSelection:undefined})], selected), []);
  const [original] = selectShopCovers([item({publishStatus:PublishState.PUBLISHED})], new Map());
  assert.equal(original.cover, undefined);
  assert.throws(() => release([proof, proof]));
  assert.throws(() => release([{...proof, outputSha256:'invalid'}]));
  assert.throws(() => release([{...proof, sourceUrl:'invalid'}]));
});

test('collection and product use one cream portrait with access to the same original', () => {
  const cover = { sourceUrl, imageUrl:'https://example.com/signed/approved.png' };
  assert.deepEqual(storefrontPhotos({...item(), creamCover:cover}), [{url:sourceUrl, tone:'original', creamUrl:cover.imageUrl}]);
  assert.deepEqual(storefrontPhotos({...item({imageUrls:['https://example.com/new.jpg']}), creamCover:cover}),
    [{url:'https://example.com/new.jpg',tone:'original'}]);
});
