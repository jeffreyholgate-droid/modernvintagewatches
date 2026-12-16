import test,{type TestContext} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {link,mkdir,mkdtemp,realpath,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {basename,dirname,join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {spawnSync} from 'node:child_process';

const cli=resolve('scripts/check-enquiry-release.mjs');
const {packageDigest,preflight}=await import(pathToFileURL(cli).href);
const {checkEnquiryAssets}=await import(pathToFileURL(resolve('scripts/check-enquiry-assets.mjs')).href);
const contact={VITE_MVW_SUPPORT_EMAIL:'help@fixture-shop.uk',VITE_MVW_SELLER_TYPE:'sole-trader',
  VITE_MVW_SELLER_NAME:'Fixture & Watches',VITE_MVW_BUSINESS_ADDRESS:'Fixture House, Sample Town, ZZ1 1ZZ'};

// No customer details, live services, or catalogue needed. These synthetic
// files exercise the early rejections before the isolated build starts.
async function fixture(t:TestContext){
  const parent=await realpath(tmpdir());
  const root=await mkdtemp(join(parent,'mvw-preflight-test-'));
  t.after(async()=>{
    assert.equal(dirname(root),parent);
    assert.match(basename(root),/^mvw-preflight-test-[\w-]+$/);
    assert.equal(await realpath(root),root);
    await rm(root,{recursive:true,force:true});
  });
  const dir=join(root,'unpacked');
  const source=join(root,'collection');
  const js=join(dir,'site/assets/index-fixture.js');
  await mkdir(source);
  await mkdir(dirname(js),{recursive:true});
  await mkdir(join(dir,'site/collection'));
  for(const name of ['package.json','vercel.json','site/collection/index.json'])
    await writeFile(join(dir,name),'{}');
  await writeFile(join(source,'index.json'),'{}');
  await writeFile(join(dir,'site/index.html'),'<html lang="en-GB"></html>');
  await writeFile(js,'fixture');
  const indexHash=createHash('sha256').update('{}').digest('hex');
  return {root,dir,js,args:[dir,source,indexHash]};
}

test('preflight refuses a ZIP, extra configuration, private files and linked files',async t=>{
  const {root,dir,js}=await fixture(t);
  const zip=join(root,'archive.zip');
  await writeFile(zip,'fixture');
  await assert.rejects(packageDigest(zip),/unpacked/);
  for(const name of ['.env.local','site/assets/index-fixture.js.map','site/collection/prices.json',
    'site/assets/gmt-pepsi-original.jpg','site/assets/gmt-pepsi-800-fixture.jpg.js','site/assets/stock.jpg']){
    const path=join(dir,name);
    await writeFile(path,'fixture');
    await assert.rejects(packageDigest(dir),/unexpected/);
    await rm(path);
  }
  await link(js,join(root,'outside.js'));
  await assert.rejects(packageDigest(dir),/Linked/);
});

test('a review package with noindex stays on hold without echoing bundle contents',async t=>{
  const {dir,args}=await fixture(t);
  await writeFile(join(dir,'vercel.json'),'{"headers":[{"key":"X-Robots-Tag","value":"noindex"}]}');
  await assert.rejects(preflight(args,contact),/Protected preview/);
  await writeFile(join(dir,'vercel.json'),'{}');
  await writeFile(join(dir,'site/index.html'),'<meta name="robots" content="NOINDEX">private sentinel');
  const result=spawnSync(process.execPath,[cli,...args],{encoding:'utf8'});
  assert.equal(result.status,1);
  assert.match(result.stderr,/Protected preview/);
  assert.doesNotMatch(result.stdout+result.stderr,/sentinel|@fixture-shop/);
});

test('production requires complete seller identity even when noindex was removed',async t=>{
  const {args}=await fixture(t);
  for(const changes of [{VITE_MVW_SELLER_NAME:''},{VITE_MVW_BUSINESS_ADDRESS:'invalid'},{VITE_MVW_PRIVACY_EMAIL:'bad'}]){
    await assert.rejects(preflight(args,{...contact,...changes}),/complete public business profile/);
  }
});

test('a different reviewed input, changed package or new checkout script cannot reuse a prior digest',async t=>{
  const {dir,js,args}=await fixture(t);
  const fingerprint=await packageDigest(dir);
  assert.match(fingerprint,/^[0-9a-f]{64}$/);
  await assert.rejects(preflight([args[0],args[1],'0'.repeat(64),fingerprint],contact),/collection digest/);
  await writeFile(js,'fetch("/api/checkout")');
  assert.notEqual(await packageDigest(dir),fingerprint);
  await assert.rejects(preflight([...args,fingerprint],contact),/approved package digest/);
  await writeFile(join(dir,'site/assets/index-checkout.js'),'fixture');
  await assert.rejects(preflight([...args,fingerprint],contact),/approved package digest/);
});

test('a second application chunk or private marker in customer copy holds the release',async t=>{
  const {dir,js}=await fixture(t);
  const site=join(dir,'site');
  const css=join(dirname(js),'index-fixture.css');
  const profile={...contact,VITE_MVW_PRIVACY_EMAIL:contact.VITE_MVW_SUPPORT_EMAIL};
  const check=(catalogue={})=>checkEnquiryAssets(site,profile,catalogue);
  await writeFile(js,'"/collection/index.json";"help@fixture-shop.uk"');
  await writeFile(css,'body{}');
  await check();
  for(const name of ['index-extra.js','index-extra.css']){
    const file=join(dirname(js),name);
    await writeFile(file,'fixture');
    await assert.rejects(check(),/one enquiry script/);
    await rm(file);
  }
  await assert.rejects(check({note:'stripeSessionId'}),/private dependency/);
  await writeFile(css,'body{background:url("/api/studio")}');
  await assert.rejects(check(),/private dependency/);
  await writeFile(css,'body{}');
  await writeFile(join(site,'index.html'),'<a href="/admin/orders">Staff</a>');
  await assert.rejects(check(),/private dependency/);
  await writeFile(join(site,'index.html'),'<html></html>');
  await writeFile(js,'"/collection/index.json";"help@fixture-shop.uk";"x-vercel-protection-bypass"');
  await assert.rejects(check(),/private dependency/);
});

test('only exact configured public mailboxes can appear and both must be in the script',async t=>{
  const {dir,js}=await fixture(t);
  const profile={...contact,VITE_MVW_PRIVACY_EMAIL:'privacy+uk@fixture-shop.uk'};
  await writeFile(join(dirname(js),'index-fixture.css'),'body{}');
  const check=()=>checkEnquiryAssets(join(dir,'site'),profile,{});
  const support='"/collection/index.json";"help@fixture-shop.uk"';
  const both=support+';"privacy+uk@fixture-shop.uk"';
  await writeFile(js,both);
  await check();
  await writeFile(js,support);
  await assert.rejects(check(),/Missing enquiry config/);
  for(const bad of [both.replace('help@','wronghelp@'),both+';"private@fixture-shop.uk"']){
    await writeFile(js,bad);
    await assert.rejects(check(),(error:Error)=>{
      assert.match(error.message,/Unexpected mailbox/);
      assert.doesNotMatch(error.message,/fixture-shop|wronghelp|private@/);
      return true;
    });
  }
});
