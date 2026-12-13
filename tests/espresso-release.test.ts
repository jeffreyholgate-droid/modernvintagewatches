import test from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import { signAdminToken, signStudioProof } from '../api/_lib/auth.js';
import studio from '../api/studio.js';
import collection from '../api/items.js';
import product from '../api/item/[id].js';
import { approveStudioPhoto, releaseEspressoCover, resumeOakPhoto } from '../api/_lib/studio/gallery.js';
import { catalogueWebp } from '../api/_lib/studio/espresso-storage.js';
import { previewShopItems, selectShopCovers } from '../api/_lib/studio/preview-collection.js';
import { publicWatchGallery } from '../api/_lib/db.js';
import { reviewedItem } from '../api/_lib/photo-selection.js';
import { selectedPhotoResponse } from './photo-selection-fixture.js';
import { digest } from '../api/_lib/studio/images.js';
import { storefrontPhotos, type EspressoRelease } from '../lib/watch-photos.js';

test('a reviewed espresso master yields a private WebP, with a separate guarded preview release', async t => {
  const env = { VERCEL_ENV:'preview', MVW_CREAM_STOREFRONT:'1', SUPABASE_URL:'https://studio-preview.example',
    SUPABASE_SERVICE_ROLE_KEY:'test-service', ADMIN_JWT_SECRET:'test-signing-key' };
  const previous = Object.fromEntries(Object.keys(env).map(key => [key, process.env[key]]));
  Object.assign(process.env,env);
  t.after(() => { for (const [key,value] of Object.entries(previous)) {
    if (value === undefined) delete process.env[key]; else process.env[key] = value;
  } });
  const itemId = 'bdae6777-7aff-4187-ab2b-cb4120f4b55f';
  const url = 'https://i.ebayimg.com/images/g/espresso/s-l500.jpg';
  const detail = 'https://i.ebayimg.com/images/g/detail/s-l500.jpg';
  const listing = { id:itemId, ebay_item_id:'v1|100|0', image_urls:[url,detail] };
  const master = await sharp({create:{width:1024,height:1280,channels:3,background:'#422616'}}).png().toBuffer();
  const outputSha256 = digest(master);
  let source:Buffer = Buffer.from(master);
  let release: EspressoRelease | null = null;
  let web: Buffer | undefined;
  let updates = 0;
  let rejected = false;
  let markerReads = 0;
  t.mock.method(globalThis,'fetch',async (input:string, init:RequestInit) => {
    const address = new URL(input);
    if (address.hostname === 'i.ebayimg.com') return new Response(new Uint8Array(source));
    assert.equal(address.origin, env.SUPABASE_URL);
    if (address.pathname === '/rest/v1/settings') return selectedPhotoResponse(address, listing, url);
    if (address.pathname === '/rest/v1/items') {
      if (init.method === 'PATCH') {
        assert.equal(address.searchParams.get('espresso_preview_cover'), 'is.null');
        assert.equal(address.searchParams.get('image_urls'), 'eq.'+JSON.stringify([url,detail]));
        const body = JSON.parse(String(init.body));
        assert.deepEqual(Object.keys(body), ['espresso_preview_cover']);
        release = body.espresso_preview_cover;
        updates++;
        return Response.json([{id:itemId}]);
      }
      return Response.json({ ...listing, category:'WATCH', status:'ACTIVE', publish_state:'DRAFT',
        first_seen_at:'2026-12-05T12:00:00Z',last_seen_at:'2026-12-05T12:30:00Z',
        title_boutique:'Watch',description:'Condition',espresso_preview_cover:release });
    }
    if (address.pathname.includes('/bucket/')) return Response.json({public:false});
    if (address.pathname.endsWith('/object/list/mvw-matte-portraits')) {
      const query = JSON.parse(String(init.body));
      assert.equal(query.prefix,'v1/espresso-pending/'+itemId+'/rejected');
      assert.equal(query.search,outputSha256+'.json');
      markerReads++;
      return Response.json(rejected ? [{name:outputSha256+'.json'}] : []);
    }
    if (address.pathname.endsWith('/v1/storefront.json')) return Response.json({version:1,records:[]});
    if (address.pathname === '/storage/v1/object/sign/mvw-espresso-covers') {
      const {paths} = JSON.parse(String(init.body));
      assert.equal(paths.length,1);
      return Response.json([{path:paths[0], signedURL:'/object/sign/mvw-espresso-covers/'+paths[0]+'?token=fixture',error:null}]);
    }
    if (address.pathname.endsWith('/'+outputSha256+'.png')) return new Response(new Uint8Array(master));
    if (address.pathname.includes('/mvw-espresso-covers/'+itemId+'/')) {
      if (init.method === 'POST') {
        web = Buffer.from(await new Response(init.body).arrayBuffer());
        assert.ok(address.pathname.endsWith('/'+digest(web)+'.webp'));
        return Response.json({Key:address.pathname});
      }
      assert.ok(web);
      return new Response(new Uint8Array(web));
    }
    throw Error('Unexpected fixture request '+address.pathname);
  });
  const token = await signStudioProof({itemId,url,sourceSha256:digest(source),outputSha256, stylePreset:'espresso-leather'});
  await assert.rejects(releaseEspressoCover(token), /STUDIO_REVIEW_EXPIRED/);
  const {previewApproval} = await approveStudioPhoto(token);
  assert.ok(previewApproval);
  assert.ok(web);
  const meta = await sharp(web).metadata();
  assert.deepEqual([meta.width, meta.height, meta.format], [800, 1000, 'webp']);
  assert.equal(updates,0);
  assert.equal(markerReads,0);
  const inspection = await signStudioProof({ itemId, url, sourceSha256:digest(source), outputSha256,
    stylePreset: 'espresso-leather', operatorStaged:true, qualityHold:true, model:'mvw-leather-v2',
    width:1024, height:1280 });
  const resumed = await resumeOakPhoto(inspection);
  assert.equal(resumed.manifest.qualityHold, true);
  assert.equal(resumed.manifest.model, 'mvw-leather-v2');
  assert.equal(resumed.manifest.height, 1280);
  await assert.rejects(approveStudioPhoto(inspection), /REVIEW_REQUIRED/);
  assert.equal(updates,0);
  // A different admin tab rejected the operator sample after its approval.
  const staged = await signStudioProof({itemId,url,sourceSha256:digest(source),outputSha256,
    stylePreset:'espresso-leather',operatorStaged:true});
  const stagedApproval = (await approveStudioPhoto(staged)).previewApproval;
  assert.ok(stagedApproval);
  rejected = true;
  await assert.rejects(approveStudioPhoto(staged), /ESPRESSO_PROOF_UNAVAILABLE/);
  await assert.rejects(resumeOakPhoto(staged), /ESPRESSO_PROOF_UNAVAILABLE/);
  await assert.rejects(releaseEspressoCover(stagedApproval), /ESPRESSO_PROOF_UNAVAILABLE/);
  assert.equal(updates,0);
  const readsAfterRejection = markerReads;
  const original = source;
  source = await sharp(original).negate().png().toBuffer();
  await assert.rejects(releaseEspressoCover(previewApproval), /SOURCE_CHANGED/);
  source = original;
  process.env.VERCEL_ENV = 'production';
  await assert.rejects(releaseEspressoCover(previewApproval), /INVALID_STUDIO_LISTING/);
  process.env.VERCEL_ENV = 'preview';
  await releaseEspressoCover(previewApproval);
  await releaseEspressoCover(previewApproval);
  assert.equal(updates,1);
  assert.equal(markerReads,readsAfterRejection);
  const item = await reviewedItem(itemId);
  assert.ok(item?.espressoRelease);
  assert.equal(publicWatchGallery(item).espressoRelease,undefined);
  const [selected] = selectShopCovers([item],new Map());
  assert.equal(selected.path,itemId+'/'+digest(web)+'.webp');
  const [visible] = await previewShopItems([item]);
  const signed = visible.espressoCover?.imageUrl;
  assert.ok(signed?.includes('/'+selected.path+'?token=fixture'));
  assert.equal(visible.espressoRelease,undefined);
  assert.deepEqual(visible.imageUrls, [url]);
  const gallery = storefrontPhotos(visible);
  assert.deepEqual(gallery, [{url, espressoUrl:signed, tone:'original'}]);
  release = { ...item.espressoRelease, webSha256: 'b'.repeat(64) };
  await assert.rejects(releaseEspressoCover(previewApproval), /LISTING_CHANGED/);
  assert.equal(updates,1);
});

test('Espresso preview collection and item endpoints expose only the released portrait and its original', async t => {
  const env = { VERCEL_ENV:'preview', MVW_CREAM_STOREFRONT:'1', SUPABASE_URL:'https://studio-preview.example',
    SUPABASE_SERVICE_ROLE_KEY:'test-service', ADMIN_JWT_SECRET:'test-signing-key' };
  const previous = Object.fromEntries(Object.keys(env).map(key => [key, process.env[key]]));
  Object.assign(process.env,env);
  t.after(() => { for (const [key,value] of Object.entries(previous)) {
    if (value === undefined) delete process.env[key]; else process.env[key] = value;
  } });
  const id = 'bdae6777-7aff-4187-ab2b-cb4120f4b55f';
  const sourceUrl = 'https://i.ebayimg.com/images/g/selected/s-l1600.jpg';
  const documentUrl = 'https://i.ebayimg.com/images/g/private-paperwork/s-l1600.jpg';
  const imageUrls = [documentUrl, sourceUrl];
  const release = { sourceUrl, webSha256: 'a'.repeat(64), sourceSha256: 'b'.repeat(64), masterSha256: 'c'.repeat(64) };
  const row = { id, ebay_item_id:'v1|100|0', category:'WATCH', status:'ACTIVE', publish_state:'DRAFT',
    first_seen_at:'2026-12-05T12:00:00Z', last_seen_at:'2026-12-05T12:30:00Z',
    title_boutique:'Watch', description:'Condition', price_gbp:500, shipping_gbp:0,
    image_urls:imageUrls, photo_review:imageUrls.map(url => ({url,tone:'original'})), espresso_preview_cover:release };
  t.mock.method(globalThis,'fetch',async (input:string, init:RequestInit) => {
    const address = new URL(input);
    assert.equal(address.origin, env.SUPABASE_URL);
    if (address.pathname === '/rest/v1/items') return Response.json(address.searchParams.has('id') ? row : [row]);
    if (address.pathname === '/rest/v1/settings') return address.searchParams.get('id') === 'eq.default'
      ? Response.json({data:null}) : selectedPhotoResponse(address, row, sourceUrl);
    if (address.pathname.includes('/bucket/')) return Response.json({public:false});
    if (address.pathname.endsWith('/v1/storefront.json')) return Response.json({version:1,records:[]});
    if (address.pathname === '/storage/v1/object/sign/mvw-espresso-covers') {
      const {paths} = JSON.parse(String(init.body));
      assert.deepEqual(paths,[id+'/'+release.webSha256+'.webp']);
      return Response.json([{path:paths[0], signedURL:'/object/sign/mvw-espresso-covers/'+paths[0]+'?token=fixture',error:null}]);
    }
    throw Error('Unexpected fixture request '+address.pathname);
  });
  for (const handler of [collection,product]) {
    const read = async (token?:string) => {
      const res = {statusCode:0,body:'',setHeader() {},end(body:string){ this.body=body; }};
      await handler({method:'GET',query:{id},headers:token ? {authorization:'Bearer '+token} : {}},res);
      assert.equal(res.statusCode,200);
      const payload = JSON.parse(res.body);
      return payload.item ?? payload.items[0];
    };
    const visible = await read();
    assert.deepEqual(visible.imageUrls,[sourceUrl]);
    assert.equal(visible.espressoCover.sourceUrl,sourceUrl);
    assert.equal(visible.photoReview,null);
    assert.ok(!JSON.stringify(visible).includes(documentUrl));
    const gallery = [{url:sourceUrl,tone:'original',espressoUrl:visible.espressoCover.imageUrl}];
    assert.deepEqual(storefrontPhotos(visible),gallery);
    assert.deepEqual(storefrontPhotos({...visible,imageUrls}),gallery);
    assert.deepEqual(storefrontPhotos({...visible,imageUrls:[documentUrl]}),[]);
    const admin = await read(await signAdminToken({role:'admin'}));
    assert.deepEqual(admin.imageUrls,imageUrls);
    assert.equal(admin.photoReview[0].url,documentUrl);
  }
});

test('preview release requires an authenticated admin and a separate explicit confirmation', async t => {
  const savedKey = process.env.MVW_STUDIO_SERVICE_KEY, savedSecret = process.env.ADMIN_JWT_SECRET;
  process.env.MVW_STUDIO_SERVICE_KEY = 'fixture-studio-service-operator-key';
  process.env.ADMIN_JWT_SECRET = 'fixture-admin-secret';
  t.after(() => {
    if (savedKey === undefined) delete process.env.MVW_STUDIO_SERVICE_KEY; else process.env.MVW_STUDIO_SERVICE_KEY = savedKey;
    if (savedSecret === undefined) delete process.env.ADMIN_JWT_SECRET; else process.env.ADMIN_JWT_SECRET = savedSecret;
  });
  const send = async (token:string, confirmed:boolean) => {
    const res = {statusCode:0,body:'',setHeader() {},end(body:string){ this.body=body; }};
    await studio({method:'POST',headers:{authorization:'Bearer '+token},body:{action:'release-espresso-cover',confirmed}},res);
    return res;
  };
  assert.equal((await send(process.env.MVW_STUDIO_SERVICE_KEY, true)).statusCode,401);
  const res = await send(await signAdminToken({role:'admin'}),false);
  assert.equal(res.statusCode,409);
  assert.equal(JSON.parse(res.body).error,'REVIEW_REQUIRED');
});

test('square export requires a matching format and a supported master resolution', async () => {
  const square = await sharp({create:{width:1600,height:1600,channels:3,background:'#291704'}}).png().toBuffer();
  await assert.rejects(catalogueWebp(square), /INVALID_FORMAT/);
  const web = await sharp(await catalogueWebp(square, true)).metadata();
  assert.deepEqual([web.width, web.height, web.format], [800, 800, 'webp']);
  const portrait = await sharp({create:{width:1600,height:2000,channels:3,background:'#291704'}}).png().toBuffer();
  await assert.rejects(catalogueWebp(portrait, true), /INVALID_FORMAT/);
  for (const [width,height] of [[800,800],[400,500]]) {
    const master = await sharp({create:{width,height,channels:3,background:'white'}}).png().toBuffer();
    await assert.rejects(catalogueWebp(master), /INVALID_FORMAT/);
    await assert.rejects(catalogueWebp(master, true), /INVALID_FORMAT/);
  }
});
