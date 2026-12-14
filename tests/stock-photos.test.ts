import {test} from 'node:test';
import assert from 'node:assert/strict';
import { stockPhotos,stockPath } from '../api/_lib/stock-photos.js';
import { stockCovers } from '../api/_lib/stock-covers.js';
const watch={brand:'Grand Seiko',reference:'SBGJ251G',model:'Spring',note:'Green dial',estimatePence:524000};

test('preview asset keys are unique, immutable and reference specific',()=>{
  assert.equal(new Set(stockCovers.map(row=>row[2])).size,stockCovers.length);
  for(const [brand,reference,path] of stockCovers){
    assert.equal(stockPath({brand,reference}),path);
    assert.match(path,/^v1\/[a-f0-9]{64}\.(jpeg|webp|png)$/);
  }
  assert.equal(stockPath({...watch,brand:'Seiko'}),undefined);
  assert.equal(stockPath({...watch,reference:'SBGJ251'}),undefined);
});

test('stock photos sign only the selected new watch models on preview and degrade to text',async t=>{
  const env={...process.env};
  t.after(()=>{for(const k of ['SUPABASE_URL','VERCEL_ENV','MVW_CREAM_STOREFRONT']){
    if(env[k]===undefined) delete process.env[k];else process.env[k]=env[k];
  }});
  const origin='https://stock.example.org';
  Object.assign(process.env,{VERCEL_ENV:'production',MVW_CREAM_STOREFRONT:'1',SUPABASE_URL:origin});
  const list=[watch,{...watch,brand:'Seiko'},{...watch,brand:'Gucci',reference:'YA163405'}];
  const url=(p:string)=>origin+'/storage/v1/object/sign/mvw-new-stock-preview/'+p+'?token=sample';
  let n=0;
  const sign=async(paths:string[])=>{n++;return paths.map(path=>({path,signedUrl:url(path)})).reverse()};
  assert.equal(await stockPhotos(list,sign),list);
  process.env.VERCEL_ENV='preview';process.env.MVW_CREAM_STOREFRONT='0';
  assert.equal(await stockPhotos(list,sign),list);assert.equal(n,0);
  process.env.MVW_CREAM_STOREFRONT='1';
  assert.deepEqual(await stockPhotos(list,sign),[{...watch,stockImage:url(stockPath(watch)!)},list[1],
    {...list[2],stockImage:url(stockPath(list[2])!)}]);assert.equal(n,1);
  assert.deepEqual(await stockPhotos(list,async ([a,b])=>[{path:a,signedUrl:url(b)},{path:b,signedUrl:url(b).replace('stock.example','bad.example')}]),list);
  assert.equal(await stockPhotos(list,async()=>{throw Error('storage offline')}),list);
});
