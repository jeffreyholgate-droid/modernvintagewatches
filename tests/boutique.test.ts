import test from 'node:test';
import assert from 'node:assert/strict';
import { matchingModel,newPath } from '../lib/new-links.js';
import {pricedItem} from '../api/_lib/pricing.js';
import {Category} from '../types.js';

test('new references resolve by exact brand and reference including spaces and slashes',()=>{
  const items=[{brand:'Test Watch',reference:'27/3398.00'}, {brand:'Another',reference:'27/3398.00'}];
  assert.equal(newPath(items[0]),'/new/Test%20Watch/27%2F3398.00');
  assert.equal(matchingModel(items,'Test Watch','27/3398.00'),items[0]);
  assert.equal(matchingModel(items,'Another','27/3398.00'),items[1]);
  assert.equal(matchingModel(items,'Another','27339800'),undefined);
});

test('both normal and unpriceable public records omit sourcing data and future internal fields',()=>{
  const settings={marginPercent:{WATCH:20,HANDBAG:20,JEWELLERY:20}};
  const fixture={id:'watch',titleBoutique:'Selected watch',titleRaw:'Seller text',category:Category.WATCH,
    sellerName:'Source',score:92,ebayItemId:'sourcing-id',shippingGbp:9,originalSeller:'Other',url:'https://example.org',
    imageUrls:['approved'],description:'Condition notes',creamCover:{sourceUrl:'approved',imageUrl:'cover'}};
  for (const priceGbp of [500,NaN]) {
    const item={...fixture,priceGbp};
    const publicRow=pricedItem(item,settings,false) as any;
    for(const field of ['titleRaw','sellerName','score','ebayItemId','priceGbp','shippingGbp','originalSeller','url']) assert.equal(field in publicRow,false);
    assert.equal(publicRow.titleBoutique,fixture.titleBoutique);
    assert.deepEqual(publicRow.creamCover,fixture.creamCover);
    assert.equal(publicRow.pricing===null,Number.isNaN(priceGbp));
    assert.equal((pricedItem(item,settings,true) as any).sellerName,'Source');
  }
});