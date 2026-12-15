import test, { after, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import ingest from '../api/jobs/ingest.js';
import items from '../api/items.js';
import item from '../api/item/[id].js';
import { signAdminToken } from '../api/_lib/auth.js';
import { getSettings } from '../api/_lib/db.js';
import { authoritativeLines } from '../api/_lib/checkout.js';
import { saleItem } from '../api/_lib/studio/preview-collection.js';
import type { RetailQueue } from '../server/retailers/types.js';

const fixture = {
  title: 'Example Automatic Watch', reference: 'AB-123', retailer: 'Private merchant',
  pricePence: 55000, rrpPence: 100000, rrpEvidence: 'RRP £1,000',
  condition: 'new', inStock: true,
};
const copy = { brand: 'Example', model: 'Automatic', reference: 'AB-123', note: 'An automatic watch.' };
const saved = { ...process.env };
const originalFetch = globalThis.fetch;
let token: string;
let networkRequests = 0;

before(async () => {
  for (const key of ['VERCEL', 'SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY', 'BEAVERBROOKS_FEED_JSON',
    'MVW_RETAIL_FEED_JSON', 'MVW_RETAIL_CONNECTIONS']) delete process.env[key];
  process.env.NODE_ENV = 'test';
  process.env.ALLOW_IN_MEMORY_DB = 'true';
  process.env.ADMIN_JWT_SECRET = 'local-new-watch-tests-only';
  globalThis.fetch = async () => { networkRequests++; throw Error('Unexpected network access'); };
  token = await signAdminToken({ role: 'admin' });
});

after(() => {
  globalThis.fetch = originalFetch;
  for (const key of Object.keys(process.env)) if (!(key in saved)) delete process.env[key];
  Object.assign(process.env, saved);
  assert.equal(networkRequests, 0);
});

async function call(handler: typeof items, query: Record<string, string>, body?: unknown, admin = false) {
  let text = '';
  const headers: Record<string, string> = {};
  const response = {
    statusCode: 0,
    setHeader(name: string, value: string) { headers[name.toLowerCase()] = value; },
    end(data: string) { text = data; },
  };
  await handler({ method: body ? 'POST' : 'GET', query, body,
    headers: admin ? { authorization: 'Bearer ' + token } : {} }, response);
  return { status: response.statusCode, data: JSON.parse(text), headers };
}

const retail = (body?: unknown, admin = true) => call(ingest, { channel: 'retail' }, body, admin);
const select = (offerId: string, revision: string, selection: unknown = copy) =>
  ({ action: 'newPreview', offerId, revision, selection });

async function storefront() {
  const res = await call(items, { collection: 'new' });
  assert.equal(res.status, 200);
  assert.equal(res.headers['cache-control'], 'no-store');
  return res.data;
}

async function add(key: string, changes: Record<string, unknown> = {}) {
  const url = 'https://merchant.example/watch/' + key;
  const result = await retail({ action: 'add', offer: { ...fixture, url, ...changes } });
  assert.equal(result.status, 200);
  const data: RetailQueue = result.data;
  const offer = data.offers.find(o => o.url === url);
  assert.ok(offer && data.newPreview);
  return { offer, revision: data.newPreview.revision };
}

beforeEach(async () => {
  process.env.VERCEL_ENV = 'preview';
  process.env.MVW_CREAM_STOREFRONT = '1';
  // Each test starts with an empty release, regardless of previous queue snapshots.
  let review = (await retail()).data.newPreview;
  for (const entry of review.selections) {
    review = (await retail(select(entry.offerId, review.revision, null))).data.newPreview;
  }
});

test('only admins select verified copy and the public New response is a strict allowlist', async () => {
  const { offer, revision } = await add('selected');
  assert.deepEqual(await storefront(), { watches: [] });
  const request = select(offer.id, revision, { ...copy, url: offer.url, pricePence: 1, estimatePence: 1 });
  assert.equal((await retail(request, false)).status, 401);
  for (const change of [{ reference: 'AB-12' }, { brand: 'Wrong' }, { brand:'ample' }, {note:'Sold by Private merchant'},
    { note: 'Visit https://merchant.example' },
    { model: '<em>Watch</em>' }, { note: 'Supplier price £550' }]) {
    assert.equal((await retail(select(offer.id, revision, { ...copy, ...change }))).status, 400);
  }
  const approved = await retail(request);
  assert.equal(approved.status, 200);
  assert.deepEqual(approved.data.newPreview.selections, [{ ...copy, offerId: offer.id, shown: true }]);
  const expected = { watches: [{ ...copy, estimatePence: offer.retailPricePence }] };
  assert.deepEqual(await storefront(), expected);
  assert.deepEqual((await call(items, { collection: 'new' }, undefined, true)).data, expected);
  assert.equal((await retail(select(offer.id, revision, null))).status, 409);
  assert.deepEqual(await storefront(), expected);

  for (const id of [offer.id, copy.reference]) {
    assert.equal((await call(item, { id })).status, 404);
    assert.equal(await saleItem(id), null);
    await assert.rejects(authoritativeLines([{ id, qty: 1, expectedAmountPence: offer.retailPricePence! }], {
      getItem: saleItem, getSettings, getSourceOffer: async () => assert.fail('Retail preview reached eBay'),
    }), { code: 'ITEM_UNAVAILABLE', status: 409 });
  }
  const remove = select(offer.id, approved.data.newPreview.revision, null);
  assert.equal((await retail(remove, false)).status, 401);
  assert.equal((await retail(remove)).status, 200);
  assert.deepEqual(await storefront(), { watches: [] });
});

test('a title reference needs an exact token and cannot duplicate another approved watch', async () => {
  const { offer, revision } = await add('title-only', { reference: undefined, title: 'Example AB-123 Automatic' });
  assert.equal((await retail(select(offer.id, revision, { ...copy, reference: 'AB-12' }))).status, 400);
  assert.equal((await retail(select(offer.id, revision))).status, 200);
  const duplicate = await add('duplicate');
  assert.equal((await retail(select(duplicate.offer.id, duplicate.revision, { ...copy, reference: 'AB123' }))).status, 400);
  const noRef = await add('missing-reference', { reference: undefined });
  assert.equal((await retail(select(noRef.offer.id, noRef.revision, { ...copy, reference: 'ZZ-789' }))).status, 400);
  assert.equal((await storefront()).watches.length, 1);
});

test('a one-penny cost change hides a selection even when the rounded estimate is unchanged', async () => {
  const { offer, revision } = await add('changed');
  assert.equal((await retail(select(offer.id, revision))).status, 200);
  const update = await add('changed', { pricePence: fixture.pricePence - 1 });
  assert.equal(update.offer.retailPricePence, offer.retailPricePence);
  assert.equal(update.offer.passesMargin, true);
  assert.deepEqual(await storefront(), { watches: [] });
  assert.equal((await retail()).data.newPreview.selections[0].shown, false);
  assert.equal((await retail(select(offer.id, update.revision))).status, 200);
  assert.equal((await storefront()).watches.length, 1);
});

test('a conflict, lost margin or expired evidence hides the watch and blocks fresh approval', async () => {
  for (const changes of [{ rrpConflict: true }, { pricePence: 85000 }]) {
    const { offer, revision } = await add('blocked');
    assert.equal((await retail(select(offer.id, revision))).status, 200);
    const update = await add('blocked', changes);
    assert.equal(update.offer.passesMargin, false);
    assert.deepEqual(await storefront(), { watches: [] });
    assert.equal((await retail(select(offer.id, update.revision))).status, 400);
  }
  const { offer, revision } = await add('blocked');
  const approved = await retail(select(offer.id, revision));
  assert.equal(approved.status, 200);
  const now = Date.now;
  try {
    Date.now = () => Date.parse(offer.checkedAt) + 24 * 3600_000;
    assert.deepEqual(await storefront(), { watches: [] });
    assert.equal((await retail(select(offer.id, approved.data.newPreview.revision))).status, 400);
  } finally { Date.now = now; }
});

test('a complete feed refresh dropping stock removes the projection and allows withdrawal', async () => {
  async function scan(inStock: boolean) {
    process.env.BEAVERBROOKS_FEED_JSON = JSON.stringify({
      commercialUseApproved: true, checkedAt: new Date().toISOString(),
      offers: [{ ...fixture, category: 'watch', currency: 'GBP', retailer: 'Beaverbrooks',
        url: 'https://www.beaverbrooks.co.uk/123456/Example-watch/p', inStock }],
    });
    const res = await retail({ action: 'scan', source: 'beaverbrooks' });
    assert.equal(res.status, 200);
    const q: RetailQueue = res.data;
    assert.equal(q.sources.find(s => s.id === 'beaverbrooks')?.complete, true);
    return q;
  }
  const before = await scan(true);
  const id = before.offers.find(o => o.channel === 'beaverbrooks')!.id;
  assert.equal((await retail(select(id, before.newPreview!.revision))).status, 200);
  assert.equal((await storefront()).watches.length, 1);
  const after = await scan(false);
  assert.ok(!after.offers.some(o => o.id === id));
  assert.equal(after.newPreview!.selections[0].shown, false);
  assert.deepEqual(await storefront(), { watches: [] });
  assert.equal((await retail(select(id, after.newPreview!.revision))).status, 400);
  assert.equal((await retail(select(id, after.newPreview!.revision, null))).status, 200);
});

test('a larger preview can cross 30 selections without losing prior entries', async () => {
  for(let n=0;n<32;n++){
    const reference='AB-'+(700+n);
    const {offer,revision}=await add('large-'+n,{reference});
    const result=await retail(select(offer.id,revision,{...copy,reference}));
    assert.equal(result.status,200);
  }
  const {watches}=await storefront();
  assert.equal(watches.length,32);
  assert.equal(watches[0].reference,'AB-700');
  assert.equal(watches[31].reference,'AB-731');
});

test('private product refresh skips arbitrary links, hides failed stock checks and keeps unrelated imports intact', async () => {
  const savedFetch=globalThis.fetch;
  const url='https://www.fhinds.co.uk/Example-AB123-Automatic-Watch-W12345';
  const product={...fixture,title:'Example AB-123 Automatic Watch',retailer:'F.Hinds',url};
  const q=(await retail({action:'add',offer:product})).data as RetailQueue;
  const id=q.offers.find(o=>o.url===url)!.id;
  assert.equal((await retail(select(id,q.newPreview!.revision))).status,200);
  const other=await add('unrelated',{retailer:'F.Hinds',reference:'CD-234'});
  assert.equal((await retail(select(other.offer.id,other.revision,{...copy,reference:'CD-234'}))).status,200);
  await retail({action:'add',offer:{...product,url:url.replace('W12345','W99999')}});
  const scan={action:'scan',source:'manual'};
  const urls:string[]=[];
  let available=false;
  globalThis.fetch=async input=>{
    const target=String(input);
    urls.push(target);
    if(target.endsWith('/robots.txt')) return new Response('User-agent: *\nAllow: /');
    const name=product.title+' - W12345';
    const graph={'@type':'Product',sku:'W12345',name,offers:[{url,priceCurrency:'GBP',price:'550.00',
      itemCondition:'NewCondition',availability:'https://schema.org/'+(available?'InStock':'OutOfStock')}]};
    return new Response('<h1>'+name+'</h1><div class="prices-and-rating"><span class="price">£550.00</span>'+
      '<span class="rrp-price">RRP £1,000.00</span></div><div class="product-rating"></div>'+
      '<script type="application/ld+json">'+JSON.stringify(graph)+'</script>',{headers:{'content-type':'text/html'}});
  };
  try {
    assert.equal((await retail(scan,false)).status,401);
    process.env.VERCEL_ENV='production';
    assert.equal((await retail(scan)).status,400);
    process.env.VERCEL_ENV='preview';
    assert.equal(urls.length,0);
    const failed=await retail(scan);
    assert.equal(failed.status,200);
    assert.deepEqual(failed.data.summary,{checked:1,accepted:0,skipped:1});
    assert.deepEqual(urls,['https://www.fhinds.co.uk/robots.txt',url]);
    await add('unselected');
    assert.deepEqual((await storefront()).watches.map((w:any)=>w.reference),['CD-234']);
    available=true;
    await retail({...scan,automatic:true});
    assert.equal(urls.length,2);
    const ok=await retail(scan);
    assert.deepEqual(ok.data.summary,{checked:1,accepted:1,skipped:0});
    assert.equal((await storefront()).watches.length,2);
  } finally { globalThis.fetch=savedFetch; process.env.VERCEL_ENV='preview'; }
});

test('production and previews without an explicit storefront flag cannot serve or edit the release', async () => {
  const { offer, revision } = await add('isolated');
  const approved = await retail(select(offer.id, revision));
  assert.equal(approved.status, 200);
  for (const [env, flag] of [['production', '1'], ['development', '1'], ['preview', '0']]) {
    process.env.VERCEL_ENV = env;
    process.env.MVW_CREAM_STOREFRONT = flag;
    assert.deepEqual(await storefront(), { watches: [] });
    assert.deepEqual((await call(items, {})).data, { items: [] });
    assert.equal((await retail()).data.newPreview, undefined);
    assert.equal((await retail(select(offer.id, approved.data.newPreview.revision, null))).status, 400);
  }
  process.env.VERCEL_ENV = 'preview';
  process.env.MVW_CREAM_STOREFRONT = '1';
  assert.equal((await storefront()).watches.length, 1);
});

test('a mixed or negative CSV marks only the matching prior manual offer unconfirmed',async()=>{
  const first=await add('csv-stock'),other=await add('keep-me',{reference:'AB-234'});
  await retail(select(first.offer.id,other.revision));
  const header='retailer,url,title,reference,price_gbp,rrp_gbp,rrp_evidence,in_stock,condition\n';
  const row='Private merchant,'+first.offer.url+',Example Automatic Watch,AB-123,550,1000,RRP £1000,true,new';
  const csv=(line:string)=>retail({action:'csv',csv:header+line});
  for(const line of [row.replace('true','false'),row.replace('550','900'),row.replace('RRP','Was'),row.replace('new','used')]){
    const result=await csv(line);
    assert.equal(result.status,200);
    assert.equal(result.data.offers.find((o:any)=>o.id===first.offer.id).stale,true);
    assert.equal(result.data.offers.find((o:any)=>o.id===other.offer.id).stale,false);
    assert.equal((await storefront()).watches.length,0);
    assert.equal((await csv(row)).status,200);
    assert.equal((await storefront()).watches.length,1);
  }
  await csv(row+'\n'+row.replace('true','false'));
  assert.equal((await storefront()).watches.length,0);
});
