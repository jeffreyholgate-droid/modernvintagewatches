import { canonical, matchesBrand, matchesReference, newWatchLimit as limit } from '../../lib/new-watch-copy.js';
import { createHash, randomUUID } from 'node:crypto';
import { getSupabase } from './db.js';
import { creamShopPreview } from './studio/preview-collection.js';
import type { NewWatchCopy, NewWatchListing, NewWatchReview, RetailQueue } from '../../server/retailers/types.js';

type Offer = RetailQueue['offers'][number];
type Choice = NewWatchCopy & {offerId:string; signature:string};
type Release = {revision:string; selections:Choice[]};
const key='storefront-preview:new-watches:v1';
const empty:Release={revision:'empty',selections:[]};
let memory=empty;
const digest=(offer:Offer)=>createHash('sha256').update(JSON.stringify([
  offer.id,offer.channel,offer.retailer,offer.title,offer.reference,offer.pricePence,
  offer.rrpPence,offer.retailPricePence,offer.condition,
])).digest('hex');

function eligible(o:Offer|undefined): o is Offer & {retailPricePence:number} {
  return !!o && o.condition==='new' && o.inStock && !o.stale && !o.rrpConflict && o.passesMargin &&
    typeof o.retailPricePence==='number' && o.retailPricePence>0 &&
    o.retailPricePence*100<=85*o.rrpPence && o.pricePence*100<=85*o.rrpPence;
}

function field(input:unknown, max:number, min=1) {
  if(typeof input!=='string' || input.trim().length<min || input.trim().length>max ||
    /[\x00-\x1f<>@£$€]|(?:https?:|www\.|\.co\.uk|\.com\b)|\b(?:RRP|SKU|retailer price|supplier price)\b/i.test(input))
    throw Error('RETAIL_INVALID');
  return input.trim().replace(/\s+/g,' ');
}
function copy(value:unknown):NewWatchCopy {
  const row=value as NewWatchCopy|null;
  return {brand:field(row?.brand,50),model:field(row?.model,90),
    reference:field(row?.reference,40,3),note:field(row?.note,280,10)};
}

function selection(value:unknown,offer:Offer):Choice {
  const fields=copy(value);
  if(!matchesBrand(offer.title,fields.brand) || !matchesReference(offer,fields.reference)) throw Error('RETAIL_INVALID');
  if(offer.retailer.length>=3 && (fields.model+' '+fields.note).toLowerCase().includes(offer.retailer.toLowerCase()))
    throw Error('RETAIL_INVALID');
  return {...fields,offerId:offer.id,signature:digest(offer)};
}

// Only approved text and the current MVW estimate can cross into the preview.
// Never expose a retailer URL, queue ID, acquisition price or checkout item.
export function projectNewWatches(release:Release,offers:Offer[]) {
  const review:NewWatchReview={revision:release.revision,selections:[]};
  const listings:NewWatchListing[]=[];
  for(const choice of release.selections){
    const o=offers.find(item=>item.id===choice.offerId);
    const safe=copy(choice);
    const shown=eligible(o)&&digest(o)===choice.signature;
    if (shown && o) listings.push({...safe,estimatePence:o.retailPricePence});
    review.selections.push({...safe,offerId:choice.offerId,shown});
  }
  return {review,listings};
}

async function read():Promise<Release> {
  const db=getSupabase();
  if(!db) return memory;
  const {data,error}=await db.from('settings').select('data').eq('id',key).maybeSingle();
  if(error) throw Error('RETAIL_UNAVAILABLE');
  if(!data) return empty;
  const saved=data.data;
  if(!saved || typeof saved.revision!=='string'||!Array.isArray(saved.selections)||saved.selections.length>limit)
    throw Error('RETAIL_UNAVAILABLE');
  return saved;
}

export async function newWatchRelease(offers:Offer[]) {
  return projectNewWatches(creamShopPreview()?await read():empty,offers);
}

export async function setNewPreview(queue:RetailQueue,body:any) {
  if(!creamShopPreview() || typeof body?.offerId!=='string' || !/^[0-9a-f]{64}$/.test(body.offerId))
    throw Error('RETAIL_INVALID');
  const current=await read();
  if(body.revision!==current.revision) throw Error('RETAIL_CONFLICT');
  const entries=current.selections.slice();
  const index=entries.findIndex(c=>c.offerId===body.offerId);
  if(body.selection===null){
    if(index<0) throw Error('RETAIL_CONFLICT');
    entries.splice(index,1);
  } else {
    const o=queue.offers.find(item=>item.id===body.offerId);
    if(!eligible(o)) throw Error('RETAIL_INVALID');
    const entry=selection(body.selection,o);
    if(entries.some(c=>c.offerId!==o.id && canonical(c.brand)===canonical(entry.brand) &&
        canonical(c.reference)===canonical(entry.reference))) throw Error('RETAIL_INVALID');
    if(index<0) entries.push(entry);
    else entries[index]=entry;
  }
  if(entries.length>limit) throw Error('RETAIL_TOO_MANY');
  const next={revision:randomUUID(),selections:entries};
  const db=getSupabase();
  if(!db){
    if(memory.revision!==body.revision) throw Error('RETAIL_CONFLICT');
    memory=next;
  }else{
    const result=current.revision==='empty'
      ? await db.from('settings').insert({id:key,data:next}).select('id')
      : await db.from('settings').update({data:next,updated_at:new Date().toISOString()})
        .eq('id',key).eq('data->>revision',current.revision).select('id');
    if(result.error?.code==='23505'||(!result.error&&result.data?.length!==1)) throw Error('RETAIL_CONFLICT');
    if(result.error) throw Error('RETAIL_UNAVAILABLE');
  }
  return projectNewWatches(next,queue.offers).review;
}
