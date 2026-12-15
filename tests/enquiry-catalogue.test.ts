import test from 'node:test';
import assert from 'node:assert/strict';
import { enquiryCatalogue,createCatalogueReader } from '../lib/enquiry-catalogue.js';

test('a tab shares the reviewed collection across navigation, then refreshes on expiry',async()=>{
  let calls=0,now=5;
  const read=createCatalogueReader(async()=>{calls++;return {items:[],models:[]}},()=>now);
  const [one,two]=await Promise.all([read(),read()]);
  assert.equal(one,two);
  now+=899_999;
  assert.equal(await read(),one);
  assert.equal(calls,1);
  now++;
  assert.notEqual(await read(),one);
  assert.equal(calls,2);
});

test('an unmounted page cannot cancel a shared load and failed loads are retried',async()=>{
  let attempts=0;
  const stopped=new AbortController();
  const read=createCatalogueReader(async signal=>{
    attempts++;
    if(attempts===1) throw new Error('blocked');
    assert.notEqual(stopped.signal,signal);
    return {items:[],models:[]};
  });
  await assert.rejects(read(),/blocked/);
  const first=read(stopped.signal), second=read();
  stopped.abort();
  await assert.rejects(first,{name:'AbortError'});
  assert.deepEqual(await second,{items:[],models:[]});
  await assert.rejects(read(stopped.signal),{name:'AbortError'});
  assert.equal(attempts,2);
});

test('protected collection uses its own session and provides no order or supplier data', async t => {
  const controller = new AbortController();
  const original = '/collection/original.jpg', portrait = '/collection/portrait.png';
  t.mock.method(globalThis, 'fetch', async (url:string, options:RequestInit) => {
    assert.equal(url,'/collection/index.json');
    assert.equal(options.redirect, 'error');
    assert.equal(options.credentials, 'same-origin');
    assert.equal(options.signal, controller.signal);
    return Response.json({examples:[{
      id:'example', titleBoutique:'Reference', description:'Condition', portrait, original,
      previewCheckout:true, sellerName:'private', url:'private', pricing:{}, status:'ACTIVE',
    }], models:[]});
  });
  const {items} = await enquiryCatalogue(controller.signal);
  assert.deepEqual(items,[{id:'example',titleBoutique:'Reference',description:'Condition',category:'WATCH',
    imageUrls:[original],creamCover:{sourceUrl:original,imageUrl:portrait}}]);
});

test('a blocked or incomplete collection is not treated as an empty selection', async t => {
  const request=t.mock.method(globalThis,'fetch',async()=>new Response(null,{status:401}));
  await assert.rejects(enquiryCatalogue(),/unavailable/);
  request.mock.mockImplementation(async()=>Response.json({items:[]}));
  await assert.rejects(enquiryCatalogue(),/Invalid collection/);
});
