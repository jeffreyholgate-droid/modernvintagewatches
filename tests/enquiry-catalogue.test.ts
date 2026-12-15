import test from 'node:test';
import assert from 'node:assert/strict';
import { enquiryCatalogue } from '../lib/enquiry-catalogue.js';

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
