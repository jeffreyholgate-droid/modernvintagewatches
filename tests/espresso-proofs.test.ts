import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import studio from '../api/studio.js';
import { signAdminToken } from '../api/_lib/auth.js';
import { openEspressoProof } from '../api/_lib/studio/pending-espresso.js';
import { resumeOakPhoto } from '../api/_lib/studio/gallery.js';
import { digest } from '../api/_lib/studio/images.js';
import type { CoverProof } from '../lib/matte-portraits.js';

const env = {
  VERCEL_ENV: 'preview', MVW_CREAM_STOREFRONT: '1', SUPABASE_URL: 'https://proofs.example',
  SUPABASE_SERVICE_ROLE_KEY: 'test-key', ADMIN_JWT_SECRET: 'test-admin',
  MVW_STUDIO_SERVICE_KEY: 'private-test-service-operator-key',
};

async function setup(t: TestContext) {
  const previous = Object.fromEntries(Object.keys(env).map(key => [key, process.env[key]]));
  Object.assign(process.env, env);
  t.after(() => {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
  });
  return signAdminToken({ role: 'admin' });
}

async function get(token: string, query: Record<string, string> = { espressoProofs: '1' }) {
  const headers: Record<string, string> = {};
  const res = { statusCode: 0, body: '',
    setHeader(name: string, value: string) { headers[name] = value; },
    end(body: string) { this.body = body; },
  };
  await studio({ method: 'GET', headers: { authorization: 'Bearer ' + token }, query }, res);
  assert.equal(headers['Cache-Control'], 'no-store');
  return { status: res.statusCode, body: JSON.parse(res.body) };
}

test('cover comparisons require an admin session on a designated preview', async t => {
  const token = await setup(t);
  const network = t.mock.method(globalThis, 'fetch', async () => { throw Error('Unexpected request'); });
  assert.equal((await get('')).status, 401);
  assert.equal((await get(env.MVW_STUDIO_SERVICE_KEY)).status, 401);
  assert.equal((await get(token, { espressoProofs: '0' })).status, 404);
  process.env.VERCEL_ENV = 'production';
  const config = (await get(token, {})).body;
  assert.equal(config.fixedLeather, true);
  assert.equal(config.espressoReleaseReady, false);
  assert.equal((await get(token)).status, 404);
  process.env.VERCEL_ENV = 'preview';
  process.env.MVW_CREAM_STOREFRONT = '0';
  assert.equal((await get(token)).status, 404);
  assert.equal(network.mock.callCount(), 0);
});

test('listing approval needs both a private bucket and a readable preview cover column', async t => {
  const token = await setup(t);
  let missingColumn = false, publicBucket = false;
  t.mock.method(globalThis, 'fetch', async (input: string, init: RequestInit) => {
    const url = new URL(input);
    if (url.pathname.endsWith('/bucket/mvw-espresso-covers'))
      return Response.json({ public: publicBucket });
    assert.equal(url.pathname, '/rest/v1/items');
    assert.equal(url.searchParams.get('select'), 'espresso_preview_cover');
    assert.equal(init.method, 'HEAD');
    return new Response(null, { status: missingColumn ? 400 : 200 });
  });
  assert.equal((await get(token, {})).body.espressoReleaseReady, true);
  missingColumn = true;
  assert.equal((await get(token, {})).body.espressoReleaseReady, false);
  missingColumn = false;
  publicBucket = true;
  assert.equal((await get(token, {})).body.espressoReleaseReady, false);
});

const id = (i: number) => 'bdae6777-7aff-4187-ab2b-cb4120f4b55' + i;
const source = (i: number) => 'https://i.ebayimg.com/images/g/watch' + i + '/s-l500.jpg';
const hash = (i: number) => i.toString(16).repeat(64);
const row = (i: number) => ({
  id: id(i), category: 'WATCH', status: 'ACTIVE', publish_state: i ? 'DRAFT' : 'PUBLISHED',
  title_boutique: 'Watch ' + i, image_urls: [source(i)],
  first_seen_at: '2026-12-05T12:00:00Z', last_seen_at: '2026-12-05T12:30:00Z',
});
const pending = (i: number) => {
  const width = [1600, 1280, 1024][i % 3];
  return { itemId: id(i), url: source(i), outputSha256: hash(i), sourceSha256: hash(10), maskSha256: hash(11),
    width, height: width * 5 / 4, sourceScale: .88, protectedPixelCount: 100000, quarterTurns: 0,
    model: 'mvw-leather-v1', qualityNote: ' Check crown edge. ' };
};

test('only current unrejected masters in the preview collection receive private signed URLs', async t => {
  const token = await setup(t);
  const rows = Array.from({ length: 10 }, (_, i) => row(i));
  rows[6].status = 'SOLD';
  rows[7].category = 'HANDBAG';
  rows[8].publish_state = 'UNPUBLISHED';
  const covers = rows.slice(0, 9).map((item, i) => ({ itemId: item.id, sourceUrl: source(i), outputSha256: hash(15) }));
  const signatures: Record<string, string[]> = {};
  let publicBucket = '', markerError = false, missingMaster = false;
  let comparison = false;
  t.mock.method(globalThis, 'fetch', async (input: string, init: RequestInit) => {
    const address = new URL(input);
    assert.equal(address.origin, env.SUPABASE_URL);
    const path = address.pathname;
    if (path === '/rest/v1/items') return Response.json(rows);
    if (path.includes('/bucket/')) return Response.json({ public: publicBucket && path.endsWith(publicBucket) ? true : false });
    if (path.endsWith('/v1/storefront.json')) return Response.json({ version: 1, records: covers });
    if (path.endsWith('/latest.json')) {
      const i = rows.findIndex(item => path.includes('/' + item.id + '/'));
      assert.ok(i >= 0 && i < 6);
      const record = pending(i);
      if (comparison && i < 3) return Response.json({
        ...record, model: 'mvw-leather-v2', width: 1600, height: 1600, qualityHold: i === 0,
        previousSha256: i === 0 ? hash(12) : i === 1 ? hash(13) : '../invalid',
      });
      if (i === 3) record.height = 1280;
      if (i === 4) record.url = source(8);
      return Response.json(record);
    }
    if (path.endsWith('/object/list/mvw-matte-portraits')) {
      if (markerError) return Response.json({ message: 'Private diagnostic' }, { status: 403 });
      const { prefix, search } = JSON.parse(String(init.body));
      const rejected = prefix === `v1/espresso-pending/${id(5)}/rejected` || search === hash(13) + '.json';
      return Response.json(rejected ? [{ name: search }] : []);
    }
    if (path.includes('/object/sign/')) {
      const bucket = path.split('/').pop()!;
      const { paths, expiresIn } = JSON.parse(String(init.body));
      assert.equal(expiresIn, 900);
      signatures[bucket] = paths;
      return Response.json(paths.map((key: string) => missingMaster && key.startsWith(id(0))
        ? { path: key, signedURL: null, error: 'Missing' }
        : { path: key, signedURL: '/object/sign/' + bucket + '/' + key + '?token=test', error: null }));
    }
    throw Error('Unexpected fixture request ' + path);
  });
  const { status, body } = await get(token);
  assert.equal(status, 200);
  const proofs: CoverProof[] = body.proofs;
  assert.deepEqual(proofs.map(record => record.status), ['ready', 'ready', 'ready', 'held', 'source-changed', 'rejected']);
  assert.deepEqual(signatures['mvw-oak-study'], [0, 1, 2].map(i => id(i) + '/' + hash(i) + '.png'));
  assert.deepEqual(signatures['mvw-matte-portraits'], [0, 1, 2, 3, 4, 5].map(i => 'v1/' + id(i) + '/' + hash(15) + '.png'));
  assert.ok(proofs[0].proofUrl?.includes('/mvw-oak-study/' + id(0)));
  assert.equal(proofs[0].qualityNote, 'Check crown edge.');
  assert.ok(proofs.every(item => item.creamUrl?.includes('/mvw-matte-portraits/v1/' + item.itemId)));
  assert.ok(proofs.slice(3).every(item => item.proofUrl === null));
  assert.equal(proofs[4].sourceUrl, source(4));
  assert.equal(proofs[0].square, undefined);
  assert.equal(proofs[0].previousUrl, undefined);
  comparison = true;
  const square: CoverProof[] = (await get(token)).body.proofs;
  assert.equal(square[0].qualityHold, true);
  assert.equal(square[0].square, true);
  assert.equal(square[0].status, 'ready');
  assert.ok(square[0].proofUrl?.includes('/' + id(0) + '/' + hash(0) + '.png'));
  assert.ok(square[0].previousUrl?.includes('/' + id(0) + '/' + hash(12) + '.png'));
  assert.equal(square[1].qualityHold, undefined);
  assert.equal(square[1].previousUrl, undefined);
  assert.equal(square[1].status, 'ready');
  assert.equal(square[2].previousUrl, undefined);
  assert.ok(!signatures['mvw-oak-study'].some(path => path.includes(hash(13)) || path.includes('invalid')));
  comparison = false;
  missingMaster = true;
  rows[2].image_urls = [];
  const changed: CoverProof[] = (await get(token)).body.proofs;
  assert.equal(changed[0].status, 'held');
  assert.equal(changed[0].proofUrl, null);
  assert.equal(changed[2].status, 'source-changed');
  assert.deepEqual([changed[2].proofUrl, changed[2].creamUrl, changed[2].sourceUrl], [null, null, null]);
  markerError = true;
  assert.deepEqual(await get(token), { status: 503, body: { error: 'STUDIO_STORAGE_UNAVAILABLE' } });
  markerError = false;
  for (publicBucket of ['mvw-matte-portraits', 'mvw-oak-study']) assert.equal((await get(token)).status, 503);
});

test('a smaller fixed leather master keeps its origin and review requirements through open and resume', async t => {
  await setup(t);
  const master = await sharp({ create: { width: 1024, height: 1280, channels: 3, background: '#764c3f' } }).png().toBuffer();
  const mask = await sharp({ create: { width: 480, height: 650, channels: 3, background: 'white' } })
    .extend({ top: 315, bottom: 315, left: 272, right: 272, background: 'black' }).png().toBuffer();
  const record = { ...pending(2), outputSha256: digest(master), sourceSha256: digest(master), maskSha256: digest(mask) };
  t.mock.method(globalThis, 'fetch', async (input: string) => {
    const address = new URL(input);
    if (address.hostname === 'i.ebayimg.com') return new Response(new Uint8Array(master));
    assert.equal(address.origin, env.SUPABASE_URL);
    const path = address.pathname;
    if (path === '/rest/v1/items') return Response.json(row(2));
    if (path.includes('/bucket/')) return Response.json({ public: false });
    if (path.endsWith('/latest.json')) return Response.json(record);
    if (path.endsWith('/object/list/mvw-matte-portraits')) return Response.json([]);
    if (path.endsWith('/' + record.maskSha256 + '.png')) return new Response(new Uint8Array(mask));
    if (path.endsWith('/' + record.outputSha256 + '.png')) return new Response(new Uint8Array(master));
    throw Error('Unexpected fixture request ' + path);
  });
  const { proof, manifest } = await openEspressoProof(id(2));
  assert.ok('model' in manifest);
  assert.equal(manifest.model, 'mvw-leather-v1');
  assert.equal(manifest.backgroundGenerated, false);
  assert.equal(manifest.reviewRequired, true);
  assert.equal(manifest.width, 1024);
  const resumed = await resumeOakPhoto(proof);
  assert.equal(resumed.manifest.operatorStaged, true);
  assert.equal(digest(resumed.png), record.outputSha256);
});
