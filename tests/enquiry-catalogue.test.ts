import test from 'node:test';
import assert from 'node:assert/strict';
import { enquiryCatalogue,createCatalogueReader } from '../lib/enquiry-catalogue.js';
import { storefrontPhotos,watchPhotoUrls } from '../lib/watch-photos.js';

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

test('both collections load without AbortSignal.timeout, throwIfAborted or reason', async t=>{
  const timeout=Object.getOwnPropertyDescriptor(AbortSignal,'timeout');
  if(timeout){
    t.after(()=>{Object.defineProperty(AbortSignal,'timeout',timeout)});
    Reflect.deleteProperty(AbortSignal,'timeout');
  }
  const page=new AbortController();
  Object.defineProperties(page.signal,{throwIfAborted:{value:undefined},reason:{value:undefined}});
  let calls=0;
  const read=createCatalogueReader(async()=>{calls++;return {items:[],models:[]}});
  const [preOwned,models]=await Promise.all([read(),read(page.signal)]);
  assert.equal(preOwned,models);
  assert.equal(calls,1);
  page.abort();
  await assert.rejects(read(page.signal),{name:'AbortError'});
});

test('a slow shared request times out after 15 seconds and a successful retry clears its timer', async t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  const signals:AbortSignal[]=[];
  const read=createCatalogueReader(async signal=>{
    signals.push(signal);
    if(signals.length===1) await new Promise<void>((_,reject)=>{
      signal.addEventListener('abort',()=>reject(signal.reason),{once:true});
    });
    return {items:[],models:[]};
  });
  const first=read(),second=read();
  t.mock.timers.tick(14_999);
  assert.equal(signals[0].aborted,false);
  t.mock.timers.tick(1);
  assert.equal(signals[0].aborted,true);
  await Promise.all([first,second].map(waiting=>assert.rejects(waiting,{name:'TimeoutError'})));
  assert.deepEqual(await read(),{items:[],models:[]});
  assert.equal(signals.length,2);
  t.mock.timers.tick(15_000);
  assert.equal(signals[1].aborted,false);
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

test('two original views stay in order without a studio label or supplier details', async t => {
  const original='/collection/'+'a'.repeat(64)+'.jpeg',alternate='/collection/'+'b'.repeat(64)+'.jpeg';
  const example={id:'watch',titleBoutique:'Name',description:'Condition',original};
  let photos:Record<string,string>={alternate};
  t.mock.method(globalThis,'fetch',async()=>Response.json({
    examples:[{...example,...photos,sellerName:'private',priceGbp:4200}],models:[],
  }));
  assert.deepEqual((await enquiryCatalogue()).items,[{id:'watch',titleBoutique:'Name',description:'Condition',
    category:'WATCH',imageUrls:[original,alternate]}]);
  assert.deepEqual(storefrontPhotos((await enquiryCatalogue()).items[0]),[
    {url:original,tone:'original'},{url:alternate,tone:'original'}]);
  assert.deepEqual(watchPhotoUrls([original,alternate]),[]);
  assert.deepEqual(storefrontPhotos({imageUrls:[original,'/collection/../private.jpeg']}),[]);
  for (photos of [{alternate:original},{alternate,portrait:'/collection/studio.png'},{}]) {
    await assert.rejects(enquiryCatalogue(),/Invalid photography/);
  }
});

test('a blocked or incomplete collection is not treated as an empty selection', async t => {
  const request=t.mock.method(globalThis,'fetch',async()=>new Response(null,{status:401}));
  await assert.rejects(enquiryCatalogue(),/unavailable/);
  request.mock.mockImplementation(async()=>Response.json({items:[]}));
  await assert.rejects(enquiryCatalogue(),/Invalid collection/);
});
